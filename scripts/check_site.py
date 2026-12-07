#!/usr/bin/env python3
"""Check that the saved page's relative resources exist before deployment."""

from html.parser import HTMLParser
from pathlib import Path
import re
import sys
from urllib.parse import unquote, urlsplit

SITE = Path(__file__).resolve().parents[1] / "site"


class ResourceParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.resources = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        for attribute in ("src", "href"):
            value = attrs.get(attribute, "")
            if value.startswith("./"):
                self.resources.append((tag, attribute, value))


def check_file(base, value, missing):
    path = unquote(urlsplit(value).path)
    if path and not (base / path).is_file():
        missing.append(f"{base.relative_to(SITE) / path}")


def main():
    parser = ResourceParser()
    parser.feed((SITE / "index.html").read_text(encoding="utf-8"))
    missing = []
    for tag, attribute, value in parser.resources:
        check_file(SITE, value, missing)

    for stylesheet in SITE.rglob("*.css"):
        content = stylesheet.read_text(encoding="utf-8")
        for value in re.findall(r"url\(\s*['\"]?([^)'\"]+)", content):
            if not value.startswith(("data:", "http:", "https:", "/")):
                check_file(stylesheet.parent, value, missing)

    if missing:
        print("Missing local resources:", *sorted(set(missing)), sep="\n", file=sys.stderr)
        return 1
    print(f"Checked {len(parser.resources)} local HTML references and all CSS resources.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
