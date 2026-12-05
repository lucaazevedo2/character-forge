create or replace function public.forge_party_fund_action(p_id uuid,p_nonce uuid,p_action text,p_character uuid default null,p_revision bigint default null,p_args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); p public.forge_parties; c public.characters; f public.party_fund; s public.party_stash_items; prior public.party_transactions; tx public.party_transactions;
 ch jsonb; wallet jsonb; newwallet jsonb; item jsonb; items jsonb; clean jsonb; qty int; amount bigint; coin text; note text:=coalesce(p_args->>'note',''); username text; charname text:='DM'; kind text; details jsonb; stashid uuid; newitemid text; result jsonb; req jsonb:=jsonb_build_object('action',p_action,'character',p_character,'revision',p_revision,'args',p_args); needschar boolean; itemindex int; quantity int;
 deposit_coins jsonb; deposit_items jsonb; deposited_items jsonb; qty_value bigint;
begin
 if u is null or not public.forge_account_active() then raise exception 'Sign in to use the party fund' using errcode='42501';end if;
 if p_nonce is null or p_args is null or jsonb_typeof(p_args)<>'object' or octet_length(p_args::text)>65000 or length(note)>300 then raise exception 'Invalid fund request';end if;
 -- The party lock serializes membership changes and every fund action, in one consistent lock order.
 select * into p from public.forge_parties where id=p_id for update;
 if not found or not exists(select 1 from public.forge_party_members where party_id=p_id and user_id=u) then raise exception 'Party access denied' using errcode='42501';end if;
 select * into prior from public.party_transactions where party_id=p_id and user_id=u and nonce=p_nonce;
 if found then if prior.request<>req then raise exception 'Request ID already used';end if;select * into c from public.characters where id=prior.character_id and owner_id=u;return jsonb_build_object('ok',true,'duplicate',true,'transaction_id',prior.id,'character',case when c.id is not null then jsonb_build_object('id',c.id,'local_id',c.local_id,'revision',c.revision,'data',c.data) else null end);end if;
 insert into public.party_fund(party_id) values(p_id) on conflict do nothing;select * into f from public.party_fund where party_id=p_id for update;
 needschar:=p_action in ('deposit','withdraw','item_add','item_take','undo_item');
 if needschar then
 if not exists(select 1 from public.forge_party_members where party_id=p_id and user_id=u and character_id=p_character) then raise exception 'Select your party character first';end if;
 select * into c from public.characters where id=p_character and owner_id=u and deleted_at is null for update;
 if not found then raise exception 'Character unavailable';end if;
 if p_revision is null or p_revision<>c.revision then return jsonb_build_object('conflict',true);end if;
 ch:=c.data->'character';charname:=c.name;
 end if;
 select left(coalesce(raw_user_meta_data->>'full_name',raw_user_meta_data->>'name','Party member'),80) into username from auth.users where id=u;
 username:=coalesce(username,'Party member');
 if p_action='dm_deposit' then
   if p.dm_id is distinct from u then raise exception 'Only the DM can add to the fund' using errcode='42501'; end if;
   deposit_coins:=p_args->'coins';
   deposit_items:=p_args->'items';
   if jsonb_typeof(deposit_coins) is distinct from 'object' or jsonb_typeof(deposit_items) is distinct from 'array' then
     raise exception 'Invalid deposit';
   end if;
   if jsonb_array_length(deposit_items)>50 then raise exception 'Choose up to 50 item selections per deposit'; end if;
   if exists(select from jsonb_each(deposit_coins) as d(key,value) where
     key not in ('cp','sp','ep','gp','pp') or jsonb_typeof(value)<>'number' or value::text !~ '^[0-9]+$'
     or value::text::numeric>9007199254740) then
     raise exception 'Enter non-negative whole amounts for supported coins';
   end if;
   amount:=public.forge_fund_total(deposit_coins);
   if amount=0 and jsonb_array_length(deposit_items)=0 then raise exception 'Add coins or items before depositing'; end if;
   if jsonb_array_length(deposit_items)>0 and
      (select count(*) from public.party_stash_items where party_id=p_id)+jsonb_array_length(deposit_items)>1000 then
     raise exception 'The deposit exceeds the available party stash space';
   end if;
   for coin,qty_value in select key,value::text::bigint from jsonb_each(deposit_coins) loop
     if qty_value>0 then f.coins:=public.forge_fund_coins(f.coins,qty_value,coin,false); end if;
   end loop;
   deposited_items:='[]'::jsonb;
   for item in select value from jsonb_array_elements(deposit_items) loop
     if jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(item->'name') is distinct from 'string'
       or length(trim(item->>'name')) not between 1 and 120
       or jsonb_typeof(item->'quantity') is distinct from 'number' or item->>'quantity' !~ '^[0-9]{1,5}$'
       or jsonb_typeof(item->'weight') is distinct from 'number' then
       raise exception 'Invalid item in the deposit';
     end if;
     qty:=(item->>'quantity')::int;
     if qty not between 1 and 10000 or (item->>'weight')::numeric not between 0 and 100000 then
       raise exception 'Enter a valid quantity and weight';
     end if;
     clean:=item||jsonb_build_object('id','eq-'||gen_random_uuid()::text,'equipped',false,'attuned',false,'quantity',qty);
     insert into public.party_stash_items(party_id,item,quantity,added_by,added_by_name,character_name)
       values(p_id,clean,qty,u,username,charname) returning id into stashid;
     deposited_items:=deposited_items||jsonb_build_array(jsonb_build_object('stash_id',stashid,'name',clean->>'name','quantity',qty));
   end loop;
   -- Keep the established history kind and legacy coin fields for older clients.
   kind:='dm_adjust';
   details:=jsonb_build_object('mode','add','amount',amount,'coin','cp','depositCoins',deposit_coins,
     'items',deposited_items,'coins',f.coins,'totalCopper',public.forge_fund_total(f.coins));
   if amount=0 then
     details:=details||jsonb_build_object('name',case when jsonb_array_length(deposited_items)=1 then deposited_items->0->>'name' else 'items' end,
       'quantity',(select sum((entry->>'quantity')::int) from jsonb_array_elements(deposited_items) as entry));
   end if;
 elsif p_action in ('deposit','withdraw','dm_adjust') then
 coin:=p_args->>'coin';if (p_args->>'amount')::numeric<>trunc((p_args->>'amount')::numeric) then raise exception 'Enter a whole amount';end if;amount:=(p_args->>'amount')::bigint;
 if amount is null or amount<=0 or amount>9007199254740 then raise exception 'Enter a positive whole amount';end if;
 if p_action='dm_adjust' then
 if p.dm_id is distinct from u then raise exception 'Only the DM can adjust the fund' using errcode='42501';end if;
 if p_args->>'mode' not in ('add','spend') or p_args->>'mode' is null then raise exception 'Choose Add or Spend';end if;
 f.coins:=public.forge_fund_coins(f.coins,amount,coin,p_args->>'mode'='spend');
 else
 -- Match shopWallet's legacy fractional-GP conversion exactly.
 wallet:=coalesce(ch->'coins','{}')||jsonb_build_object('gp',trunc(greatest(0,coalesce((ch->>'gold')::numeric,0))),
 'sp',coalesce((ch->'coins'->>'sp')::bigint,0)+floor((round(greatest(0,coalesce((ch->>'gold')::numeric,0))*100)-trunc(greatest(0,coalesce((ch->>'gold')::numeric,0)))*100)/10),
 'cp',coalesce((ch->'coins'->>'cp')::bigint,0)+mod(round(greatest(0,coalesce((ch->>'gold')::numeric,0))*100)-trunc(greatest(0,coalesce((ch->>'gold')::numeric,0)))*100,10));
 if p_action='deposit' then newwallet:=public.forge_fund_coins(wallet,amount,coin,true);f.coins:=public.forge_fund_coins(f.coins,amount,coin,false);
 else f.coins:=public.forge_fund_coins(f.coins,amount,coin,true);newwallet:=public.forge_fund_coins(wallet,amount,coin,false);end if;
 ch:=ch||jsonb_build_object('gold',(newwallet->>'gp')::bigint,'coins',newwallet-'gp');
 end if;
 kind:=p_action;details:=jsonb_build_object('amount',amount,'coin',coin,'mode',p_args->>'mode','coins',f.coins,'totalCopper',public.forge_fund_total(f.coins));
 elsif p_action='item_add' then
 if (p_args->>'quantity')::numeric<>trunc((p_args->>'quantity')::numeric) then raise exception 'Choose a whole quantity';end if;qty:=(p_args->>'quantity')::int;
 select value,ordinality::int-1 into item,itemindex from jsonb_array_elements(ch->'equipmentItems') with ordinality where value->>'id'=p_args->>'item_id';
 if item is null or qty is null or qty<1 or qty>coalesce((item->>'quantity')::int,0) then raise exception 'Item quantity unavailable';end if;
 if (select count(*) from public.party_stash_items where party_id=p_id)>=1000 then raise exception 'Party stash is full';end if;
 clean:=item||jsonb_build_object('equipped',false,'attuned',false,'quantity',qty);
 insert into public.party_stash_items(party_id,item,quantity,added_by,added_by_name,character_name) values(p_id,clean,qty,u,username,charname) returning id into stashid;
 quantity:=(item->>'quantity')::int-qty;
 if quantity=0 then items:=(ch->'equipmentItems')-itemindex;else items:=jsonb_set(ch->'equipmentItems',array[itemindex::text],item||jsonb_build_object('quantity',quantity));end if;
 ch:=public.forge_fund_project(ch||jsonb_build_object('equipmentItems',items));kind:='item_added';details:=jsonb_build_object('stash_id',stashid,'quantity',qty,'name',item->>'name','item',clean,'stash_version',0);
 elsif p_action in ('item_take','undo_item','dm_item_edit','dm_item_remove') then
 if p_action in ('dm_item_edit','dm_item_remove') and p.dm_id is distinct from u then raise exception 'Only the DM can edit shared items' using errcode='42501';end if;
 if p_action='undo_item' then
 select * into prior from public.party_transactions where id=(p_args->>'transaction_id')::uuid and party_id=p_id and user_id=u and character_id=p_character and party_transactions.kind='item_added';
 if not found or exists(select 1 from public.party_transactions where undo_of=prior.id) then raise exception 'This transfer cannot be undone';end if;
 stashid:=(prior.details->>'stash_id')::uuid;qty:=(prior.details->>'quantity')::int;
 else stashid:=(p_args->>'stash_id')::uuid;if (p_args->>'quantity')::numeric<>trunc((p_args->>'quantity')::numeric) then raise exception 'Choose a whole quantity';end if;qty:=(p_args->>'quantity')::int;end if;
 select * into s from public.party_stash_items where id=stashid and party_id=p_id for update;
 if not found then raise exception 'This shared item is no longer available';end if;
 if p_action in ('dm_item_edit','dm_item_remove') and (p_args->>'stash_version' is null or (p_args->>'stash_version')::bigint<>s.version) then raise exception 'The shared item changed. Refresh and try again';end if;
 if p_action='undo_item' and s.version<>(prior.details->>'stash_version')::bigint then raise exception 'The item changed or was taken. Undo unavailable';end if;
 if p_action in ('item_take','undo_item') then
 if qty is null or qty<1 or qty>s.quantity then raise exception 'Item quantity unavailable';end if;
 newitemid:='eq-'||gen_random_uuid()::text;clean:=s.item||jsonb_build_object('id',newitemid,'quantity',qty,'equipped',false,'attuned',false);
 ch:=public.forge_fund_project(ch||jsonb_build_object('equipmentItems',coalesce(ch->'equipmentItems','[]')||jsonb_build_array(clean)));
 if qty=s.quantity then delete from public.party_stash_items where id=s.id;else update public.party_stash_items set quantity=s.quantity-qty,item=jsonb_set(s.item,'{quantity}',to_jsonb(s.quantity-qty)),version=s.version+1 where id=s.id;end if;
 kind:='item_taken';details:=jsonb_build_object('stash_id',s.id,'quantity',qty,'name',s.item->>'name','item',clean);
 elsif p_action='dm_item_remove' then
 delete from public.party_stash_items where id=s.id;kind:='dm_item_remove';details:=jsonb_build_object('stash_id',s.id,'quantity',s.quantity,'name',s.item->>'name','item',s.item);
 else
 if qty is null or qty<1 or qty>10000 or length(trim(p_args->>'name')) not between 1 and 120 or (p_args->>'weight')::numeric<0 or (p_args->>'weight')::numeric>100000 then raise exception 'Enter a valid name, quantity and weight';end if;
 clean:=s.item||jsonb_build_object('name',trim(p_args->>'name'),'quantity',qty,'weight',(p_args->>'weight')::numeric,'equipped',false,'attuned',false);
 if p_args->>'name' is null or p_args->>'weight' is null then raise exception 'Name and weight required';end if;
 update public.party_stash_items set item=clean,quantity=qty,version=version+1 where id=s.id;kind:='dm_item_edit';details:=jsonb_build_object('stash_id',s.id,'name',clean->>'name','quantity',qty,'before',s.item,'item',clean);
 end if;
 else raise exception 'Unknown fund action';end if;
 if needschar then update public.characters set data=jsonb_set(data,'{character}',ch),revision=revision+1,updated_at=now() where id=c.id returning * into c;end if;
 update public.party_fund set coins=f.coins,version=version+1,updated_at=now() where party_id=p_id;
 insert into public.party_transactions(party_id,user_id,character_id,user_name,character_name,kind,details,note,nonce,request,undo_of)
 values(p_id,u,case when needschar then c.id else null end,username,charname,kind,details,note,p_nonce,req,case when p_action='undo_item' then prior.id else null end) returning * into tx;
 return jsonb_build_object('ok',true,'transaction_id',tx.id,'character',case when needschar then jsonb_build_object('id',c.id,'local_id',c.local_id,'revision',c.revision,'data',c.data) else null end);
end $$;