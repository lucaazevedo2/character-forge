const A=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const root=path.join(__dirname,'..'),build=fs.existsSync(path.join(root,'dist','party-fund.js'))?path.join(root,'dist'):root;
const read=file=>fs.readFileSync(path.join(build,file),'utf8');
const {window:w}=new JSDOM('<!doctype html><body></body>',{runScripts:'outside-only'});
const {document:d}=w;
w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
const calls=[];
const client={rpc:async()=>({data:{is_dm:true,coins:{},stash:[],history:[]}}),channel(){return this},on(){return this},subscribe(){return this},removeChannel(){}};
Object.assign(w,{
 ForgeCoinMath:require(path.join(build,'coin-math')),view:'dmtools',setInterval:()=>0,
 ForgeParty:{fundContext:()=>({id:'party',parties:[{id:'party',name:'Party',is_dm:true}]})},
 ForgeCloud:{partyConnection:()=>({client,user:{id:'user'}}),partyFundAction:async(...args)=>{calls.push(args);return {ok:true}}},
 esc:s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
 EQ_TARGETS:[['ac','Armor Class'],['saveAll','All saving throws']],
 openItemExplorer(){},allItems:()=>[{name:'Rope',index:'rope'}],
 isMagicItem:()=>false,magicRarityClass:()=>'',itemDescriptionDisclosureHTML:(_,markup)=>markup,shopPrice:()=>null,
 magicInstallFilters:root=>root.querySelector('.item-explorer-controls').insertAdjacentHTML('beforeend','<div class="magic-filters">'+['rarity','setting','source'].map(k=>'<select data-item-'+k+'><option>all</option></select>').join('')+'</div>')
});
const editor=read('equipment-editor.js'),index=read('index.html');
w.eval(editor.slice(editor.indexOf('function equipmentOptions'),editor.indexOf('const equipmentOpen')));
w.eval(editor.slice(editor.indexOf('function equipmentSetPath'),editor.indexOf('function equipmentCommit')));
w.eval(index.slice(index.indexOf('function parseCustomAttackDice'),index.indexOf('function customAttackCriticalDice')));
for(const file of ['equipment-model.js','items-page.js','party-fund.js'])w.eval(read(file));
const q=s=>d.querySelector(s),tick=()=>new Promise(r=>setImmediate(r));
const builder=()=>q('.pf-item-builder');
const set=(key,value)=>{
 const el=builder().querySelector('[data-eq-field="'+key+'"]');
 if(el.type==='checkbox')el.checked=value;else el.value=value;
 el.dispatchEvent(new w.Event('change',{bubbles:true}));
};
const submit=()=>new w.Event('submit',{cancelable:true});
(async()=>{
 w.ForgePartyFund.open('party');await tick();q('[data-dm-add]').click();
 const search=q('[data-explorer-search]');
 const query=value=>{search.value=value;search.dispatchEvent(new w.Event('input',{bubbles:true}))};
 query('  Ancient Token  ');q('[data-plain]').click();A(!builder());
 query('Yklwa');q('[data-build]').click();A.equal(builder().querySelector('[data-eq-field=name]').value,'Yklwa');
 set('type','weapon');set('weight',2);set('cost.quantity',1);set('properties','Thrown');
 set('attack.damageDice','banana');builder().querySelector('form').onsubmit(submit());A.match(builder().querySelector('[role=alert]').textContent,/Use dice/);
 set('attack.damageDice','1d8');set('attack.damageType','Piercing');set('range.normal',10);set('range.long',30);
 builder().querySelector('form').onsubmit(submit());A(!builder());
 query('Storm Ward');q('[data-build]').click();
 set('type','weapon');set('attack.magicBonus',2);set('attack.extraDamage','1d6');set('attack.extraDamageType','Lightning');
 set('rarity','Rare');set('requiresAttunement',true);set('resource.enabled',true);set('resource.recharge','dawn');
 set('notes','Warns of nearby danger.');
 q('[data-builder-mod]').click();q('[data-builder-mod]').click();
 const mods=[...builder().querySelectorAll('.pf-builder-mod')];
 mods[1].querySelector('[data-target]').value='saveAll';mods[1].querySelector('[data-value]').value=2;
 builder().querySelector('form').onsubmit(submit());A(!builder());
 await q('[data-dm-deposit-form]').onsubmit(submit());
 A.equal(calls.length,1);
 A.equal(calls[0][2],'dm_deposit');
 const [plain,weapon,magic]=JSON.parse(JSON.stringify(calls[0][3].items));
 A.equal(plain.name,'Ancient Token');A.equal(plain.properties,'');A.equal(plain.attack.enabled,false);A.equal(plain.resource.consumeQuantity,false);
 A.deepEqual(weapon.cost,{quantity:1,unit:'gp'});A.equal(weapon.weight,2);A.equal(weapon.weaponCategory,'Simple');A.equal(weapon.properties,'Thrown');
 A.deepEqual(weapon.range,{normal:10,long:30});A.equal(weapon.attack.range,'10/30 ft.');A.equal(weapon.attack.kind,'melee');A.equal(weapon.attack.damageDice,'1d8');A.equal(weapon.attack.damageType,'Piercing');
 A.equal(magic.attack.magicBonus,2);A.equal(magic.attack.extraDamage,'1d6');A.equal(magic.attack.extraDamageType,'Lightning');
 A.equal(magic.rarity,'Rare');A.equal(magic.requiresAttunement,true);A.equal(magic.notes,'Warns of nearby danger.');
 A.deepEqual(magic.resource,{enabled:true,current:3,max:3,recharge:'dawn',consumeQuantity:false});
 A.deepEqual(magic.modifiers,[{target:'ac',operation:'add',value:1},{target:'saveAll',operation:'add',value:2}]);
 const stats=w.computeStats({ac:10,values:{ac:10},abilities:{}},[{...magic,equipped:true,attuned:true}]);
 A.equal(stats.values.ac,11);A.equal(stats.values.save_str,2);
 A.equal(stats.attackStats['inventory:'+magic.id].attack,2);
 console.log('PASS plain custom item, yklwa, invalid dice, and custom magic item with charges and multiple working bonuses');
 w.close();
})().catch(e=>{console.error(e);process.exitCode=1;w.close()});
