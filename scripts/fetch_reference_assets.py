#!/usr/bin/env python3
"""Fetch media used by the supplied Rabeck Studio browser snapshot.

The recording and the snapshot reference public files missing or converted in
the Dropbox save. Run this optional helper only from an environment that can
reach the original website. Normal deployment uses the checked-in assets.
It downloads only the fixed, checked-in manifest; it never executes content.
"""

from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path, PurePosixPath
import struct
import sys
from urllib.parse import urlparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "site" / "assets" / "reference"
BASE = "https://www.rabeckstudio.com"
LIMITS = {".mp4": 20_000_000, ".mp3": 4_000_000}
DEFAULT_LIMIT = 8_000_000
TOTAL_LIMIT = 65_000_000
REQUIRED = {"/models/robot.glb", "/models/robot-env.hdr"}


def destination(path):
    pure = PurePosixPath(path)
    if not path.startswith("/") or ".." in pure.parts or "?" in path or "#" in path:
        raise ValueError(f"Invalid asset path: {path}")
    if path.startswith("/_next/static/immutable/media/"):
        return DEST / "media" / pure.name
    if pure.parts[1] in ("models", "audio", "videos"):
        return DEST.joinpath(*pure.parts[1:])
    raise ValueError(f"Unexpected asset path: {path}")


def valid(data, suffix):
    if suffix == ".webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    if suffix in (".jpg", ".jpeg"):
        return data.startswith(b"\xff\xd8\xff")
    if suffix == ".png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if suffix == ".svg":
        lower = data.lower()
        return b"<svg" in lower[:2048] and b"<script" not in lower and b"<foreignobject" not in lower
    if suffix == ".glb":
        return len(data) >= 12 and data[:4] == b"glTF" and struct.unpack_from("<II", data, 4) == (2, len(data))
    if suffix == ".hdr":
        return data.startswith((b"#?RADIANCE", b"#?RGBE"))
    if suffix in (".ttf", ".otf"):
        return data.startswith((b"\x00\x01\x00\x00", b"OTTO", b"true"))
    if suffix == ".mp3":
        return data.startswith(b"ID3") or (len(data) > 1 and data[0] == 0xFF and data[1] & 0xE0 == 0xE0)
    if suffix == ".mp4":
        return b"ftyp" in data[:64]
    return False


def fetch(path):
    target = destination(path)
    suffix = target.suffix.lower()
    limit = LIMITS.get(suffix, DEFAULT_LIMIT)
    request = Request(BASE + path, headers={"User-Agent": "Mozilla/5.0 (compatible; RabeckAssetImport/1.0)"})
    with urlopen(request, timeout=35) as response:
        if urlparse(response.geturl()).hostname != "www.rabeckstudio.com":
            raise ValueError("Asset redirected away from its expected host")
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"Asset exceeds {limit} bytes")
    if not valid(data, suffix):
        raise ValueError("Unexpected file format")
    return path, target, data


def main():
    paths = [line.strip() for line in (ROOT / "scripts/reference-assets.txt").read_text().splitlines() if line.strip()]
    if len(paths) != len(set(paths)):
        raise ValueError("Duplicate asset path")
    for path in paths:
        destination(path)
    fetched = {}
    failures = {}
    total = 0
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = {pool.submit(fetch, path): path for path in paths}
        for future in as_completed(futures):
            path = futures[future]
            try:
                _, target, data = future.result()
                total += len(data)
                if total > TOTAL_LIMIT:
                    raise ValueError("Total download limit exceeded")
                fetched[path] = (target, data)
                print(f"OK {path} ({len(data)} bytes)", flush=True)
            except Exception as error:
                failures[path] = str(error)
                print(f"SKIP {path}: {error}", file=sys.stderr, flush=True)
    missing_required = REQUIRED - fetched.keys()
    if missing_required:
        print("Required robot files could not be fetched:", *sorted(missing_required), file=sys.stderr)
        return 1
    for target, data in fetched.values():
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    print(f"Fetched {len(fetched)}/{len(paths)} files, {total:,} bytes; skipped {len(failures)}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
