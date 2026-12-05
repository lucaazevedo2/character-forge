/* Full reference text is independent of summaries and mechanical metadata. */
function providedRuleName(name){
 let text=String(name||'').replace(/ · Future$|\s*\([^)]*\)/g,'');
 text=text.replace(/^Spellcasting: .*/,'Spellcasting').replace(/^(Fighting Style|Eldritch Invocation|Metamagic|Channel Divinity|Flexible Casting):\s*/,'');
 if(text==='Divine Intervention Improvement')text='Divine Intervention';
 if(text==='Signature Spell')text='Signature Spells';
 if(text==='Converting Spell Slot')text='Converting a Spell Slot to Sorcery Points';
 return text.replace(/[^a-z0-9]/gi,'').toLowerCase();
}
const providedSourceBooks = new Set([
 "Player's Handbook", "Dungeon Master's Guide", "Dungeon Master’s Guide",
 "Xanathar's Guide to Everything", "Tasha's Cauldron of Everything", "Sword Coast Adventurer's Guide",
 "Mythic Odysseys of Theros", "Eberron: Rising from the Last War", "Bigby Presents: Glory of the Giants",
 "Van Richten's Guide to Ravenloft", "Guildmaster's Guide to Ravnica", "Fizban's Treasury of Dragons",
 "Explorer's Guide to Wildemount", "Dragonlance: Shadow of the Dragon Queen", "Amonkhet", "Plane Shift: Kaladesh"
]);
const providedSourceGroup = /^(?:(?:Archived )?Unearthed Arcana$|The following domains are designed for )/;
const providedSourceLine = line => providedSourceBooks.has(line) || /^(?:Source: )?Unearthed Arcana \d/.test(line || '');
const providedOrdinal = /^(?:[1-9]|1\d|20)(?:st|nd|rd|th)(?:[–-](?:[1-9]|1\d|20)(?:st|nd|rd|th))?$/;

function providedRulesTable(headers, rows, caption = '', rowHeading = esc) {
 return '<div class="provided-rules-table" tabindex="0" role="region" aria-label="' +
  esc(caption || headers[0] + ' and ' + headers[1]) + '"><table>' +
  (caption ? '<caption>' + esc(caption) + '</caption>' : '') +
  '<thead><tr>' + headers.map(cell => '<th scope="col">' + esc(cell) + '</th>').join('') +
  '</tr></thead><tbody>' + rows.map(([label, ...cells]) => '<tr><th scope="row">' +
   rowHeading(label) + '</th>' + cells.map((cell, index) => '<td>' + (/\bSpells?$/i.test(headers[index + 1]) ? ForgeReferenceFormat.spellCells(cell) : esc(cell)) + '</td>').join('') + '</tr>').join('') +
  '</tbody></table></div>';
}

function providedSourceTable(lines, start, headers, subclassLink) {
 let next = start;
 let html = '';
 let caption = '';
 let rowHeading = subclassLink;
 let rows = [];
 const flush = () => {
  if (rows.length) html += providedRulesTable(headers, rows, caption, rowHeading);
  rows = [];
 };
 while (next < lines.length) {
  if (providedSourceGroup.test(lines[next])) {
   flush();
   const group = lines[next++];
   if (group.endsWith('.')) {
    html += '<p>' + esc(group) + '</p>';
    caption = '';
   } else {
    caption = group;
    rowHeading = esc;
   }
   continue;
  }
  if (!providedSourceLine(lines[next + 1])) break;
  const name = lines[next++];
  const books = [];
  while (providedSourceLine(lines[next])) books.push(lines[next++]);
  rows.push([name, books.join(' · ')]);
 }
 flush();
 return {html, next};
}

function providedLevelTable(lines, start) {
 const header = lines[start];
 const column = lines[start + 1] || '';
 const standard = /^(?:[A-Z][a-z]+ (?:Slot )?)?Levels?$/;
 if (!standard.test(header) || !/^(?:.*Spells?|Sorcery Point Cost|Maximum Ki Points for a Spell|Number of Runes|Banishes Creatures of CR.*)$/.test(column)) return null;

 const headers = [header, column];
 let next = start + 2;
 while (headers.length < 6 && /^\w+ (?:Moon )?Spells$/.test(lines[next] || '')) headers.push(lines[next++]);
 if (!providedOrdinal.test(lines[next])) return null;

 const rows = [];
 while (providedOrdinal.test(lines[next])) {
  const row = [lines[next++]];
  for (let index = 1; index < headers.length; index++) {
   const value = lines[next];
   if (!value || providedOrdinal.test(value)) return null;
   next++;
   let cell = value;
   while (lines[next] === ',' && lines[next + 1]) {
    cell += ', ' + lines[next + 1];
    next += 2;
   }
   row.push(cell);
  }
  rows.push(row);
 }
 return {html: providedRulesTable(headers, rows), next};
}

function providedBeastShapes(lines, start) {
 const headers = ['Level', 'Max. CR', 'Limitations', 'Example'];
 if (lines.slice(start, start + 5).join('|') !== 'Beast Shapes|' + headers.join('|')) return null;
 const next = start + 16;
 const cells = lines.slice(start + 5, next);
 if (cells[0] !== '2nd' || cells[4] !== '4th' || cells[8] !== '8th') return null;
 return {
  html: providedRulesTable(headers, [cells.slice(0, 4), cells.slice(4, 8), [...cells.slice(8, 10), '—', cells[10]]], 'Beast Shapes'),
  next
 };
}

const providedRollTables = {
 'Experimental Elixir': ['d6', 'Effect', 6, 4],
 'Wild Magic': ['d8', 'Effect', 8, 1],
 'Spirit Tales': ['Bardic Insp. Die', 'Tale Told Through You', 12, 2],
 'Merciful Mask': ['d6', 'Mask Appearance', 6, 1],
 'Feywild Gifts': ['d6', 'Gift', 6, 1],
 'Swarm Appearance': ['d4', 'Appearance', 4, 1],
 'Manifestations of Order': ['d6', 'Manifestation', 6, 1],
 "Genie's Vessel": ['d6', 'Vessel', 6, 1]
};
const providedJoinLines = lines => lines.join(' ').replace(/ +([,.;:!?])/g, '$1');

function providedRollTable(lines, start) {
 const caption = lines[start] === 'd6' && lines[start + 1] === 'Map Form' ? '' : lines[start];
 const definition = caption ? Object.hasOwn(providedRollTables, caption) && providedRollTables[caption] : ['d6', 'Map Form', 6, 1];
 if (!definition) return null;
 const [die, effect, count, lastCellLength] = definition;
 const header = start + (caption ? 1 : 0);
 if (lines[header] !== die || lines[header + 1] !== effect) return null;

 let next = header + 2;
 const rows = [];
 for (let roll = 1; roll <= count; roll++) {
  if (lines[next++] !== String(roll)) return null;
  const end = roll === count ? next + lastCellLength : lines.indexOf(String(roll + 1), next);
  if (end <= next || end > lines.length) return null;
  rows.push([String(roll), providedJoinLines(lines.slice(next, end))]);
  next = end;
 }
 return {html: providedRulesTable([die, effect], rows, caption), next};
}

function providedSurgeTable(lines, start) {
 const caption = 'Wild Magic Surge';
 const headers = ['d100', 'Effect', 'd100', 'Effect'];
 if (lines.slice(start, start + 5).join('|') !== [caption, ...headers].join('|')) return null;
 const rows = [];
 let next = start + 5;
 const isRange = line => /^\d{2}-\d{2}$/.test(line || '');
 while (isRange(lines[next])) {
  const range = lines[next++];
  const effectStart = next;
  while (next < lines.length && !isRange(lines[next])) next++;
  rows.push([range, providedJoinLines(lines.slice(effectStart, next))]);
 }
 if (rows.length !== 50) return null;
 // Use one roll/effect pair per row so the table stays readable on narrow screens.
 rows.sort(([left], [right]) => left.localeCompare(right));
 return {html: providedRulesTable(headers.slice(0, 2), rows, caption), next};
}

function providedRulesHTML(text, subclassLink = esc) {
 const lines = ForgeReferenceFormat.tokenize(text);
 let html = '';
 let pending = [];
 const flush = () => {
  html += ForgeReferenceFormat.prose(pending);
  pending = [];
 };
 for (let index = 0; index < lines.length;) {
  const line = lines[index];
  const structure = lines[index + 1] === 'Source' && providedSourceLine(lines[index + 3])
   ? providedSourceTable(lines, index + 2, [line, 'Source'], subclassLink)
   : providedLevelTable(lines, index) ||
     (line === 'Beast Shapes' ? providedBeastShapes(lines, index) : providedRollTable(lines, index)) ||
     (line === 'Wild Magic Surge' ? providedSurgeTable(lines, index) : null) ||
     ForgeReferenceFormat.namedTable(lines, index, providedRulesTable) ||
     (ForgeReferenceFormat.creatureAt(lines, index) ? ForgeReferenceFormat.creature(lines, index) : null);
  if (structure?.html) {
   flush();
   html += structure.html;
   index = structure.next;
   continue;
  }
  // A short standalone caption directly preceding a recognized table belongs above that table.
  if (line.length <= 75 && (providedLevelTable(lines, index + 1) ||
    ForgeReferenceFormat.namedTable(lines, index + 1, providedRulesTable))) {
   flush();
   html += '<p class="provided-rules-heading"><strong>' + esc(line) + '</strong></p>';
  } else {
   pending.push(line);
  }
  index++;
 }
 flush();
 return '<div class="provided-rules-copy class-rules-copy">' + html + '</div>';
}
function providedFeatureText(f,source){
 if(f.characterOverride)return null;
 const key=String(source||f.source||'').split('dnd5e.wikidot.com/')[1]?.split(/[?#]/)[0];
 let page=PROVIDED_FEATURE_RULES.pages[key];
 if(!page)return null;
 if(/^Eldritch Invocation:/.test(f.name))page=PROVIDED_FEATURE_RULES.pages['warlock:eldritch-invocations']||page;
 const name=providedRuleName(f.name);
 let text=page.sections[name];
 if(!text&&/^Circle of the Land(?::|$)/.test(f.name))text=page.sections.circlespells;
 if(!text&&name===providedRuleName(page.title))text=page.text;
 return text||null;
}
const classRulesBeforeSupplied=classRulesContent;
classRulesContent=function(f,source,subclassLink){
 const text=providedFeatureText(f,source);
 return text?{html:providedRulesHTML(text,subclassLink),label:'Provided full rules · 2014'}:classRulesBeforeSupplied(f,source);
};
const subclassRulesBeforeSupplied=subclassRulesContent;
subclassRulesContent=function(f,source,subclassLink){
 const text=providedFeatureText(f,source);
 return text?{html:providedRulesHTML(text,subclassLink),label:'Provided full rules · 2014'}:subclassRulesBeforeSupplied(f,source);
};
// Feat exports split inline links onto separate lines. Reflow only these descriptions.
function providedFeatRulesHTML(text){
 const lines=String(text||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean),blocks=[];let pending='';
 const flush=()=>{if(pending){blocks.push({kind:'paragraph',text:pending});pending=''}};
 const heading=line=>line.length<65&&line.split(/\s+/).length<=6&&/^[A-Z][^.?!:]*\.$/.test(line)&&! /^(You|Your|When|While|If|The|A |An |As |At |On |Once|Choose|Increase|Gain|Learn|This|It |For |In |To )/.test(line);
 for(const line of lines){
  if(/^(Source|Prerequisites?):/i.test(line)){flush();blocks.push({kind:'metadata',text:line});continue}
  if(heading(line)){flush();blocks.push({kind:'heading',text:line});continue}
  if(pending&&/[.!?:;]$/.test(pending)&&!/^[a-z,;:)]/.test(line)){flush()}
  pending+=(pending?' ':'')+line;
 }
 flush();let html='',list=false;const closeList=()=>{if(list){html+='</ul>';list=false}};
 for(let i=0;i<blocks.length;i++){const block=blocks[i];if(block.kind==='metadata'){closeList();const split=block.text.indexOf(':');html+='<p class="feat-rules-meta"><strong>'+esc(block.text.slice(0,split+1))+'</strong> '+esc(block.text.slice(split+1).trim())+'</p>';continue}if(block.kind==='heading'){closeList();html+='<h4 class="feat-benefit-heading">'+esc(block.text)+'</h4>';continue}
  if(list)html+='<li>'+esc(block.text)+'</li>';else html+='<p>'+esc(block.text)+'</p>';
  if(/benefits?:$/i.test(block.text)&&!blocks.slice(i+1).some(row=>row.kind==='heading')){html+='<ul class="feat-benefits">';list=true}
 }
 closeList();return '<div class="provided-rules-copy feat-rules-copy">'+html+'</div>';
}
function providedFeatRules(f){return PROVIDED_FEATURE_RULES.feats[f.id]||null}
const helpBeforeSuppliedFeats=subclassRulesHelpHTML;
subclassRulesHelpHTML=function(f,source,kind){
 if(kind!=='feat'||f.characterOverride)return helpBeforeSuppliedFeats(f,source,kind);
 const text=providedFeatRules(f);if(!text)return '';
 const id='feat-rules-help-'+(++subclassRulesHelpSequence);
 return `<button type="button" class="subclass-rules-help" data-rules-toggle aria-label="Show rules for ${esc(f.name)}" aria-expanded="false" aria-pressed="false" aria-controls="${id}" title="Show full feat rules">?</button><section class="subclass-rules-popover" id="${id}" role="region" aria-label="${esc(f.name)} rules" hidden><h4>${esc(f.name)}</h4><p class="rules-text-kind">Provided full rules · 2014</p>${providedFeatRulesHTML(text)}${sourceLink(f.source)}</section>`;
};
const featPreviewBeforeSupplied=featPickerPreview;
featPickerPreview=function(f,context){
 const html=featPreviewBeforeSupplied(f,context),text=f&&providedFeatRules(f);
 return html+(text?`<details class="provided-feat-reference"><summary>Full feat description</summary>${providedFeatRulesHTML(text)}</details>`:'');
};
