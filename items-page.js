/* Full-page catalog, shared filters, and explicit setting opt-in. */
const ITEM_PAGE_SIZE=50;
const itemExplorerState={query:'',rarity:'all',setting:'all',source:'all',allowSettings:false,page:0};
function itemExplorerMatches(it,state){return (state.allowSettings||!it.setting||it.setting==='General')&&(state.rarity==='all'||state.rarity==='Mundane'&&!isMagicItem(it)||isMagicItem(it)&&magicRarity(it)===state.rarity)&&(state.setting==='all'||(it.setting||'General')===state.setting)&&(state.source==='all'||it.sourceBook===state.source)&&[it.name,it.itemType,it.setting,it.sourceBook,it.equipment_category?.name].filter(Boolean).join(' ').toLowerCase().includes(state.query.trim().toLowerCase())}
let itemExplorerCatalog,itemExplorerSorted;
function itemExplorerPageItems(items,state){
 if(items!==itemExplorerCatalog){itemExplorerCatalog=items;itemExplorerSorted=items.slice().sort((a,b)=>a.name.localeCompare(b.name,undefined,{sensitivity:'base'}))}
 return itemExplorerSorted.filter(it=>itemExplorerMatches(it,state));
}
openItemExplorer=function(){view='items';render();};
function depositItemHeading(it){
 const magic=isMagicItem(it);
 const metadata=[it.itemType||it.equipment_category?.name||'Equipment',magic&&it.attunement?'Attunement':'',it.sourceBook].filter(Boolean);
 return `<h3 class="pf-item-name">${esc(it.name)}</h3><div class="pf-item-meta"><span class="pf-rarity ${magicRarityClass(it)}">${esc(magic?magicRarity(it):'Mundane')}</span><span>${esc(metadata.join(' · '))}</span></div>`;
}
function renderItemExplorerPage(el,onPick,onCustom){
 const s=onPick?{query:'',rarity:'all',setting:'all',source:'all',allowSettings:true,page:0}:itemExplorerState;el.innerHTML=`<section class="items-page"><header><h2>${onPick?'Browse items':'Item Explorer'}</h2>${onPick?'':'<p class="hint">Everyday equipment and magical treasures. Magic items can only be added with confirmation.</p>'}</header><div class="item-explorer-controls"><label>Search items<input type="search" data-explorer-search placeholder="Search all items…"></label><label class="item-settings-toggle"><input type="checkbox" data-allow-settings> Include setting-specific items ${onPick?'':'<span class="hint">DM permission</span>'}</label></div><div class="item-page-toolbar"><p data-item-count role="status"></p>${onCustom?'<button type="button" data-deposit-custom>Custom item</button>':'<span>Alphabetical · 50 per page</span>'}</div><div class="item-page-results"></div><footer class="item-page-pagination"><button type="button" class="btn ghost" data-prev>Previous</button><span data-page></span><button type="button" class="btn ghost" data-next>Next</button></footer></section>`;
 const root=el.querySelector('.items-page');magicInstallFilters(root,()=>{s.rarity=root.querySelector('[data-item-rarity]').value;s.setting=root.querySelector('[data-item-setting]').value;s.source=root.querySelector('[data-item-source]').value;s.page=0;paint()});
 const search=root.querySelector('[data-explorer-search]'),toggle=root.querySelector('[data-allow-settings]'),setting=root.querySelector('[data-item-setting]');search.value=s.query;toggle.checked=s.allowSettings;for(const key of ['rarity','setting','source'])root.querySelector('[data-item-'+key+']').value=s[key];
 root.querySelector('[data-deposit-custom]')?.addEventListener('click',()=>onCustom(s.query.trim(),true));
 function emptyResults(host){
  const name=s.query.trim();
  if(!onCustom||!name){
   host.innerHTML='<p class="hint">No matching items. Try changing your filters.</p>';
   return;
  }
  host.innerHTML=`<div class="pf-custom-empty"><strong>No matches for ${esc(name)}</strong><div><button type="button" class="pf-primary" data-plain>Add plain item</button><button type="button" data-build>Customize item</button></div></div>`;
  host.querySelector('[data-plain]').onclick=()=>onCustom(name,false);
  host.querySelector('[data-build]').onclick=()=>onCustom(name,true);
 }
 let filterChips;
 if(onPick){
  const controls=root.querySelector('.item-explorer-controls');
  const filters=document.createElement('details');
  filters.className='pf-catalog-filters';
  filters.innerHTML='<summary>Filters</summary><div class="pf-filter-panel"></div>';
  filters.querySelector('div').append(toggle.closest('label'),controls.querySelector('.magic-filters'));
  controls.append(filters);
  filterChips=document.createElement('div');
  filterChips.className='pf-filter-chips';
  controls.after(filterChips);
 }
 function paintFilterChips(){
  if(!filterChips)return;
  filterChips.replaceChildren();
  const addChip=(label,reset)=>{
   const chip=document.createElement('button');
   chip.type='button';
   chip.textContent=label+' ×';
   chip.setAttribute('aria-label','Clear '+label+' filter');
   chip.onclick=()=>{
    reset();
    s.page=0;
    paint();
    (filterChips.querySelector('button')||root.querySelector('.pf-catalog-filters summary')).focus();
   };
   filterChips.append(chip);
  };
  for(const key of ['rarity','setting','source']){
   if(s[key]==='all')continue;
   const select=root.querySelector('[data-item-'+key+']');
   addChip(select.selectedOptions[0]?.textContent||s[key],()=>{s[key]=select.value='all'});
  }
  if(!s.allowSettings)addChip('General items only',()=>{s.allowSettings=toggle.checked=true});
 }
 function paint(){setting.disabled=!s.allowSettings;paintFilterChips();const items=itemExplorerPageItems(allItems(),s),pages=Math.ceil(items.length/ITEM_PAGE_SIZE);s.page=Math.max(0,Math.min(s.page,pages-1));root.querySelector('[data-item-count]').textContent=items.length+' items';const host=root.querySelector('.item-page-results');host.replaceChildren();for(const it of items.slice(s.page*ITEM_PAGE_SIZE,(s.page+1)*ITEM_PAGE_SIZE)){const row=document.createElement('article');row.className='item-compact-row';row.innerHTML=`<div class="item-compact-info">${itemDescriptionDisclosureHTML(it,onPick?depositItemHeading(it):`<h3 class="${magicRarityClass(it)}">${esc(it.name)}</h3>${isMagicItem(it)?magicMetadataHTML(it):`<p class="hint">Mundane · ${esc(it.equipment_category?.name||'Equipment')}${it.damage?' · '+esc(it.damage.damage_dice||''):''}${it.armor_class?' · AC '+it.armor_class.base:''} · ${shopPrice(it)===null?'Unpriced':esc(it.cost.quantity+' '+it.cost.unit)}</p>`}`)}</div><button type="button" class="${onPick?'pf-catalog-add':'btn ghost'}" data-acquire ${onPick?`aria-label="Add ${esc(it.name)} to deposit"`:''}>${onPick?'<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg><span class="pf-add-count" aria-hidden="true" hidden></span>':isMagicItem(it)?'Add to sheet':'Equipment shop'}</button>`;row.querySelector('[data-acquire]').onclick=()=>{if(onPick){
 const button=row.querySelector('[data-acquire]');
 const badge=button.querySelector('.pf-add-count');
 onPick(it,count=>{
  clearTimeout(button.feedbackTimer);
  badge.textContent='×'+count;
  badge.hidden=false;
  button.classList.add('pf-added');
  button.feedbackTimer=setTimeout(()=>{badge.hidden=true;button.classList.remove('pf-added');},850);
 });
 return;
 }if(isMagicItem(it))magicConfirmAdd(null,it,()=>{root.querySelector('[data-item-count]').textContent=it.name+' added to sheet.'});else itemExplorerOpenShop(root)};host.append(row)}if(!items.length)emptyResults(host);root.querySelector('[data-page]').textContent=pages?'Page '+(s.page+1)+' of '+pages:'No results';root.querySelector('[data-prev]').disabled=s.page===0;root.querySelector('[data-next]').disabled=(s.page+1)>=pages;}
 search.oninput=()=>{s.query=search.value;s.page=0;paint()};toggle.onchange=()=>{s.allowSettings=toggle.checked;if(!s.allowSettings){s.setting='all';setting.value='all'}s.page=0;paint()};for(const [selector,delta] of [['[data-prev]',-1],['[data-next]',1]])root.querySelector(selector).onclick=()=>{s.page+=delta;paint();if(onPick)root.querySelector('.item-page-results').scrollTop=0;else root.scrollIntoView({block:'start',behavior:'instant'})};paint();
}
function itemExplorerOpenShop(root){if(!chars.length){root.querySelector('[data-item-count]').textContent='Create a character first to use the equipment shop.';return}const box=document.createElement('dialog');box.className='settings-dialog magic-confirm';box.innerHTML=`<div class="settings-body"><h2>Choose a character</h2><label>Character<select>${chars.map((c,i)=>`<option value="${i}">${esc(c.name||'Unnamed character')}</option>`).join('')}</select></label></div><div class="settings-footer"><button class="btn ghost" data-cancel>Cancel</button><button class="btn primary" data-open>Open shop</button></div>`;box.querySelector('[data-cancel]').onclick=()=>box.remove();box.querySelector('[data-open]').onclick=()=>{const c=chars[Number(box.querySelector('select').value)];box.remove();draft=c;activeId=c.id;view='sheet';render();openItemShop(c)};document.body.append(box);box.showModal()}
