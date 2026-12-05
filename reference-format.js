/* Structure the source's text. All visible cell and prose content is escaped at render time. */
const ForgeReferenceFormat = (() => {
  const abilities = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
  const score = /^\d+\s*\([+−–-]\d+\)$/;
  const label = /^(?:Armor Class|Hit Points|Speed|Saving Throws|Skills|Damage (?:Vulnerabilities|Resistances|Immunities)|Condition Immunities|Senses|Languages|Challenge(?: Rating)?|Proficiency Bonus(?: \(PB\))?)(?=:|$):?/i;
  const size = /^(?:Tiny|Small|Medium|Large|Huge|Gargantuan)(?: or smaller)?\s+(?:aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead)\b/i;
  const category = /^(?:Traits|Actions|Bonus Actions|Reactions|Legendary Actions|Mythic Actions|Lair Actions)$/;
  const attack = /\b(?:Melee or Ranged (?:Weapon|Spell) Attack|(?:Melee|Ranged) (?:Weapon|Spell) Attack|Hit|Miss|Hit or Miss|At Higher Levels|Saving Throw|Failure|Success)[:.]/g;
  const casing = value => value.replace(/’/g, "'").toLowerCase();
  const spellNames = new Set(SPELLS.map(spell => casing(spell.name)));
  const restorePunctuation = text => text.replace(/[ \t]+([,.;:!?])/g, '$1');
  const join = lines => restorePunctuation(lines.join(' '));
  const emphasis = (text, tag) => '<' + tag + '>' + esc(text) + '</' + tag + '>';
  const optionTitle = /^(?:[A-Z][\p{L}’' -]*|[A-Z][\p{L}’' -]* \([^)]{1,20}\))[.:]$/u;
  const isTitle = value => Boolean(value && value.length <= 56 && optionTitle.test(value) &&
    !/^(?:You|Your|The|It|If|When|This|Each|Instead|Choose|On|Some|Spells that)\b/.test(value) &&
    !/^(?:Hit|Miss|Saving Throw|Failure|Success|(?:Melee|Ranged).*Attack)[:.]$/.test(value));
  const plainHeading = /^(?:[A-Z][\p{L}’'-]*)(?: (?:[A-Z][\p{L}’'-]*|and|of|the|a|an|for|to|in|with)){1,7}$/u;

  function inline(text) {
    return text.split(new RegExp('(' + attack.source + ')', 'g')).map((part, index) =>
      index % 2 ? emphasis(part, /Attack[:.]$/.test(part) ? 'em' : 'strong') : esc(part)).join('');
  }

  function paragraph(lines) {
    const copy = lines.map((line, index) => {
      const space = index && !(typeof line === 'string' && /^[,.;:!?)]/.test(line)) ? ' ' : '';
      return space + (typeof line === 'string' ? inline(line) : emphasis(line.spell, 'em'));
    }).join('');
    return '<p>' + copy + '</p>';
  }

  function splitFlatCreature(line) {
    if (!/Armor Class:.*Hit Points:.*Speed:.*STR\s+DEX\s+CON\s+INT\s+WIS\s+CHA/.test(line)) return [line];
    const header = /^([^.!?:]{1,65}?) ((?:Tiny|Small|Medium|Large|Huge|Gargantuan) .+?) (Armor Class:.*)$/.exec(line);
    if (!header || !size.test(header[2])) return [line];
    const stats = header[3].split(/\s+(?=Hit Points:|Speed:|STR DEX CON INT WIS CHA|Saving Throws:|Skills:|Damage (?:Vulnerabilities|Resistances|Immunities):|Condition Immunities:|Senses:|Languages:|Challenge(?: Rating)?:|Proficiency Bonus(?: \(PB\))?:)/);
    const scores = stats.findIndex(part => part.startsWith(abilities.join(' ')));
    if (scores < 0) return [line];
    const abilityValues = stats[scores].slice(abilities.join(' ').length).trim()
      .match(/^((?:\d+\s*\([+−–-]\d+\)\s*){6})(.*)$/);
    if (!abilityValues) return [line];
    stats.splice(scores, 1, ...abilities, ...abilityValues[1].trim().match(/\d+\s*\([+−–-]\d+\)/g),
      ...[abilityValues[2]].filter(Boolean));
    return [header[1], header[2], ...stats];
  }

  function splitReferenceFields(line) {
    const fields = /\b(?:Skill Proficiencies|Tool Proficiencies|Languages|Equipment|Ability Score Increase|Age|Alignment|Size|Speed)[:.](?= )/g;
    const matches = [...line.matchAll(fields)];
    if (matches.length < 3 || matches[0].index !== 0) return [line];
    return matches.flatMap((match, index) => [
      match[0],
      line.slice(match.index + match[0].length, matches[index + 1]?.index ?? line.length).trim()
    ]).filter(Boolean);
  }

  function tokenize(text) {
    return String(text || '').split(/\r?\n/).flatMap(raw => {
      const line = raw.trim();
      if (/^STR\s+DEX\s+CON\s+INT\s+WIS\s+CHA$/.test(line)) return abilities;
      const scores = line.match(/\d+\s*\([+−–-]\d+\)/g);
      if (scores?.length === 6 && scores.join(' ') === line.replace(/\s+/g, ' ')) return scores;
      if (!line) return [];
      const creature = splitFlatCreature(line);
      return creature.length > 1 ? creature : splitReferenceFields(line);
    });
  }

  function creatureAt(lines, index) {
    return Boolean(lines[index] && lines[index].length <= 65 && size.test(lines[index + 1] || '') &&
      /^Armor Class(?=:|$)/i.test(lines[index + 2] || ''));
  }

  function abilityAt(lines, index) {
    return abilities.every((name, offset) => lines[index + offset] === name && score.test(lines[index + 6 + offset] || ''));
  }

  function creatureFields(lines) {
    const fields = [];
    for (const line of lines) {
      const match = line.match(label);
      if (match) fields.push([match[0], line.slice(match[0].length).trim()]);
      else if (fields.length) fields.at(-1).push(line);
    }
    return fields.map(([name, ...value]) =>
      '<div><dt>' + esc(name) + '</dt><dd>' + inline(join(value.filter(Boolean))) + '</dd></div>').join('');
  }

  function creatureBody(lines) {
    let html = '';
    let name = '';
    let copy = [];
    const flush = () => {
      if (name || copy.length) {
        html += '<p>' + (name ? '<strong><em>' + esc(name) + '</em></strong>' : '') +
          (name && copy.length ? ' ' : '') + inline(join(copy)) + '</p>';
      }
      name = '';
      copy = [];
    };
    for (const line of lines) {
      if (category.test(line)) {
        flush();
        html += '<div class="reference-stat-section" role="heading" aria-level="6">' + esc(line) + '</div>';
      } else if (isTitle(line)) {
        flush();
        name = line;
      } else {
        copy.push(line);
      }
    }
    flush();
    return html;
  }

  function creature(lines, start) {
    let end = start + 3;
    while (end < lines.length && !creatureAt(lines, end)) end++;
    const ability = lines.findIndex((_, index) => index >= start + 3 && index < end && abilityAt(lines, index));
    if (ability < 0 || !label.test(lines[start + 2] || '') ||
      !lines.slice(start + 2, ability).some(line => /^Hit Points(?=:|$)/i.test(line)) ||
      !lines.slice(start + 2, ability).some(line => /^Speed(?=:|$)/i.test(line))) return null;
    const fieldsStart = ability + 12;
    let body = fieldsStart;
    while (body < end && (label.test(lines[body]) || (!isTitle(lines[body]) && !category.test(lines[body])))) body++;
    const name = lines[start];
    const fields = (from, to) => from < to
      ? '<dl class="reference-stat-fields">' + creatureFields(lines.slice(from, to)) + '</dl>' : '';
    const values = lines.slice(ability + 6, fieldsStart);
    const html = '<section class="reference-stat" aria-label="' + esc(name) + '">' +
      '<div class="reference-stat-name" role="heading" aria-level="5">' + esc(name) + '</div>' +
      '<p class="reference-stat-type"><em>' + esc(lines[start + 1]) + '</em></p>' +
      fields(start + 2, ability) +
      '<div class="reference-stat-scores"><table aria-label="' + esc(name) + ' ability scores"><thead><tr>' +
      abilities.map(ability => '<th scope="col">' + ability + '</th>').join('') +
      '</tr></thead><tbody><tr>' + values.map(value => {
        const [, number, modifier] = value.match(/^(\d+)\s*(\([+−–-]\d+\))$/);
        return '<td><strong>' + esc(number) + '</strong> <span>' + esc(modifier) + '</span></td>';
      }).join('') + '</tr></tbody></table></div>' + fields(fieldsStart, body) +
      '<div class="reference-stat-body">' + creatureBody(lines.slice(body, end)) + '</div></section>';
    return {html, next: end};
  }

  const namedTableHeads = new Map([
    ['Magic Item|Attunement', /^(?:Yes|No)$/i],
    ['Cannon|Activation', /^.{55,}$/],
    ['Dragon Color|Damage Type', /^(?:Acid|Cold|Fire|Lightning|Poison|Force|Necrotic|Psychic|Radiant|Thunder)$/i]
  ]);
  const characteristic = /^(?:Personality Trait|Ideal|Bond|Flaw|Specialty|Speciality|Defining Event|Guild Business|Origin|Memento|Routine|Scheme|Relationship|Reason|Seclusion|Specialization|Favorite Scheme)$/i;

  function namedTable(lines, start, table) {
    const headers = lines.slice(start, start + 2);
    const rule = namedTableHeads.get(headers.join('|'));
    const rolled = /^d(?:4|6|8|10|12|20|100)$/i.test(headers[0]) && characteristic.test(headers[1]);
    if (!rule && !rolled) return null;
    const rows = [];
    let next = start + 2;
    if (rolled) {
      const combined = index => /^(\d{1,3}(?:[–-]\d{1,3})?)\s+(.+)$/.exec(lines[index] || '');
      while (/^\d{1,3}(?:[–-]\d{1,3})?$/.test(lines[next] || '') || combined(next)) {
        const match = combined(next);
        if (match) { rows.push(match.slice(1)); next++; }
        else if (lines[next + 1]) { rows.push(lines.slice(next, next + 2)); next += 2; }
        else break;
      }
    } else {
      while (lines[next] && lines[next].length <= 70 && rule.test(lines[next + 1] || '')) {
        rows.push(lines.slice(next, next + 2));
        next += 2;
      }
    }
    return rows.length > 1 ? {html: table(headers, rows), next} : null;
  }

  const referenceLabel = /^(?:Ability Score Increase|Age|Alignment|Size|Speed|Languages|Skill Proficiencies|Tool Proficiencies|Equipment|Prerequisites?|Source|Item|At Higher Levels)[.:]$/;
  const inlineMetadata = /^(Source|Prerequisites?|Item|Skill Proficiencies|Tool Proficiencies|Languages|Equipment): (.+)$/;
  const levelLabel = /^\d+(?:st|nd|rd|th)[- ]level .{2,50} feature$/i;
  const callout = /^(?:Note(?::|\b)|Variant(?::|\b)|Sidebar(?::|\b)|.*\(Optional\)$)/i;
  const marker = /^(?:[•*–-] |\d+[.)] )/;

  function prose(lines) {
    let html = '';
    let pending = [];
    let options = [];
    let kind = '';
    const flush = () => {
      if (pending.length) html += paragraph(pending);
      pending = [];
    };
    const flushOptions = () => {
      if (options.length) html += '<' + kind + ' class="reference-options">' + options.map(value =>
        '<li>' + value + '</li>').join('') + '</' + kind + '>';
      options = [];
      kind = '';
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const next = lines[i + 1];
      if (marker.test(line)) {
        flush();
        const ordered = /^\d/.test(line);
        const tag = ordered ? 'ol' : 'ul';
        if (kind !== tag) flushOptions();
        kind = tag;
        options.push(inline(line));
        continue;
      }
      if (!(kind === 'ul' && isTitle(line) && !referenceLabel.test(line))) flushOptions();
      const metadata = line.match(inlineMetadata);
      if (metadata) {
        flush();
        html += '<p class="reference-metadata"><strong>' + esc(metadata[1]) + ':</strong> ' + inline(metadata[2]) + '</p>';
      } else if (levelLabel.test(line)) {
        flush();
        html += '<p class="reference-level">' + esc(line) + '</p>';
      } else if (callout.test(line) && line.length < 110) {
        flush();
        const body = next && !isTitle(next) && !callout.test(next) && /^(?:[A-Z]|[“"])/.test(next) ? lines[++i] : '';
        html += '<aside class="reference-callout"><p><strong>' + esc(line) + '</strong></p>' +
          (body ? paragraph([body]) : '') + '</aside>';
      } else if ((isTitle(line) || referenceLabel.test(line)) && next && !isTitle(next)) {
        flush();
        const body = [lines[++i]];
        while (lines[i + 1] && (!/[.!?]$/.test(body.at(-1)) || /^[,.;:!?]/.test(lines[i + 1])) &&
          !isTitle(lines[i + 1]) && !callout.test(lines[i + 1]) && !marker.test(lines[i + 1]) &&
          !referenceLabel.test(lines[i + 1]) && !levelLabel.test(lines[i + 1]) && !inlineMetadata.test(lines[i + 1])) body.push(lines[++i]);
        const copy = '<strong>' + esc(line) + '</strong> ' + inline(join(body));
        const prior = lines[i - body.length - 1] || '';
        if (!referenceLabel.test(line) && (/\b(?:following|options|choices|choose|types)\b/i.test(prior) || kind === 'ul')) {
          kind = 'ul';
          options.push(copy);
        } else {
          html += '<p class="reference-named">' + copy + '</p>';
        }
      } else if (next && line.length <= 65 && plainHeading.test(line) && /^[A-Z]/.test(next) &&
        (next.length > 60 || /^(?:Personality Traits?|Ideals?|Bonds?|Flaws?|Suggested Characteristics|(?:Starting )?Equipment)$/i.test(line)) &&
        !spellNames.has(casing(line)) && (!pending.length || /[.!?]$/.test(pending.at(-1)))) {
        flush();
        html += '<div class="reference-subheading" role="heading" aria-level="5">' + esc(line) + '</div>';
      } else {
        if (pending.length && /[.!?:]$/.test(pending.at(-1)) && !/^[,.;:!?)]/.test(line)) flush();
        if (pending.length && spellNames.has(casing(line))) {
          pending.push({spell: line});
        } else {
          pending.push(line);
        }
      }
    }
    flushOptions();
    flush();
    return html;
  }

  function spellCells(cell) {
    const chunks = cell.split(/(,\s*)/);
    return chunks.map(chunk => spellNames.has(casing(chunk)) ? emphasis(chunk, 'em') : inline(chunk)).join('');
  }

  return {tokenize, creatureAt, creature, namedTable, prose, inline, spellCells};
})();
