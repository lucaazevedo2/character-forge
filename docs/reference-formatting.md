# Reference formatting and import notes

The audit covers all 13 classes, 119 subclasses, 65 race families and their 225 displayed entries, and 14 backgrounds. Source text is retained. The formatter restores recognizable tables, creature cards, option groups, reference labels, and callouts. The legacy builder summaries and full-rules help buttons continue to use their existing data.

## Source limitations

- The current background catalog stores feature summaries, proficiencies, and gear. It does not include the full Suggested Characteristics, Criminal/Spy, Guild Artisan/Guild Merchant, or specialty text. Those sections require a source dump. The formatter supports labeled die tables when the rows are present.
- The race catalog stores normalized traits and selected mechanical values. Many editions do not have height and weight rolls, sample names, or full flavor text in the supplied data. The reference shows the stored ancestry choices and traits.
- Creature sections are restored only when the source has actual creature statistics. Spirit Totem and Undead Thralls are feature prose. The Eldritch Cannon has an activation table and object rules. Ranger’s Companion refers to existing beast statistics. No creature values are inferred.
- Plain-text exports cannot always distinguish an inline link from emphasis, separate text from a heading that has no delimiter, or recover words fused during extraction. Unknown patterns fall back to escaped readable prose. Keep ambiguous fragments as supplied until the source structure is available.

## Checks for future dumps

Run `node tests/reference-dump.cjs dump.json` or `node tests/reference-dump.cjs dump.txt` before integrating a dump. JSON can contain a map of named sections, arrays of records with a `text` field, or a map of pages with `sections`. Use one source table cell or block per line in text fields. Preserve source HTML semantics at extraction when available.

Run `node tests/reference-dump.cjs` for the checked-in catalog and `node tests/provided-feature-rules.cjs` for existing feature and help behavior after integration. The audit reports changed wording, malformed creature cards, merged reference fields, and flattened characteristics tables with the affected source key.

## Structured lineage export

The Races compendium uses the supplied lineage export for full reference text and keeps the builder catalog summaries. The export includes 87 pages and 48 tables. Genasi and Gith source pages are grouped on their existing family routes. Catalog entries absent from the export retain the existing reference layout. The import preserves the text and source order supplied by the scrape, including its sourcebook coverage and any omissions.

Run `node tests/reference-dump.cjs dnd_races.json` to validate a candidate export. Run `python3 scripts/import-race-references.py dnd_races.json` to regenerate the bundled reference content. Add `--check` to compare it with the checked-in bundle.
