/* Run against the checked-in catalog or pass BeautifulSoup JSON / .txt dumps. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const dist = path.resolve(__dirname, '..');

const script = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
  .split('<script>').find(code => code.includes('const FEATS=')).split('</script>')[0]
  .split('(async function(){\n  const saved=')[0];
const noop = () => {};
const stub = new Proxy(noop, {
  get: (_, key) => key === 'style' ? {} : key === 'querySelectorAll' ? () => [] : stub,
  apply: () => stub,
  set: () => true
});
const context = vm.createContext({
  console, document: stub, window: {}, localStorage: {getItem: () => null},
  location: {hash: ''}, setTimeout: () => 0, clearTimeout: noop,
  crypto: require('node:crypto').webcrypto
});
vm.runInContext(script, context);
context.window = {};
for (const name of ['provided-feature-rules-data.js', 'reference-format.js', 'provided-feature-rules.js', 'race-reference-data.js', 'rules-explorer.js']) {
  vm.runInContext(fs.readFileSync(path.join(dist, name), 'utf8'), context, {filename: name});
}

function collect(value, key, entries) {
  if (typeof value === 'string' && value.trim()) {
    entries.push([key, value]);
  } else if (value && typeof value === 'object') {
    if (value.sections && typeof value.sections === 'object' && Object.keys(value.sections).length) {
      collect(value.sections, key, entries);
    } else if (typeof value.text === 'string') {
      collect(value.text, key, entries);
    } else {
      for (const [field, item] of Object.entries(value)) collect(item, key + '/' + field, entries);
    }
  }
}

const args = process.argv.slice(2);
const entries = [];
const problems = [];
if (args.length) {
  let lineageDumps = 0;
  for (const file of args) {
    const content = fs.readFileSync(file, 'utf8');
    const dump = file.endsWith('.json') ? JSON.parse(content) : content;
    if (Array.isArray(dump.lineages)) {
      const {status, error} = require('node:child_process').spawnSync('python3',
        [path.resolve(__dirname, '../scripts/import-race-references.py'), file, '--validate'], {stdio: 'inherit'});
      if (error) throw error;
      assert.equal(status, 0, 'Structured lineage dump audit failed');
      lineageDumps++;
    } else {
      collect(dump, file, entries);
    }
  }
  assert(entries.length || lineageDumps, 'No rules found in the supplied dumps');
} else {
  const pages = vm.runInContext('PROVIDED_FEATURE_RULES.pages', context);
  for (const [key, page] of Object.entries(pages)) collect(page, key, entries);
}

const format = vm.runInContext('providedRulesHTML', context);
const isCreature = text => /\bArmor Class\s*:?\s+[^]*?\bHit Points\s*:?\s+[^]*?\bSTR\s+DEX\s+CON\s+INT\s+WIS\s+CHA\b/i.test(text);
const flattenedFields = /\b(?:Ability Score Increase|Skill Proficiencies|Tool Proficiencies|Languages|Equipment)[:.]\s+/gi;
const canonical = text => text
  .replace(/&(?:amp|lt|gt|quot|#39);/g, entity => ({
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'"
  })[entity])
  .replace(/(?:^|\s)(?:Oath|Specialty|Path|College|Domain|Circle|Archetype|Tradition|Conclave|Origin|Patron|School)\s+Source(?=\s|$)/g, ' ')
  .replace(/d100\s+Effect\s+d100\s+Effect/g, 'd100 Effect')
  .replace(/\s*[·—]\s*/g, ' ')
  .replace(/\s+([,.;:!?)])/g, '$1')
  .replace(/\s+/g, ' ').trim();
function comparable(text) {
  if (!text.includes('Wild Magic Surge d100 Effect')) return text;
  const [intro, ...rows] = text.split(/ (?=\d{2}-\d{2} )/);
  return [intro, ...rows.sort()].join(' ');
}

let statBlocks = 0;
for (const [key, input] of entries) {
  const html = format(input);
  const rendered = html.replace(/<[^>]+>/g, ' ');
  if (comparable(canonical(rendered)) !== comparable(canonical(input))) problems.push(key + ' — rules text changed');
  if (/<(?:script|iframe|img|object)\b/i.test(html)) problems.push(key + ' — unsafe HTML');
  const stats = (html.match(/class="reference-stat"/g) || []).length;
  statBlocks += stats;
  if (isCreature(input) && !stats) problems.push(key + ' — creature statistics were left in prose');
  if (stats && (html.match(/<th scope="col">(?:STR|DEX|CON|INT|WIS|CHA)<\/th>/g) || []).length !== 6 * stats) {
    problems.push(key + ' — creature ability table is incomplete');
  }
  for (const [, prose] of html.matchAll(/<p(?: [^>]*)?>([\s\S]*?)<\/p>/g)) {
    const words = prose.replace(/<[^>]*>/g, '');
    if ((words.match(flattenedFields) || []).length >= 3) problems.push(key + ' — merged reference fields require source boundaries');
    if (/\bd(?:4|6|8|10|12|20|100)\s+(?:Personality Trait|Ideal|Bond|Flaw)\s+\d\b/i.test(words)) {
      problems.push(key + ' — roll table still in prose');
    }
  }
}

if (!args.length) {
  const coverage = vm.runInContext(`(() => {
    const host = {querySelector: selector => selector === '.rules-explorer' ? {addEventListener() {}} : null};
    const ids = {
      classes: CLASSES.filter(row => !row.custom).map(row => row.id),
      races: [...new Set(RACES.filter(row => row.catalog && !RACE_SOURCE_DENYLIST.has(row.sourceCode)).map(row =>
        (row.family || row.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')))],
      backgrounds: BACKGROUNDS.filter(row => !(CUSTOM.bgs || []).some(custom => custom.id === row.id)).map(row => row.id)
    };
    let subclasses = 0, variants = 0, lineagePages = 0, lineageTables = 0;
    const problems = [];
    for (const [kind, rows] of Object.entries(ids)) for (const id of rows) {
      window.ForgeRulesExplorer.select(kind, id);
      window.ForgeRulesExplorer.render(host, kind);
      const html = host.innerHTML;
      if (kind === 'classes') {
        const expected = subsFor(id).filter(row => !row.custom && !(CUSTOM.subs || []).some(sub => sub.id === row.id));
        const count = (html.match(/class="rules-subclass"/g) || []).length;
        if (count !== expected.length) problems.push(id + ' — missing subclass entries');
        if (!html.includes('class="rules-progression"') || !html.includes('<th scope="col">Level</th>')) problems.push(id + ' — missing progression table');
        subclasses += count;
      } else if (kind === 'races') {
        const expected = RACES.filter(row => row.catalog && !RACE_SOURCE_DENYLIST.has(row.sourceCode) &&
          (row.family || row.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') === id);
        const count = (html.match(/class="rules-race-variant"/g) || []).length;
        if (count !== expected.length) problems.push(id + ' — missing race variants');
        variants += count;
      } else if (!html.includes('Starting Equipment') || !html.includes('rules-background-feature')) {
        problems.push(id + ' — missing background feature or equipment');
      }
      if (kind !== 'classes' && !html.includes('class="reference-fields"')) problems.push(id + ' — missing summary');
    }
    for (const [id, references] of Object.entries(RACE_REFERENCE_PAGES)) {
      window.ForgeRulesExplorer.select('races', id);
      window.ForgeRulesExplorer.render(host, 'races');
      const html = host.innerHTML;
      for (const page of references) {
        if (!html.includes(page.html) || !html.includes('href="' + page.url + '"')) {
          problems.push(page.id + ' — missing lineage content or citation');
        }
        for (const anchor of [page, ...page.headings]) {
          if (!html.includes('id="' + anchor.id + '"') || !html.includes('href="#' + anchor.id + '"')) {
            problems.push(anchor.id + ' — broken table-of-contents link');
          }
        }
        const tables = page.html.split('<table>').length - 1;
        if (tables !== page.html.split('class="provided-rules-table"').length - 1) {
          problems.push(page.id + ' — missing responsive table wrapper');
        }
        lineagePages++;
        lineageTables += tables;
      }
    }
    return {classes: ids.classes.length, subclasses, races: new Set([...ids.races, ...Object.keys(RACE_REFERENCE_PAGES)]).size,
      variants, lineagePages, lineageTables, backgrounds: ids.backgrounds.length, problems};
  })()`, context);
  assert(coverage.lineagePages >= 87 && coverage.lineageTables >= 48, 'Some imported lineage pages or tables disappeared');
  assert(statBlocks >= 8, 'Some existing creature blocks disappeared');
  assert.match(format('d6\nIdeal\n1 The first choice.\n2 The second choice.'), /<table>/);
  assert.match(format('Example Medium construct Armor Class: 15 Hit Points: 20 Speed: 30 ft. STR DEX CON INT WIS CHA 14 (+2) 12 (+1) 14 (+2) 4 (-3) 10 (+0) 6 (-2) Languages: Common'), /reference-stat-scores/);
  assert.match(format('You can choose one of the following options.\nFirst Choice.\nYou may move.\nSecond Choice.\nYou may stay.'), /<ul class="reference-options"><li>/);
  const {problems: coverageProblems, ...counts} = coverage;
  problems.push(...coverageProblems);
  console.log(counts);
}
if (problems.length) {
  for (const problem of new Set(problems)) console.error(problem);
  process.exitCode = 1;
}
console.log('Audited ' + entries.length + ' text entries and ' + statBlocks + ' creature blocks.');
