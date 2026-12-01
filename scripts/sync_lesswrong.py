#!/usr/bin/env python3
"""Sync LessWrong quick takes into native Quarto short-form pages.

Each quick take becomes a normal ``shorts/<date>-lesswrong-<slug>.qmd`` file,
so it appears in the Short Forms listing exactly like the hand-written shorts.
The generated page ends with a link to the original LessWrong post.

LessWrong exposes a per-user shortform RSS feed at:

    https://www.lesswrong.com/feed.xml?type=comments&view=shortform&userId=<id>

Usage:
    uv run python scripts/sync_lesswrong.py
    uv run python scripts/sync_lesswrong.py --user-id <id> --limit 20

The script is intentionally stdlib-only. It runs as a Quarto pre-render step,
so ``quarto render`` refreshes the generated pages automatically. If the feed
cannot be fetched, the existing pages are left untouched so the site can still
build.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser
from pathlib import Path

# The LessWrong account whose quick takes should appear on the site.
DEFAULT_USER_ID = "hpGZF7PkEmQ2zqgxh"  # https://www.lesswrong.com/users/1jamesthompson1
DEFAULT_SHORTS_DIR = Path("shorts")
FEED_TEMPLATE = "https://www.lesswrong.com/feed.xml?type=comments&view=shortform&userId={user_id}"

BLOCK_TAGS = {
    "address",
    "article",
    "aside",
    "blockquote",
    "div",
    "dl",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hr",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "table",
    "tr",
    "ul",
}


class HTMLTextExtractor(HTMLParser):
    """Convert LessWrong's HTML into readable plain text."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"script", "style"}:
            self._skip_depth += 1
            return
        if self._skip_depth:
            return
        if tag == "br":
            self.parts.append("\n")
        elif tag == "img":
            alt = dict(attrs).get("alt")
            if alt:
                self.parts.append(f" {alt} ")
        elif tag in BLOCK_TAGS:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style"}:
            self._skip_depth = max(0, self._skip_depth - 1)
            return
        if self._skip_depth:
            return
        if tag in BLOCK_TAGS:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self._skip_depth:
            self.parts.append(data)


def html_to_text(value: str) -> str:
    parser = HTMLTextExtractor()
    parser.feed(value or "")
    parser.close()
    text = "".join(parser.parts)

    # Normalise whitespace while preserving paragraph breaks.
    text = text.replace("\xa0", " ")
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)

    # LessWrong appends a "Discuss" link to each quick take in the feed.
    text = re.sub(r"\s*Discuss\s*$", "", text, flags=re.IGNORECASE)
    return text.strip()


def split_title_and_body(text: str, max_title: int = 120) -> tuple[str, str]:
    """Use the first paragraph as the page title, and the rest as the body.

    This makes a quick take read like a normal short form: the first paragraph
    becomes the title block, and the remaining paragraphs become the page body.
    """
    if not text:
        return "", ""

    first, _, rest = text.partition("\n\n")
    first = " ".join(first.split())
    rest = rest.strip()

    if not first:
        return "", rest or text

    if len(first) <= max_title:
        # If the whole take is one paragraph, keep it in the body as well so the
        # page never looks empty.
        return first, rest or text

    cut = first[:max_title]
    if " " in cut:
        cut = cut.rsplit(" ", 1)[0]
    cut = cut.rstrip(" ,;:.-") or first[:max_title]
    return f"{cut}…", text


# Characters that can turn plain text into Markdown/HTML. Escaping them means
# LessWrong content is always rendered literally by Quarto.
INLINE_MARKDOWN_SPECIALS = "`*_{}[]<>#|~^$@&"


def escape_markdown(text: str) -> str:
    if not text:
        return ""

    text = text.replace("\\", "\\\\")
    for char in INLINE_MARKDOWN_SPECIALS:
        text = text.replace(char, "\\" + char)

    lines: list[str] = []
    for line in text.split("\n"):
        stripped = line.lstrip()
        if stripped.startswith(("- ", "+ ")):
            line = line.replace(stripped[0], "\\" + stripped[0], 1)
        elif re.match(r"\d+\.\s", stripped):
            line = re.sub(r"^(\s*\d+)\.", r"\1\\.", line, count=1)
        elif stripped.startswith(": "):
            line = line.replace(": ", "\\: ", 1)
        lines.append(line)

    return "\n".join(lines)


def yaml_quote(value: str) -> str:
    # JSON strings are valid YAML double-quoted scalars, which avoids having to
    # implement YAML escaping ourselves.
    return json.dumps(value, ensure_ascii=False)


def slugify(text: str, max_length: int = 60) -> str:
    text = text.lower()
    text = re.sub(r"[\s_]+", "-", text)
    text = re.sub(r"[^a-z0-9\-]", "", text)
    text = re.sub(r"-+", "-", text).strip("-")
    if len(text) > max_length:
        text = text[:max_length].rsplit("-", 1)[0].rstrip("-")
    return text or "quick-take"


def fetch_feed(url: str, timeout: float) -> bytes:
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "james.sjhl.nz-lesswrong-sync/1.0 (+https://james.sjhl.nz)",
            "Accept": "application/rss+xml, application/xml, text/xml",
        },
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def parse_feed(xml_data: bytes, limit: int) -> list[dict[str, str]]:
    root = ET.fromstring(xml_data)
    channel = root.find("channel")
    if channel is None:
        raise ValueError("RSS feed did not contain a <channel> element")

    parsed: list[dict[str, object]] = []
    seen: set[str] = set()

    for item_el in channel.findall("item"):
        link = (item_el.findtext("link") or "").strip()
        guid = (item_el.findtext("guid") or "").strip()
        if not link:
            continue

        key = guid or link
        if key in seen:
            continue
        seen.add(key)

        description = item_el.findtext("description") or ""
        text = html_to_text(description)
        title, body = split_title_and_body(text)

        try:
            posted = parsedate_to_datetime(item_el.findtext("pubDate") or "")
            if posted.tzinfo is None:
                posted = posted.replace(tzinfo=timezone.utc)
            posted = posted.astimezone(timezone.utc)
        except (TypeError, ValueError):
            posted = datetime.now(timezone.utc)

        date = posted.date().isoformat()
        if not title:
            title = f"Quick take — {posted.strftime('%d %b %Y')}"
        if not body:
            body = text or title

        parsed.append(
            {
                "id": key,
                "title": title,
                "body": body,
                "date": date,
                "url": link,
                "_posted": posted,
            }
        )

    # The feed is ordered by last subthread activity; sort by publication date
    # so the newest takes are processed first.
    parsed.sort(key=lambda item: item["_posted"], reverse=True)  # type: ignore[arg-type]
    parsed = parsed[:limit]

    return [
        {
            "id": str(item["id"]),
            "title": str(item["title"]),
            "body": str(item["body"]),
            "date": str(item["date"]),
            "url": str(item["url"]),
        }
        for item in parsed
    ]


FRONT_MATTER_ID_RE = re.compile(r'^lesswrong_id:\s*"?([^"\n]+)"?\s*$', re.MULTILINE)


def read_generated_id(path: Path) -> str | None:
    """Return the LessWrong comment ID from a generated short form, if any."""
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return None

    if not text.startswith("---"):
        return None
    end = text.find("\n---", 3)
    if end == -1:
        return None

    match = FRONT_MATTER_ID_RE.search(text[3:end])
    return match.group(1).strip() if match else None


def find_generated(shorts_dir: Path) -> dict[str, Path]:
    generated: dict[str, Path] = {}
    if not shorts_dir.exists():
        return generated

    for path in sorted(shorts_dir.glob("*.qmd")):
        identifier = read_generated_id(path)
        if identifier and identifier not in generated:
            generated[identifier] = path
    return generated


def render_shortform(item: dict[str, str]) -> str:
    title = escape_markdown(item["title"])
    body = escape_markdown(item["body"])
    return (
        "---\n"
        f"title: {yaml_quote(title)}\n"
        f'date: "{item["date"]}"\n'
        f"lesswrong_id: {yaml_quote(item['id'])}\n"
        f"lesswrong_url: {yaml_quote(item['url'])}\n"
        "---\n\n"
        f"{body}\n\n"
        "---\n\n"
        f"[Read the original quick take on LessWrong →]({item['url']})\n"
    )


def write_if_changed(path: Path, content: str) -> bool:
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists() and path.read_text(encoding="utf-8") == content:
        return False
    path.write_text(content, encoding="utf-8")
    return True


def choose_path(item: dict[str, str], generated: dict[str, Path], shorts_dir: Path) -> Path:
    # Keep the existing filename when the same quick take has been seen before,
    # even if its title or date was edited on LessWrong.
    existing = generated.get(item["id"])
    if existing is not None:
        return existing

    date_prefix = item["date"].replace("-", "")[2:] or "000000"
    short_id = slugify(item["id"], max_length=8)
    candidate = shorts_dir / f"{date_prefix}-lesswrong-{slugify(item['title'])}.qmd"

    # Avoid overwriting a hand-written short or another generated page.
    if candidate.exists():
        candidate = shorts_dir / f"{date_prefix}-lesswrong-{slugify(item['title'])}-{short_id}.qmd"

    base = candidate
    counter = 1
    while candidate.exists():
        candidate = base.with_name(f"{base.stem}-{counter}{base.suffix}")
        counter += 1
    return candidate


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Sync LessWrong quick takes into generated Quarto short forms")
    parser.add_argument("--user-id", default=DEFAULT_USER_ID, help="LessWrong user ID (not the username slug)")
    parser.add_argument("--shorts-dir", type=Path, default=DEFAULT_SHORTS_DIR, help="Directory for generated short forms")
    parser.add_argument("--limit", type=int, default=50, help="Maximum number of quick takes to include")
    parser.add_argument("--timeout", type=float, default=20.0, help="HTTP timeout in seconds")
    parser.add_argument("--strict", action="store_true", help="Exit non-zero if the feed cannot be fetched")
    args = parser.parse_args(argv)

    url = FEED_TEMPLATE.format(user_id=args.user_id)
    limit = max(1, args.limit)
    shorts_dir = args.shorts_dir
    shorts_dir.mkdir(parents=True, exist_ok=True)

    existing = find_generated(shorts_dir)

    try:
        xml_data = fetch_feed(url, args.timeout)
        items = parse_feed(xml_data, limit)
    except Exception as exc:  # noqa: BLE001 - a build should survive network trouble
        print(f"warning: could not sync LessWrong quick takes: {exc}", file=sys.stderr)
        if args.strict:
            return 1
        return 0

    created = updated = unchanged = 0
    for item in items:
        path = choose_path(item, existing, shorts_dir)
        content = render_shortform(item)
        existed = path.exists()
        changed = write_if_changed(path, content)
        if not existed:
            created += 1
        elif changed:
            updated += 1
        else:
            unchanged += 1

    print(
        f"Synced {len(items)} LessWrong quick take(s) into {shorts_dir} "
        f"({created} new, {updated} updated, {unchanged} unchanged)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
