"""Import the supplied BeautifulSoup lineage export into the read-only compendium."""

import argparse
import json
import re
from pathlib import Path
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup, NavigableString, Tag


OUTPUT = Path(__file__).resolve().parents[1] / "race-reference-data.js"
HEADINGS = [f"h{level}" for level in range(1, 7)]
ALLOWED = set(HEADINGS) | {
    "a", "b", "blockquote", "br", "caption", "em", "hr", "i", "li", "ol",
    "p", "span", "strong", "table", "tbody", "td", "th", "thead", "tr", "ul",
}


def family_id(lineage_id):
    if lineage_id.startswith("genasi-"):
        return "genasi"
    if lineage_id in {"githyanki", "githzerai"}:
        return "gith"
    if lineage_id == "custom":
        return "custom-lineage"
    return re.sub(r"-ua(?:-revised)?$", "", lineage_id)


def safe_url(url):
    try:
        target = urlsplit(url)
        return target.scheme in {"http", "https"} and target.hostname and not target.username
    except ValueError:
        return False


def format_page(record):
    lineage_id = record["id"].removeprefix("lineage:")
    if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", lineage_id):
        raise ValueError(f"Invalid lineage ID: {record['id']}")
    url = record["source_url"]
    if not safe_url(url) or urlsplit(url).hostname != "dnd5e.wikidot.com":
        raise ValueError(f"Invalid source URL: {url}")

    soup = BeautifulSoup(record["content_html"], "html.parser")
    original = tuple(soup.stripped_strings)
    anchor = "lineage-" + lineage_id
    headings = []
    for tag in soup.find_all(True):
        if tag.name not in ALLOWED:
            raise ValueError(f"{lineage_id}: unsupported source element {tag.name}")
        attrs, tag.attrs = tag.attrs, {}
        if tag.name == "a":
            href = urljoin(url, attrs.get("href") or "")
            if safe_url(href):
                tag["href"] = href
        if tag.name in {"td", "th"}:
            for attr in ("colspan", "rowspan"):
                if re.fullmatch(r"[1-9][0-9]?", attrs.get(attr, "")):
                    tag[attr] = attrs[attr]
        if tag.name in HEADINGS:
            # The route title and imported page title occupy the first two levels.
            level = min(int(tag.name[1]) + 2, 6)
            tag.name = f"h{level}"
            tag["id"] = f"{anchor}-section-{len(headings) + 1}"
            headings.append({"id": tag["id"], "title": tag.get_text(" ", strip=True), "level": level})

    # Wikidot emits a separate list for most traits. Keep neighboring entries
    # in a single list, including any nested choices within those entries.
    for current in soup.find_all("ul"):
        while current.parent:
            sibling = current.next_sibling
            while isinstance(sibling, NavigableString) and not sibling.strip():
                sibling = sibling.next_sibling
            if not isinstance(sibling, Tag) or sibling.name != "ul":
                break
            for child in list(sibling.children):
                current.append(child.extract())
            sibling.decompose()

    for number, table in enumerate(soup.find_all("table"), 1):
        wrapper = soup.new_tag("div", attrs={
            "class": "provided-rules-table",
            "role": "region",
            "tabindex": "0",
            "aria-label": f"{record['name']} table {number}",
        })
        table.wrap(wrapper)
        rows = table.find_all("tr", recursive=False)
        if rows:
            head = soup.new_tag("thead")
            body = soup.new_tag("tbody")
            for row in rows:
                cells = row.find_all(["th", "td"], recursive=False)
                if not body.contents and cells and all(cell.name == "th" for cell in cells):
                    head.append(row)
                    for cell in cells:
                        if not cell.has_attr("colspan"):
                            cell["scope"] = "col"
                else:
                    body.append(row)
            for section in (head, body):
                if section.contents:
                    table.append(section)

    if not original or tuple(soup.stripped_strings) != original:
        raise ValueError(f"{lineage_id}: source wording or order changed")
    name = "Custom Lineage" if lineage_id == "custom" else record["name"]
    if re.search(r"-ua(?:-revised)?$", lineage_id):
        name += " (Unearthed Arcana)"
    return {"id": anchor, "name": name, "url": url, "headings": headings, "html": str(soup)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dump", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--validate", action="store_true", help="Audit a candidate dump without writing files")
    mode.add_argument("--check", action="store_true", help="Verify the checked-in data matches the dump")
    args = parser.parse_args()
    data = json.loads(args.dump.read_text(encoding="utf-8"))
    if data["errors"] or data["lineage_count"] != len(data["lineages"]):
        raise ValueError("Incomplete lineage export")
    families = {}
    seen = set()
    for record in data["lineages"]:
        page = format_page(record)
        if page["id"] in seen:
            raise ValueError(f"Duplicate page ID: {page['id']}")
        seen.add(page["id"])
        families.setdefault(family_id(page["id"].removeprefix("lineage-")), []).append(page)
    output = "/* Generated by scripts/import-race-references.py. */\n"
    output += "const RACE_REFERENCE_PAGES = " + json.dumps(families, ensure_ascii=False, indent=2) + ";\n"
    if args.check:
        if not OUTPUT.is_file() or OUTPUT.read_text(encoding="utf-8") != output:
            raise SystemExit("The checked-in race references differ from the supplied dump.")
    elif not args.validate:
        OUTPUT.write_text(output, encoding="utf-8")
    print(f"Verified {len(seen)} lineage pages across {len(families)} compendium entries.")


if __name__ == "__main__":
    main()
