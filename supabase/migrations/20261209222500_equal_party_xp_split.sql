create or replace function public.forge_party_award_xp(p_id uuid,p_nonce uuid,p_characters uuid[],p_entries jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); party public.forge_parties; prior public.forge_party_messages; row public.characters;
 ids uuid[]; entry jsonb; qty numeric; xp numeric; total numeric:=0; n int; portion bigint; current_xp numeric;
 awards jsonb:='[]'; request jsonb; receipt jsonb; receipt_id bigint; names text; player_name text;
begin
 if u is null or not public.forge_account_active() then raise exception 'Sign in to award XP' using errcode='42501';end if;
 select * into party from public.forge_parties where id=p_id for update;
 if party.id is null or party.dm_id is distinct from u or not public.forge_party_access(p_id) then raise exception 'Only the assigned party DM can award XP' using errcode='42501';end if;
 if p_nonce is null or p_characters is null or cardinality(p_characters) not between 1 and 10 then raise exception 'Select 1–10 cloud characters';end if;
 select array_agg(id order by id) into ids from (select distinct unnest(p_characters) id) q;
 if cardinality(ids)<>cardinality(p_characters) or array_position(ids,null) is not null then raise exception 'Select each character only once';end if;
 if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) not between 1 and 100 then raise exception 'Add an XP amount or monster';end if;
 for entry in select value from jsonb_array_elements(p_entries) loop
  if jsonb_typeof(entry) is distinct from 'object' or length(trim(coalesce(entry->>'name',''))) not between 1 and 120 then raise exception 'Name every XP entry';end if;
  qty:=(entry->>'quantity')::numeric;xp:=(entry->>'xp')::numeric;
  if qty is null or xp is null or qty='NaN'::numeric or xp='NaN'::numeric or qty<>trunc(qty) or xp<>trunc(xp) or qty not between 1 and 10000 or xp not between 0 and 10000000 then raise exception 'Use whole XP amounts and quantities';end if;
  total:=total+qty*xp;
 end loop;
 if total not between 1 and 1000000000 then raise exception 'Total XP must be 1–1,000,000,000';end if;
 request:=jsonb_build_object('characters',to_jsonb(ids),'entries',p_entries);
 select * into prior from public.forge_party_messages where party_id=p_id and sender_id=u and nonce=p_nonce;
 if prior.id is not null then
  if prior.gift->>'kind' is distinct from 'xp' or prior.gift->'request' is distinct from request then raise exception 'This award identifier was already used';end if;
  return jsonb_build_object('ok',true,'duplicate',true,'message_id',prior.id,'awards',prior.gift->'awards','total',prior.gift->'amount');
 end if;
 if (select count(*) from public.forge_party_messages where party_id=p_id and sender_id=u and gift->>'kind'='xp' and created_at>now()-interval '1 minute')>=30 then raise exception 'Please wait before awarding more XP';end if;
 n:=cardinality(ids);
 portion:=floor(total/n)::bigint;
 if portion=0 then raise exception 'Enter at least 1 XP per selected character';end if;
 total:=portion*n;
 if (select count(*) from public.characters c join public.forge_party_members m on m.character_id=c.id and m.user_id=c.owner_id
     join auth.users player on player.id=c.owner_id where m.party_id=p_id and c.id=any(ids) and c.deleted_at is null and c.owner_id<>u and not coalesce(player.is_anonymous,false))<>n then
  raise exception 'A selected character left the party or is not cloud-saved. Refresh the party.';
 end if;
 -- Consistent lock order also matches gifts and shared-fund transfers.
 perform 1 from public.characters where id=any(ids) order by id for update;
 for row in select * from public.characters where id=any(ids) order by id loop
  if row.deleted_at is not null then raise exception 'A selected character is no longer available';end if;
  current_xp:=coalesce((row.data->'character'->>'xp')::numeric,0);
  if current_xp='NaN'::numeric or current_xp<0 or current_xp<>trunc(current_xp) or current_xp+portion>1000000000 then raise exception 'A character has an invalid or excessive XP total';end if;
  if portion>0 then update public.characters set data=jsonb_set(data,'{character,xp}',to_jsonb(current_xp+portion)),revision=revision+1,updated_at=now() where id=row.id;end if;
  awards:=awards||jsonb_build_array(jsonb_build_object('character_id',row.id,'user_id',row.owner_id,'name',row.name,'amount',portion,'resulting_xp',current_xp+portion));
 end loop;
 select left(coalesce(raw_user_meta_data->>'full_name',raw_user_meta_data->>'name','Dungeon Master'),80) into player_name from auth.users where id=u;
 receipt:=jsonb_build_object('kind','xp','dm_award',true,'source_name',player_name,'amount',total,'awards',awards,'entries',p_entries,'request',request);
 insert into public.forge_party_messages(party_id,sender_id,nonce,kind,label,body,gift)
 values(p_id,u,p_nonce,'transfer','XP AWARD',player_name||' awarded '||total::text||' XP, split between '||n::text||' characters.',receipt) returning id into receipt_id;
 return jsonb_build_object('ok',true,'message_id',receipt_id,'awards',awards,'total',total);
end $$;
revoke all on function public.forge_party_award_xp(uuid,uuid,uuid[],jsonb) from public,anon;
grant execute on function public.forge_party_award_xp(uuid,uuid,uuid[],jsonb) to authenticated;
