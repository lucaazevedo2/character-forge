/* One fund for the existing party. No client-side balance or stash writes. */
(() => {
'use strict';
const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const connection=()=>window.ForgeCloud?.partyConnection()||{};
const context=()=>window.ForgeParty?.fundContext()||{parties:[]};
const character=()=>typeof view!=='undefined'&&view==='sheet'&&typeof draft!=='undefined'?draft:null;
let panel=null,busy=false,zone=null,hover=false,requests=new Map();
function historyEntry(t){
 const {details,kind}=t;
 const negative=kind==='withdraw'||kind==='dm_item_remove'||kind==='item_taken'&&!t.undo_of||details.mode==='spend';
 const tone=kind==='dm_item_edit'?'neutral':negative?'negative':'positive';
 const sign=tone==='neutral'?'':negative?'−':'+';
 const changes=details.depositCoins&&details.items?[
  ...Object.keys(ForgeCoinMath.rates).filter(k=>details.depositCoins[k]).map(k=>sign+details.depositCoins[k]+' '+k),
  ...details.items.map(item=>sign+item.quantity+' × '+item.name)
 ]:[details.name?sign+details.quantity+' × '+details.name:sign+details.amount+' '+details.coin];
 const label=details.depositCoins?'Deposit':({item_added:'Item added',item_taken:t.undo_of?'Item returned':'Item taken',dm_item_edit:'Item edited',dm_item_remove:'Item removed',dm_adjust:'Adjustment',deposit:'Deposit',withdraw:'Withdrawal'})[kind]||kind;
 const actor=t.character_name&&t.character_name!==t.user_name?t.user_name+' ('+t.character_name+')':t.user_name;
 return `<article class="pf-history-row"><time datetime="${E(t.created_at)}">${E(new Date(t.created_at).toLocaleString())}</time><div class="pf-history-actor"><strong>${E(actor)}</strong><span class="pf-history-tag">${E(label)}</span></div><div class="pf-history-values"><div class="pf-history-changes">${changes.map(change=>`<span class="pf-delta is-${tone}">${E(change)}</span>`).join('')}</div>${details.totalCopper!=null?`<span class="pf-running-total">Total ${E(details.totalCopper/100)} gp</span>`:''}</div>${t.note?`<p>${E(t.note)}</p>`:''}</article>`;
}
const textTotal=w=>ForgeCoinMath.total(w)/100+' gp';
const err=e=>/Could not find.*forge_party_fund|does not exist|schema cache/i.test(e.message)?'The party fund backend is not available yet. Please try again later.':e.message||'The party fund could not update.';
const coinsHTML=(prefix)=>Object.keys(ForgeCoinMath.rates).map(k=>`<button type="button" data-${prefix}-coin="${k}" aria-pressed="${k==='gp'}">${k.toUpperCase()}</button>`).join('');
function makeDialog(title,cls=''){const d=document.createElement('dialog');d.className='party-fund-dialog '+cls;d.setAttribute('aria-label',title);d.innerHTML=`<header><h2>${E(title)}</h2><button type="button" data-fund-close aria-label="Close ${E(title)}"><svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg></button></header><main></main>`;d.querySelector('[data-fund-close]').onclick=()=>{if(!busy)d.close()};d.addEventListener('cancel',e=>{if(busy)e.preventDefault()});d.addEventListener('close',()=>d.remove());d.addEventListener('click',e=>{if(busy||e.target!==d)return;const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()});document.body.append(d);d.showModal();return d;}
function customItemBuilder(name,onQueue){
 const box=makeDialog('Build a custom item','pf-item-builder');
 const field=(label,key,value,type='text',attributes='')=>equipmentField(label,key,value,type,attributes);
 const select=(label,key,options,value)=>`<label>${E(label)}<select data-eq-field="${key}">${equipmentOptions(options,value)}</select></label>`;
 const check=equipmentToggle;
 const damageTypes=['Acid','Bludgeoning','Cold','Fire','Force','Lightning','Necrotic','Piercing','Poison','Psychic','Radiant','Slashing','Thunder'].map(type=>[type,type]);
 const empty=equipmentItem(name.slice(0,120));
 box.querySelector('main').innerHTML=`<form class="pf-builder-form">
 <fieldset><legend>Item details</legend><div class="pf-builder-grid">
 <div class="pf-builder-wide">${field('Name','name',empty.name,'text','maxlength="120" required')}</div>
 ${select('Item type','type',[['gear','Gear'],['weapon','Weapon'],['armor','Armor'],['shield','Shield']],'gear')}
 ${field('Weight (lb)','weight','','number','min="0" max="100000" step="any" placeholder="0"')}
 ${field('Value','cost.quantity','','number','min="0" max="1000000000" step="any"')}
 ${select('Coin type','cost.unit',Object.keys(ForgeCoinMath.rates).map(k=>[k,k.toUpperCase()]),'gp')}
 <div class="pf-builder-wide">${field('Properties','properties','','text','maxlength="300" placeholder="Thrown, Finesse, or other traits"')}</div>
 </div></fieldset>
 <fieldset data-item-type="weapon" hidden disabled><legend>Weapon stats</legend><div class="pf-builder-grid">
 ${select('Proficiency group','weaponCategory',[['Simple','Simple'],['Martial','Martial']],'Simple')}
 ${select('Weapon kind','attack.kind',[['melee','Melee'],['ranged','Ranged']],'melee')}
 ${select('Attack ability','attack.ability',[['str','Strength'],['dex','Dexterity'],['finesse','Finesse']],'str')}
 ${field('Damage dice','attack.damageDice','1d6','text','maxlength="120" required')}
 ${select('Damage type','attack.damageType',damageTypes,'Bludgeoning')}
 ${field('Normal range (ft.)','range.normal','','number','min="1" max="100000" step="1"')}
 ${field('Long range (ft.)','range.long','','number','min="1" max="100000" step="1"')}
 ${field('Attack and damage bonus','attack.magicBonus',0,'number','min="-99" max="99" step="1"')}
 ${field('Extra damage dice','attack.extraDamage','','text','maxlength="120" placeholder="1d6"')}
 ${select('Extra damage type','attack.extraDamageType',[['','Select a type'],...damageTypes],'')}
 ${check('Add proficiency bonus','attack.proficient',true)}
 ${check('Use versatile damage (two hands)','attack.versatile',false)}
 </div></fieldset>
 <fieldset data-item-type="armor" hidden disabled><legend>Armor stats</legend><div class="pf-builder-grid">
 ${field('Base AC','armor.baseAC',10,'number','min="0" max="99" required')}
 ${select('Armor category','armor.category',[['light','Light'],['medium','Medium'],['heavy','Heavy']],'light')}
 ${field('Dexterity cap','armor.dexCap',2,'number','min="0" max="99" required')}
 ${field('Strength requirement','armor.strength',0,'number','min="0" max="99" required')}
 ${check('Stealth disadvantage','armor.stealthDisadvantage',false)}
 </div></fieldset>
 <fieldset data-item-type="shield" hidden disabled><legend>Shield stats</legend>
 ${field('AC bonus','shieldBonus',2,'number','min="0" max="99" required')}</fieldset>
 <fieldset><legend>Magic properties</legend>
 ${select('Rarity','rarity',[['','Mundane'],...['Common','Uncommon','Rare','Very Rare','Legendary','Artifact'].map(r=>[r,r])],'')}
 ${check('Requires attunement','requiresAttunement',false)}
 <div class="pf-builder-modifiers" data-builder-modifiers></div>
 <button type="button" data-builder-mod>＋ Add stat modifier</button>
 ${check('Track charges','resource.enabled',false)}
 <fieldset data-builder-charges hidden disabled><legend>Charges</legend><div class="pf-builder-grid">
 ${field('Maximum charges','resource.max',3,'number','min="1" max="10000" required')}
 ${select('Recharge','resource.recharge',[['manual','Manual'],['short','Short rest'],['long','Long rest'],['dawn','Dawn']],'manual')}
 </div></fieldset>
 </fieldset>
 <label>Description or special effects<textarea rows="3" maxlength="4000" data-eq-field="notes"></textarea></label>
 <footer><p role="alert"></p><button type="submit" class="pf-primary">Add to deposit</button></footer></form>`;
 const form=box.querySelector('form');
 const input=key=>form.querySelector(`[data-eq-field="${key}"]`);
 const error=form.querySelector('[role=alert]');
 const modifiers=form.querySelector('[data-builder-modifiers]');
 form.onchange=()=>{
  form.querySelectorAll('[data-item-type]').forEach(section=>{
   section.disabled=section.hidden=section.dataset.itemType!==input('type').value;
  });
  const charges=form.querySelector('[data-builder-charges]');
  charges.disabled=charges.hidden=!input('resource.enabled').checked;
 };
 form.querySelector('[data-builder-mod]').onclick=()=>{
  const row=document.createElement('div');
  row.className='pf-builder-mod';
  row.innerHTML=`<label>Stat<select data-target>${equipmentOptions(EQ_TARGETS,'ac')}</select></label><label>Operation<select data-operation>${equipmentOptions([['add','Add bonus'],['minimum','Set minimum'],['exact','Set exact'],['multiply','Multiply']],'add')}</select></label><label>Value<input data-value type="number" step="any" min="-10000" max="10000" value="1" required></label><button type="button" aria-label="Remove modifier">×</button>`;
  row.querySelector('button').onclick=()=>{row.remove();form.querySelector('[data-builder-mod]').focus()};
  modifiers.append(row);
  row.querySelector('select').focus();
 };
 form.onsubmit=e=>{
  e.preventDefault();
  if(!form.reportValidity())return;
  error.textContent='';
  const item=equipmentItem(input('name').value.trim());
  if(!item.name){error.textContent='Enter an item name.';input('name').focus();return;}
  item.cost={};item.range={};
  for(const control of form.querySelectorAll('[data-eq-field]:enabled')){
   const value=control.type==='checkbox'?control.checked:control.type==='number'?Number(control.value):control.value.trim();
   equipmentSetPath(item,control.dataset.eqField,value);
  }
  if(input('cost.quantity').value==='')delete item.cost;
  item.attack.enabled=item.type==='weapon';
  if(item.attack.enabled){
   try{
    parseCustomAttackDice(item.attack.damageDice);
    if(item.attack.extraDamage)parseCustomAttackDice(item.attack.extraDamage);
   }catch(e){error.textContent=e.message;return;}
   if(item.attack.extraDamage&&!item.attack.extraDamageType){error.textContent='Choose a type for the extra damage.';return;}
   const {normal,long}=item.range;
   if(long&&(!normal||long<normal)){error.textContent='Long range needs a normal range and cannot be shorter.';return;}
   if(normal)item.attack.range=normal+(long?'/'+long:'')+' ft.';
  }
  if(!item.range.normal)delete item.range;
  item.modifiers=[...modifiers.children].map(row=>({target:row.querySelector('[data-target]').value,operation:row.querySelector('[data-operation]').value,value:Number(row.querySelector('[data-value]').value)}));
  item.resource.consumeQuantity=false;
  if(item.resource.enabled)item.resource.current=item.resource.max;
  if(item.rarity)item.magic=true;
  else delete item.rarity;
  if(onQueue(item))box.close();
  else error.textContent='This item could not be queued. Check the deposit cart and try again.';
 };
 input('name').focus();
}
async function rpc(name,args){const {client,user}=connection();if(!client||!user)throw Error('Sign in to use the party fund.');const {data,error}=await client.rpc(name,args);if(error)throw Error(error.message);return data;}
function chosenParty(c=character()){const ctx=context(),ref=c&&window.ForgeCloud.characterRef(c.id);return ctx.parties.find(p=>p.id===ctx.id&&(p.is_dm||p.character_id===ref?.id))||ctx.parties.find(p=>p.character_id===ref?.id)||ctx.parties.find(p=>p.id===ctx.id)||ctx.parties[0];}
function actor(partyId){const c=character(),ref=c&&window.ForgeCloud.characterRef(c.id),p=context().parties.find(p=>p.id===partyId);return p&&c&&ref&&p.character_id===ref.id?c:null;}
async function perform(d,partyId,action,args,c){if(busy)throw Error('A transfer is already finishing.');const {user}=connection();if(!user)throw Error('Sign in first.');const uid=user.id;
const key=JSON.stringify([uid,partyId,action,c?.id||null,args]);let ticket=requests.get(key);if(!ticket){ticket={nonce:crypto.randomUUID()};requests.set(key,ticket);}
busy=true;const sheet=document.getElementById('scr-sheet'),wasInert=sheet?.inert;if(sheet)sheet.inert=true;const disabled=[...d.querySelectorAll('button,input,select,textarea')].map(n=>[n,n.disabled]);disabled.forEach(([n])=>n.disabled=true);
try{if(!context().parties.some(p=>p.id===partyId)||connection().user?.id!==uid)throw Error('Your party or account changed. Reopen the fund.');const data=await window.ForgeCloud.partyFundAction(c?.id||null,partyId,action,args,ticket);requests.delete(key);return data;}catch(e){if(ticket.committed)requests.delete(key);throw e;}finally{busy=false;if(sheet)sheet.inert=wasInert;disabled.forEach(([n,old])=>{if(n.isConnected)n.disabled=old});}}
function missing(d){const main=d.querySelector('main'),{user}=connection();main.innerHTML=`<p>${user?'Join a party and select this character to share coins and equipment.':'Sign in to share a party fund. Your local coins and items stay on this device.'}</p><div class="pf-actions">${!user?'<button type="button" data-signin>Sign in</button>':''}<button type="button" data-join>Join or create a party</button></div>`;main.querySelector('[data-signin]')?.addEventListener('click',()=>{d.close();window.ForgeCloud.signIn()});main.querySelector('[data-join]').onclick=()=>{d.close();window.ForgeParty.open()};}
function open(partyId){if(panel?.isConnected){panel.focus();return;}const d=makeDialog('Party Fund');panel=d;const choices=context().parties;if(!connection().user||!choices.length){missing(d);return;}let party=choices.find(p=>p.id===partyId)||chosenParty(),data=null,channel=null,interval=null,loading=false,sequence=0,history=new Map(),oldest=null,more=false,forceStash=false;const uid=connection().user.id;
const main=d.querySelector('main');main.innerHTML=`<label>Party<select data-fund-party>${choices.map(p=>`<option value="${E(p.id)}">${E(p.name)}</option>`).join('')}</select></label><div class="pf-live-row"><span role="status" data-live-status>Loading…</span><div class="pf-top-actions"><button type="button" class="pf-primary" data-dm-add hidden>Add coins/items</button><button type="button" data-fund-refresh aria-label="Refresh fund" title="Refresh fund"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M5.7 8a7 7 0 0 1 11.6-1L20 12M4 12l2.7 5a7 7 0 0 0 11.6-1"/></svg></button></div></div><p role="alert" data-fund-error></p><section><h3>Shared coins</h3><div class="pf-balances" data-fund-balances></div><p data-fund-total></p><p class="pf-caption" data-fund-actor></p><details data-coin-actions hidden><summary>Manage coins</summary><form data-fund-coins><label>Amount<input type="number" inputmode="decimal" min="1" step="1" required data-fund-amount></label><div class="pf-coins" role="group" aria-label="Coin type">${coinsHTML('fund')}</div><label>Note (optional)<input maxlength="300" data-fund-note placeholder="Supplies for the expedition"></label><div class="pf-actions" data-player-coins><button type="button" data-deposit disabled>Deposit</button><button type="button" data-withdraw disabled>Withdraw</button></div><div class="pf-dm-coins" hidden><button type="button" data-dm-spend disabled>Spend from fund</button></div></form></details></section><section><h3>Shared items</h3><p class="pf-caption" data-stash-help hidden>Send an item from its equipment details, or drag its reorder handle to the party-fund drop zone.</p><div data-fund-stash></div></section><section><h3>History</h3><div data-fund-history></div><div class="pf-history-actions"><button type="button" data-history-toggle aria-expanded="false" hidden>Show full history</button><button type="button" data-fund-older hidden>Load older transactions</button></div></section>`;
const selector=main.querySelector('[data-fund-party]');selector.value=party.id;const amount=main.querySelector('[data-fund-amount]'),note=main.querySelector('[data-fund-note]'),error=main.querySelector('[data-fund-error]');let coin='gp',depositDialog,historyExpanded=false;
const addButton=main.querySelector('[data-dm-add]');
const historyToggle=main.querySelector('[data-history-toggle]');
addButton.onclick=()=>{
 if(!data?.is_dm||busy)return;
 const partyId=party.id;
 const box=makeDialog('Add to Party Fund','pf-deposit-dialog');
 depositDialog=box;
 box.querySelector('main').innerHTML=`<div class="pf-deposit-layout"><div data-deposit-catalog></div><form data-dm-deposit-form class="pf-deposit-cart"><h3>Deposit cart</h3><div data-queued-items></div><div class="pf-deposit-checkout"><fieldset class="pf-deposit-coins"><legend>Coins to add</legend><div>${Object.keys(ForgeCoinMath.rates).map(k=>`<label data-metal="${k}">${k.toUpperCase()}<input type="number" inputmode="numeric" min="0" max="9007199254740" step="1" placeholder="0" data-dm-coin="${k}"></label>`).join('')}</div></fieldset><details class="pf-deposit-note"><summary>Add note</summary><input maxlength="300" data-dm-note aria-label="Deposit note"></details><p class="pf-deposit-summary" data-cart-count role="status"></p><button type="submit" class="pf-primary" data-dm-submit aria-describedby="pf-deposit-help" disabled>Add to fund</button><p class="pf-caption pf-deposit-help" id="pf-deposit-help"></p><p role="alert" data-dm-error></p><p role="status" data-dm-status></p></div></form></div>`;
 const form=box.querySelector('form'),submit=form.querySelector('[data-dm-submit]');
 const failure=form.querySelector('[data-dm-error]'),status=form.querySelector('[data-dm-status]');
 const pending=new Map(),coinFields=[...form.querySelectorAll('[data-dm-coin]')];
 const validParty=()=>box.isConnected&&party.id===partyId&&data?.is_dm&&connection().user?.id===uid;
 function updateSubmit(){
  const hasDeposit=pending.size||coinFields.some(input=>Number(input.value)>0);
  const valid=form.checkValidity();
  submit.disabled=!validParty()||!valid||!hasDeposit;
  paintCount();
  form.querySelector('.pf-deposit-help').textContent=!valid?'Check the highlighted amounts.':hasDeposit?'':'Enter coins or add items to continue.';
 }
 function paintCount(){
  const count=[...pending.values()].reduce((total,entry)=>total+entry.quantity,0);
  const parts=count?[count+' item'+(count===1?'':'s')]:[];
  for(const field of coinFields){
   if(field.checkValidity()&&Number(field.value)>0)parts.push(Number(field.value)+' '+field.dataset.dmCoin);
  }
  form.querySelector('[data-cart-count]').textContent=parts.join(' · ');
 }
 function paintCart(){
  const list=form.querySelector('[data-queued-items]');
  list.replaceChildren();
  if(!pending.size)list.innerHTML='<p class="pf-cart-empty">No items yet. Use + to add one.</p>';
  for(const [key,entry] of pending){
   const row=document.createElement('div');
   row.className='pf-cart-line';
   row.innerHTML=`<div><strong>${E(entry.item.name)}</strong>${entry.catalog?'':'<small class="pf-custom-cart-label">'+E(entry.item.rarity||'Custom item')+'</small>'}</div><div class="shop-quantity"><button type="button" data-minus aria-label="Decrease ${E(entry.item.name)} quantity">−</button><input type="number" min="1" max="10000" step="1" required inputmode="numeric" value="${entry.quantity}" aria-label="Quantity of ${E(entry.item.name)}"><button type="button" data-plus aria-label="Increase ${E(entry.item.name)} quantity">+</button><button type="button" data-remove aria-label="Remove ${E(entry.item.name)}">×</button></div>`;
   const input=row.querySelector('input');
   const plus=row.querySelector('[data-plus]');
   function changeQuantity(delta){
    status.textContent='';
    if(!input.checkValidity())return;
    const quantity=Number(input.value)+delta;
    if(!quantity){pending.delete(key);paintCart();return;}
    if(quantity>10000)return;
    input.value=quantity;
    input.oninput();
   }
   input.oninput=()=>{
    if(input.checkValidity()){
     entry.quantity=Number(input.value);
     plus.disabled=entry.quantity>=10000;
     paintCount();
    }
   };
   plus.disabled=entry.quantity>=10000;
   row.querySelector('[data-minus]').onclick=()=>{changeQuantity(-1);updateSubmit()};
   plus.onclick=()=>{changeQuantity(1);updateSubmit()};
   row.querySelector('[data-remove]').onclick=()=>{status.textContent='';pending.delete(key);paintCart()};
   list.append(row);
  }
  updateSubmit();
 }
 form.oninput=()=>{failure.textContent=status.textContent='';updateSubmit()};
 function addToCart(key,item,catalog){
  if(!validParty())return false;
  const entry=pending.get(key);
  if(entry?.quantity>=10000){status.textContent='The quantity limit is 10,000 per line.';return false;}
  if(!entry&&pending.size>=50){status.textContent='A deposit can include up to 50 different item selections.';return false;}
  const invalidQuantity=form.querySelector('[data-queued-items] input:invalid');
  if(invalidQuantity){invalidQuantity.reportValidity();return false;}
  pending.set(key,{catalog,item:entry?.item||item,quantity:(entry?.quantity||0)+1});
  paintCart();
  status.textContent='';
  return true;
 }
 renderItemExplorerPage(box.querySelector('[data-deposit-catalog]'),(catalog,feedback)=>{
  if(!validParty())return;
  const queue=(item,base,variant)=>{
   const key=JSON.stringify([catalog.index,catalog.name,base?.index,variant]);
   if(addToCart(key,item,catalog))feedback?.([...pending.values()].filter(line=>line.catalog===catalog).reduce((total,line)=>total+line.quantity,0));
  };
  if(!isMagicItem(catalog)){queue(equipmentItem(catalog.name,catalog));return;}
  const spec=magicPropertySpec(catalog);
  if(spec.kind||spec.variants.length)magicConfirmAdd(null,catalog,undefined,queue);
  else queue(magicPopulateEquipment(catalog));
 },(name,customize)=>{
  if(!validParty())return;
  if(customize){customItemBuilder(name,item=>addToCart(item.id,item));return;}
  if(!name||name.length>120){status.textContent='Enter an item name of 1–120 characters.';return;}
  const item=equipmentItem(name);
  item.resource.consumeQuantity=false;
  addToCart(JSON.stringify(['plain',name]),item);
 });
 form.onsubmit=async e=>{
  e.preventDefault();
  if(!validParty()||busy||!form.reportValidity()||submit.disabled)return;
  const coins=Object.fromEntries(coinFields.map(input=>[input.dataset.dmCoin,Number(input.value)]));
  const items=[...pending.values()].map(({item,quantity})=>({...item,quantity}));
  failure.textContent='';
  try{
   await perform(box,partyId,'dm_deposit',{coins,items,note:form.querySelector('[data-dm-note]').value.trim()},null);
   box.close();
   forceStash=true;
   sequence++;
   loading=false;
   await load();
   if(d.isConnected&&!error.textContent)main.querySelector('[data-live-status]').textContent='Deposit added';
  }catch(e){failure.textContent=err(e);}
 };
 paintCart();
 box.querySelector('input[type=search]').focus();
};
const goodAmount=()=>/^\d+$/.test(amount.value)&&Number.isSafeInteger(+amount.value)&&+amount.value>0;
function enable(){const enabled=goodAmount()&&data;main.querySelector('[data-deposit]').disabled=!enabled||!actor(party.id);main.querySelector('[data-withdraw]').disabled=!enabled||!actor(party.id);main.querySelector('[data-dm-spend]').disabled=!enabled||!data?.is_dm;main.querySelector('.pf-dm-coins').hidden=addButton.hidden=!data?.is_dm;main.querySelector('[data-coin-actions]').hidden=!data||(!data.is_dm&&!actor(party.id));main.querySelector('[data-player-coins]').hidden=!actor(party.id);main.querySelector('[data-stash-help]').hidden=!actor(party.id);}
amount.oninput=enable;main.querySelectorAll('[data-fund-coin]').forEach(b=>b.onclick=()=>{coin=b.dataset.fundCoin;main.querySelectorAll('[data-fund-coin]').forEach(n=>n.setAttribute('aria-pressed',String(n===b)))});main.querySelector('form').onsubmit=e=>e.preventDefault();
async function transact(action,args,c=actor(party.id)){error.textContent='';try{const result=await perform(d,party.id,action,args,c);amount.value='';note.value='';forceStash=true;await load();return result;}catch(e){error.textContent=err(e);return null;}finally{enable();}}
for(const [sel,action,mode]of [['[data-deposit]','deposit'],['[data-withdraw]','withdraw'],['[data-dm-spend]','dm_adjust','spend']])main.querySelector(sel).onclick=()=>{if(!goodAmount())return;try{const source=action==='deposit'?shopWallet(actor(party.id)):data.coins;if(action!=='dm_adjust'||mode==='spend')ForgeCoinMath.adjust(source,+amount.value,coin,'spend');}catch(e){error.textContent=err(e);return;}transact(action,{amount:+amount.value,coin,note:note.value.trim(),...(mode?{mode}:{})},action==='dm_adjust'?null:actor(party.id));};
function paint(){if(!data)return;main.querySelector('[data-fund-balances]').innerHTML=Object.keys(ForgeCoinMath.rates).map(k=>`<div data-metal="${k}"><small>${k.toUpperCase()}</small><strong>${E(data.coins[k]||0)}</strong></div>`).join('');main.querySelector('[data-fund-total]').innerHTML=`<span>Total value</span><strong>${E(ForgeCoinMath.total(data.coins)/100)} <small>gp</small></strong>`;const c=actor(party.id);main.querySelector('[data-fund-actor]').textContent=c?'Acting character: '+c.name+' · Personal funds: '+textTotal(shopWallet(c)):data.is_dm?'':'Open your party character’s sheet to transfer coins or items.';
const stash=main.querySelector('[data-fund-stash]');if(forceStash||!stash.contains(document.activeElement)){forceStash=false;stash.innerHTML=data.stash.map(s=>`<article class="pf-stash-row"><div><div class="pf-stash-title"><strong>${E(s.item.name)}</strong><span class="pf-stock-count">${E(s.quantity)} in stock</span></div><small>${E(s.item.weight||0)} lb each · Added by ${E(s.added_by_name)} (${E(s.character_name)})</small><details><summary>Item details</summary><p>${E(s.item.notes||'No notes')}</p><pre>${E(JSON.stringify({properties:s.item.properties,rarity:s.item.rarity,value:s.item.cost,weaponCategory:s.item.weaponCategory,modifiers:s.item.modifiers,attack:s.item.attack,resource:s.item.resource,magicEffects:s.item.magicEffects},null,2))}</pre></details></div>${c?`<label>Qty to take<input type="number" data-take-qty="${E(s.id)}" min="1" max="${s.quantity}" step="1" value="1" aria-label="Quantity of ${E(s.item.name)} to take"></label><button type="button" data-take="${E(s.id)}">Take</button>`:''}${data.is_dm?`<button type="button" data-stash-edit="${E(s.id)}">Edit</button><button type="button" data-stash-remove="${E(s.id)}">Remove</button>`:''}</article>`).join('')||'<div class="pf-empty"><strong>No shared items yet</strong><p>Items added to the fund will appear here.</p></div>';
stash.querySelectorAll('[data-take]').forEach(b=>b.onclick=()=>{const input=stash.querySelector('[data-take-qty="'+b.dataset.take+'"]'),qty=Number(input.value);if(!Number.isInteger(qty)||qty<1||qty>Number(input.max)){error.textContent='Choose an available whole quantity.';return;}transact('item_take',{stash_id:b.dataset.take,quantity:qty,note:note.value.trim()});});
stash.querySelectorAll('[data-stash-remove]').forEach(b=>b.onclick=async()=>{if(await window.forgeConfirm('Remove this shared item? Its details remain in fund history.','Remove shared item'))transact('dm_item_remove',{stash_id:b.dataset.stashRemove,stash_version:data.stash.find(s=>s.id===b.dataset.stashRemove).version,note:note.value.trim()},null)});
stash.querySelectorAll('[data-stash-edit]').forEach(b=>b.onclick=()=>editItem(data.stash.find(s=>s.id===b.dataset.stashEdit)));
}
paintHistory();enable();}
function paintHistory(){
const entries=[...history.values()].sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));main.querySelector('[data-fund-history]').innerHTML=(historyExpanded?entries:entries.slice(0,3)).map(historyEntry).join('')||'<p>No transactions yet.</p>';const list=main.querySelector('[data-fund-history]');
list.classList.toggle('pf-history-expanded',historyExpanded);
if(historyExpanded){list.tabIndex=0;list.setAttribute('role','region');list.setAttribute('aria-label','Full transaction history');}
else{for(const attr of ['tabindex','role','aria-label'])list.removeAttribute(attr);}
historyToggle.hidden=entries.length<=3&&!more;
historyToggle.textContent=historyExpanded?'Show recent history':'Show full history';
historyToggle.setAttribute('aria-expanded',String(historyExpanded));
main.querySelector('[data-fund-older]').hidden=!historyExpanded||!more;
}
historyToggle.onclick=()=>{historyExpanded=!historyExpanded;paintHistory();};
function editItem(s){const box=makeDialog('Edit shared item','pf-editor');box.querySelector('main').innerHTML=`<form><label>Name<input name="name" maxlength="120" required value="${E(s.item.name)}"></label><label>Quantity<input name="quantity" type="number" min="1" max="10000" step="1" required value="${s.quantity}"></label><label>Weight per item<input name="weight" type="number" min="0" max="100000" step="any" required value="${E(s.item.weight||0)}"></label><label>Note<input name="note" maxlength="300"></label><button type="submit">Save shared item</button><p role="alert"></p></form>`;box.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=e.target;try{await perform(box,party.id,'dm_item_edit',{stash_id:s.id,stash_version:s.version,name:f.elements.name.value,quantity:+f.elements.quantity.value,weight:+f.elements.weight.value,note:f.elements.note.value},null);box.close();forceStash=true;await load();}catch(e){f.querySelector('[role=alert]').textContent=err(e)}};}
async function load(older=false){if(loading||busy)return;const token=++sequence,id=party.id;loading=true;try{if(connection().user?.id!==uid)throw Error('Your account changed. Reopen the fund.');const next=await rpc('forge_party_fund_state',{p_id:id,p_before:older?oldest:null});if(!d.isConnected||id!==party.id||token!==sequence)return;data=next;for(const t of next.history)history.set(t.id,t);if(older||!oldest)oldest=next.history.at(-1)?.id||oldest;more=older?next.history.length===100:more||next.history.length===100;main.querySelector('[data-live-status]').textContent='Updated '+new Date().toLocaleTimeString();error.textContent='';paint();}catch(e){if(d.isConnected&&token===sequence){error.textContent=err(e);if(/access denied|Sign in/i.test(e.message)){data=null;history.clear();more=false;historyExpanded=false;paintHistory();main.querySelector('[data-fund-stash]').replaceChildren();for(const sel of ['[data-fund-balances]','[data-fund-total]','[data-fund-actor]'])main.querySelector(sel).replaceChildren();enable();stop();}}}finally{if(token===sequence)loading=false;}}
function stop(){if(channel){connection().client?.removeChannel(channel);channel=null;}clearInterval(interval);}
function watch(){stop();const {client}=connection();channel=client.channel('party-fund:'+party.id+':'+crypto.randomUUID()).on('postgres_changes',{event:'INSERT',schema:'public',table:'party_transactions',filter:'party_id=eq.'+party.id},()=>load()).subscribe();interval=setInterval(()=>{if(!document.hidden)load()},15000);}
selector.onchange=()=>{depositDialog?.close();historyExpanded=false;main.querySelector('[data-coin-actions]').open=false;amount.value=note.value='';party=choices.find(p=>p.id===selector.value);sequence++;loading=false;data=null;history.clear();oldest=null;more=false;for(const sel of ['[data-fund-balances]','[data-fund-total]','[data-fund-stash]','[data-fund-history]'])main.querySelector(sel).replaceChildren();paintHistory();enable();watch();load();};main.querySelector('[data-fund-refresh]').onclick=()=>load();main.querySelector('[data-fund-older]').onclick=()=>load(true);d.addEventListener('close',()=>{stop();depositDialog?.close();if(panel===d)panel=null;});watch();load();}
async function sendItem(c,id){if(busy)return;const party=chosenParty(c),{user}=connection();if(!user||!party){open();return;}const ref=window.ForgeCloud.characterRef(c.id);if(party.character_id!==ref?.id){open();return;}const item=c.equipmentItems.find(i=>i.id===id);if(!item||item.quantity<1)return;
const d=makeDialog('Send to party fund','pf-editor');d.querySelector('main').innerHTML=`<p>${E(item.name)} → ${E(party.name)}</p><p>It will be unequipped and unattuned. All other item properties are preserved.</p><form><label>Quantity<input type="number" name="quantity" min="1" max="${item.quantity}" step="1" required value="${item.quantity}"></label><label>Note (optional)<input name="note" maxlength="300"></label><button type="submit">Send to party fund</button><p role="alert"></p></form>`;
d.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=e.target,qty=Number(f.elements.quantity.value);if(!Number.isInteger(qty)||qty<1||qty>item.quantity)return;try{if(character()?.id!==c.id)throw Error('Your active character changed. Reopen the item.');const result=await perform(d,party.id,'item_add',{item_id:id,quantity:qty,note:f.elements.note.value.trim()},character());d.close();toast('Sent '+qty+' × '+item.name,async()=>{const current=character();if(current?.id!==c.id)throw Error('Open the original character to undo this transfer.');const confirm=makeDialog('Undo item transfer');confirm.querySelector('main').textContent='Returning the item to your character…';try{await perform(confirm,party.id,'undo_item',{transaction_id:result.transaction_id,note:'Undo item transfer'},current);}finally{confirm.close();}});}catch(e){f.querySelector('[role=alert]').textContent=err(e)}};}
function toast(message,undo){document.getElementById('partyFundToast')?.remove();const t=document.createElement('div');t.id='partyFundToast';t.className='pf-toast';t.setAttribute('role','status');t.textContent=message+' · ';const b=document.createElement('button');b.type='button';b.textContent='Undo';t.append(b);document.body.append(t);let timer=setTimeout(()=>t.remove(),12000);b.onclick=async()=>{clearTimeout(timer);b.disabled=true;try{await undo();t.textContent='Item returned to your equipment';}catch(e){t.replaceChildren(document.createTextNode(err(e)+' · '),b);b.textContent='Retry Undo';b.disabled=false;}timer=setTimeout(()=>t.remove(),b.disabled?5000:12000);};}
function dragStart(){zone?.remove();zone=document.createElement('div');zone.className='pf-drop-zone';zone.textContent='💰 Drop here to send to party fund';zone.setAttribute('role','status');document.body.append(zone);hover=false;}
function dragMove(x,y,row){if(!zone)return false;const r=zone.getBoundingClientRect();hover=x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;zone.classList.toggle('is-over',hover);if(row){const h=row.getBoundingClientRect().height;row.style.top=Math.min(parseFloat(row.style.top),r.top-h-8)+'px';}return hover;}
function dragEnd(){zone?.remove();zone=null;const over=hover;hover=false;return over;}
window.addEventListener('forge:account-changed',()=>{panel?.close();zone?.remove();zone=null;requests.clear();document.getElementById('partyFundToast')?.remove();});
window.ForgePartyFund={open,sendItem,dragStart,dragMove,dragEnd};
})();
