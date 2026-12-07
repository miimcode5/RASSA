#!/usr/bin/env python3
"""Check the static page and its animation assets before deployment."""

from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import struct
import sys
from urllib.parse import unquote, urlsplit

SITE = Path(__file__).resolve().parents[1] / "site"
ASSET_RE = re.compile(
    r"\./assets/(?:[A-Za-z0-9_.()+%\-]+/)*[A-Za-z0-9_.()+%\-]+\."
    r"(?:webp|png|jpe?g|svg|woff2?|ttf|otf|glb|hdr|mp3|mp4)\b",
    re.IGNORECASE,
)
CHUNK_RE = re.compile(r"\./_next/static/immutable/chunks/[A-Za-z0-9._-]+\.js")
ROOT_CHUNK_RE = re.compile(r"(?<!\.)/_next/static/immutable/chunks/[A-Za-z0-9._-]+\.js")


class ResourceParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.resources = []
        self.ids = Counter()
        self.local_anchors = []
        self.links = []
        self.images = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.ids[attrs["id"]] += 1
        if tag == "img":
            self.images.append((attrs.get("alt", ""), attrs.get("src", "")))
        for attribute in ("src", "href"):
            value = attrs.get(attribute, "")
            if attribute == "href" and value:
                self.links.append(value)
            if value.startswith("./"):
                self.resources.append(value)
            if attribute == "href":
                parts = urlsplit(value)
                if not parts.netloc and parts.path in ("", ".", "./") and parts.fragment:
                    self.local_anchors.append(unquote(parts.fragment))


def check_file(base, value, missing):
    path = unquote(urlsplit(value).path)
    # A relative homepage link (./ or ./#section) is a directory, not an asset.
    if path not in ("", ".", "./") and not (base / path).is_file():
        missing.append(str(base.relative_to(SITE) / path))


def check_robot(errors):
    model = SITE / "assets/reference/models/robot.glb"
    environment = SITE / "assets/reference/models/robot-env.hdr"
    try:
        data = model.read_bytes()
        if len(data) < 20 or data[:4] != b"glTF":
            raise ValueError("not a GLB file")
        version, length, json_length, chunk_type = struct.unpack_from("<III4s", data, 4)
        if version != 2 or length != len(data) or chunk_type != b"JSON":
            raise ValueError("invalid GLB header")
        scene = json.loads(data[20 : 20 + json_length])
        materials = {material.get("name") for material in scene.get("materials", [])}
        if not {"Body", "Face", "R-eye", "L-eye"}.issubset(materials):
            raise ValueError("robot materials are missing")
    except (OSError, ValueError, struct.error) as error:
        errors.append(f"robot model: {error}")
    try:
        with environment.open("rb") as source:
            if not source.read(10).startswith((b"#?RADIANCE", b"#?RGBE")):
                raise ValueError("not a Radiance HDR file")
    except (OSError, ValueError) as error:
        errors.append(f"robot lighting: {error}")


def main():
    html = (SITE / "index.html").read_text(encoding="utf-8")
    parser = ResourceParser()
    parser.feed(html)
    missing = []
    for value in parser.resources:
        check_file(SITE, value, missing)

    for stylesheet in SITE.rglob("*.css"):
        content = stylesheet.read_text(encoding="utf-8")
        for value in re.findall(r"url\(\s*['\"]?([^)'\"]+)", content):
            if not value.startswith(("data:", "http:", "https:", "/")):
                check_file(stylesheet.parent, value, missing)

    # Dynamic tabs, carousels and the robot use paths inside bundled scripts,
    # so HTML attributes alone are not enough to detect missing animation media.
    dynamic_assets = set(ASSET_RE.findall(html))
    for script in SITE.rglob("*.js"):
        dynamic_assets.update(ASSET_RE.findall(script.read_text(encoding="utf-8")))
    for value in dynamic_assets:
        check_file(SITE, value, missing)

    # React's serialized payload also names chunks. Root-relative chunk URLs
    # would work at a domain root but fail under the /RASSA/ Pages project.
    chunks = set(CHUNK_RE.findall(html))
    for value in chunks:
        check_file(SITE, value, missing)
    errors = []
    if ROOT_CHUNK_RE.search(html):
        errors.append("root-relative Next.js chunk URLs must be project-relative")
    if "RASSA | تیم نرم‌افزاری رسا" not in html or 'name="description" content="تیم نرم‌افزاری رسا' not in html:
        errors.append("RASSA page title or description is missing")
    logo = SITE / "assets/rassa-logo.png"
    if not logo.is_file() or not any(alt == "RASSA logo" and src == "./assets/rassa-logo.png" for alt, src in parser.images):
        errors.append("the original RASSA logo image is missing from the page header")
    if 'rel="shortcut icon" href="./assets/rassa-logo.png"' not in html or 'rel="icon" href="./assets/rassa-logo.png"' not in html:
        errors.append("the original RASSA logo image is not used as the favicon")
    if 'rel="apple-touch-icon" href="./assets/rassa-touch-icon.png"' not in html:
        errors.append("RASSA touch icon is missing")
    outdated = [link for link in parser.links if any(term in link.lower() for term in ("rabeck", "google.com/maps", "rabeckstudio"))]
    if outdated:
        errors.append("the page still links to the former studio or its contact details")
    for source in [SITE / "index.html", SITE / "site.js", *SITE.rglob("*.js")]:
        text = source.read_text(encoding="utf-8")
        if "Rabeck" in text or "rabeckstudio" in text.lower() or "ربک" in text:
            errors.append(f"former-studio branding remains in {source.relative_to(SITE)}")
            break

    # Section targets must exist in both the saved HTML and the React render,
    # which replaces that HTML when the bundled client starts.
    for section in ("services", "portfolio", "tools", "about"):
        if parser.ids[section] != 1:
            errors.append(f"expected exactly one saved #{section} section")
    for anchor in set(parser.local_anchors):
        if anchor != "contact-pending" and not parser.ids[anchor]:
            errors.append(f"local link points to missing #{anchor} section")
    for section in ("services", "portfolio", "about"):
        if f'\\\"id\\\":\\\"{section}\\\"' not in html:
            errors.append(f"React page data is missing the #{section} section")
    tools_chunk = SITE / "_next/static/immutable/chunks/0xtdzigyu1nc8.js"
    if 'id:"tools"' not in tools_chunk.read_text(encoding="utf-8"):
        errors.append("React page bundle is missing the #tools section")

    check_robot(errors)
    if missing or errors:
        if missing:
            print("Missing local resources:", *sorted(set(missing)), sep="\n", file=sys.stderr)
        if errors:
            print("Invalid site configuration or assets:", *errors, sep="\n", file=sys.stderr)
        return 1
    print(
        f"Checked {len(parser.resources)} local HTML references, all CSS resources, "
        f"{len(chunks)} project-relative chunks, {len(dynamic_assets)} dynamic asset "
        "paths and the 3D robot."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
