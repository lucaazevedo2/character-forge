const vm=require('vm'),fs=require('fs'),assert=require('assert');
let js=fs.readFileSync(require('path').join(__dirname,'../index.html'),'utf8').split('<script>').find(script=>script.includes('const FEATS=')).split('</script>')[0].split('(async function(){\n  const saved=')[0];
const stub=new Proxy(function(){},{get:(t,k)=>k==='style'?{}:k==='querySelectorAll'?()=>[]:k==='querySelector'?()=>stub:k==='classList'?{add(){},remove(){},toggle(){}}:stub,apply:()=>stub,set:()=>true});
const ctx=vm.createContext({console,document:stub,window:stub,localStorage:{getItem:()=>null},location:{hash:''},setTimeout:()=>0,clearTimeout(){},crypto:require('crypto').webcrypto});
vm.runInContext(js,ctx);
const before=vm.runInContext('JSON.stringify({feats:FEATS,features:FEATURES,subFeatures:SUBCLASS_FEATURE_INDEX})',ctx);
for(const file of ['provided-feature-rules-data.js','reference-format.js','provided-feature-rules.js','race-reference-data.js'])vm.runInContext(fs.readFileSync(require('path').join(__dirname,'..',file),'utf8'),ctx);
assert.strictEqual(vm.runInContext('JSON.stringify({feats:FEATS,features:FEATURES,subFeatures:SUBCLASS_FEATURE_INDEX})',ctx),before,'summaries and mechanics changed');
vm.runInContext(`
if(Object.keys(PROVIDED_FEATURE_RULES.feats).length!==87)throw Error('missing feat text');
for(const f of FEATS){if(!providedFeatRules(f)||!featPickerPreview(f).includes('Full feat description')||!subclassRulesHelpHTML(f,f.source,'feat').includes(providedFeatRulesHTML(providedFeatRules(f))))throw Error('missing feat reference '+f.id)}
const protector={name:'Ancestral Protectors',desc:['Keep this summary.']};
const p=subclassRulesContent(protector,'https://dnd5e.wikidot.com/barbarian:ancestral-guardian');
if(!p.html.includes('disadvantage')||!p.html.includes('resistance')||p.html.includes('Spirit Shield'))throw Error('feature boundaries');
const elixir=subclassRulesContent({name:'Experimental Elixir'},'https://dnd5e.wikidot.com/artificer:alchemist');
if(!elixir.html.includes('Transformation.')||!elixir.html.includes('two at 6th level'))throw Error('table or scaling lost');
if(!classRulesContent({name:'Brutal Critical (3 dice)'},'https://dnd5e.wikidot.com/barbarian').html.includes('17th level'))throw Error('class alias');
if(!classRulesContent({name:'Eldritch Invocation: Agonizing Blast'},'https://dnd5e.wikidot.com/warlock').html.includes('Charisma modifier'))throw Error('invocation lookup');
if(providedFeatureText({name:'Ancestral Protectors'},'https://example.com/homebrew'))throw Error('custom source collision');
if(providedFeatureText({...protector,characterOverride:true},'https://dnd5e.wikidot.com/barbarian:ancestral-guardian'))throw Error('character override ignored');
if(providedRulesHTML('<script>alert(1)</script>').includes('<script>'))throw Error('unsafe text');
const missing=[];for(const [key,rows] of Object.entries(SUBCLASS_FEATURE_INDEX))for(const f of rows)if(!providedFeatureText(f,'https://dnd5e.wikidot.com/'+key))missing.push(key+' '+f.name);
if(missing.length)throw Error('subclass reference gaps: '+missing.join('; '));
console.log('PASS subclass full rules and boundaries, all 87 feat references, summary/mechanics preservation, aliases, custom isolation and escaping');
`,ctx);

for(const [id,text] of Object.entries(vm.runInContext('PROVIDED_FEATURE_RULES.feats',ctx))){ctx.formatText=text;const formatted=vm.runInContext('providedFeatRulesHTML(formatText)',ctx);const flat=formatted.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();assert.equal(flat,vm.runInContext('esc(formatText)',ctx).replace(/\s+/g,' ').trim(),'rules text changed: '+id)}
const cart=vm.runInContext("providedFeatRulesHTML(PROVIDED_FEATURE_RULES.feats.cartomancer)",ctx);assert(cart.includes('You learn the Prestidigitation cantrip'));assert(cart.includes('<h4 class="feat-benefit-heading">Card Tricks.</h4>'));assert(vm.runInContext("providedFeatRulesHTML(PROVIDED_FEATURE_RULES.feats.actor)",ctx).includes('<ul class="feat-benefits">'));assert(!vm.runInContext("providedFeatRulesHTML('<img src=x onerror=alert(1)>')",ctx).includes('<img'));console.log('PASS all feat wording preserved, inline spell names reflowed, benefit headings/lists and escaped source text');

ctx.window = {};
vm.runInContext(fs.readFileSync(require('path').join(__dirname, '../rules-explorer.js'), 'utf8'), ctx);
vm.runInContext(`
let click;
const rulesHost = {
  querySelector: selector => selector === '.rules-explorer' ? {
    addEventListener(type, listener) { if (type === 'click') click = listener; }
  } : null
};
const checkedClasses = CLASSES.filter(klass => !klass.custom);
for (const klass of checkedClasses) {
  window.ForgeRulesExplorer.select('classes', klass.id);
  window.ForgeRulesExplorer.render(rulesHost, 'classes');
  const subclassIds = [...rulesHost.innerHTML.matchAll(/<details class="rules-subclass" id="([^"]+)"/g)].map(match => match[1]);
  for (const [, anchor] of rulesHost.innerHTML.matchAll(/href="\\/classes\\/[^"#]+#(subclass-[^"]+)"/g)) {
    if (!subclassIds.includes(anchor)) throw Error('Broken subclass link on ' + klass.id + ': ' + anchor);
  }
  if (subclassIds.length && !rulesHost.innerHTML.includes('class="rules-subclass-feature"')) throw Error('Missing subclass feature sections on ' + klass.id);
  if (!rulesHost.innerHTML.includes('<section class="rules-feature">')) throw Error('Missing feature blocks for ' + klass.id);
}
for (const page of Object.values(PROVIDED_FEATURE_RULES.pages)) {
  for (const text of Object.values(page.sections)) {
    const html = providedRulesHTML(text);
    // Grouped tables repeat their headers, and Beast Shapes fills an empty cell with a dash.
    const normalize = value => value.replace(/ · |—/g, ' ').replace(/\\s+/g, ' ').replace('d100 Effect d100 Effect', 'd100 Effect')
      .replace(/\\b(?:Oath|Specialty|Path|College|Domain|Circle|Archetype|Tradition|Conclave|Origin|Patron|School) Source\\b/g, ' ')
      .replace(/\\s+([,.;:!?)])/g, '$1').replace(/\\s+/g, ' ').trim();
    const original = normalize(esc(text));
    const formatted = normalize(html.replace(/<[^>]+>/g, ' '));
    const rollOrder = value => {
      const rows = value.split(/ (?=\\d{2}-\\d{2} )/);
      return [rows[0], ...rows.slice(1).sort()].join(' ');
    };
    const compare = text.includes('Wild Magic Surge\\nd100') ? rollOrder : value => value;
    if (compare(formatted) !== compare(original)) {
      throw Error('Formatting changed rules wording: ' + text.slice(0, 90));
    }
  }
}
const oathHTML = providedRulesHTML(PROVIDED_FEATURE_RULES.pages.paladin.sections.sacredoath);
if ((oathHTML.match(/<table>/g) || []).length !== 2 || !oathHTML.includes('<caption>Archived Unearthed Arcana</caption>')) throw Error('Oath sources were not grouped into tables');
const watcherSpells = providedRulesHTML(PROVIDED_FEATURE_RULES.pages['paladin:watchers'].sections.oathspells);
if (!watcherSpells.includes('<th scope="row">3rd</th><td><em>Alarm</em>, <em>Detect Magic</em></td>')) throw Error('Oath spell columns were not restored');
window.ForgeRulesExplorer.select('classes', 'paladin');
window.ForgeRulesExplorer.render(rulesHost, 'classes');
if (!rulesHost.innerHTML.includes('<small>Levels 7, 15, and 20</small>')) throw Error('Missing Sacred Oath milestone levels');
const devotion = 'subclass-paladin-devotion';
if (!rulesHost.innerHTML.includes('href="/classes/paladin#' + devotion + '">Devotion</a>')) throw Error('Missing Devotion jump link');
if (rulesHost.innerHTML.includes('#subclass-paladin-redemption">Redemption</a></th><td>Unearthed Arcana')) throw Error('Archived oath points to published oath');
let scrolled = false, focused = false, prevented = false;
const details = {
  tagName:'DETAILS', open:false,
  querySelector: () => ({focus() { focused = true; }}),
  scrollIntoView() { scrolled = this.open; }
};
document = {getElementById: id => id === devotion ? details : null};
const link = {hash:'#' + devotion, hasAttribute: key => key === 'data-rules-jump'};
click({target:{closest:() => link}, button:0, preventDefault() { prevented = true; }});
if (!details.open || !scrolled || !focused || !prevented) throw Error('Subclass jump did not open, focus and scroll');
for (const [page, section, row] of [
  ['artificer:alchemist', 'experimentalelixir', '6'],
  ['bard:spirits', 'talesfrombeyond', '12'],
  ['sorcerer:wild-magic', 'spellbombardment', '99-00']
]) {
  if (!providedRulesHTML(PROVIDED_FEATURE_RULES.pages[page].sections[section]).includes('<th scope="row">' + row + '</th>')) {
    throw Error('Missing formatted roll table for ' + page);
  }
}
console.log('PASS class and subclass rendering for ' + checkedClasses.length + ' classes, subclass link targets, open-and-scroll behavior, and structured tables');
`, ctx);
