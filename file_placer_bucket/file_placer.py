#!/usr/bin/env python3
# @path: file_placer_bucket/file_placer.py
"""file_placer - drop downloaded files / zips into this folder, run it, done.

Usage (from the project root or anywhere):
    python file_placer_bucket/file_placer.py             # place files
    python file_placer_bucket/file_placer.py --dry-run   # preview only
    python file_placer_bucket/file_placer.py --keep      # don't delete bucket files after placing

File names are NEVER changed. Each file's destination is found like this (first match wins):
  1. Header comment in the first 5 lines:   @path: src/components/hero.js
     e.g.  // @path: ...   /* @path: ... */   <!-- @path: ... -->   # @path: ...   -- @path: ...
  2. "Miscellaneous" files (json, images, fonts - anything that can't hold a comment) are
     placed using misc_file_guide.md (or .txt), one line per file:
         hero-desktop.png -> public/brand/hero-desktop.png
  3. Folder path inside a .zip (only if the zip member sits in a folder)
  4. PLAN_P<n>_*.md files with no header go to the project root (where all plan files live).
  5. Last resort: if exactly ONE file with the same name already exists in the project, that
     file is replaced (e.g. PROGRESS.md, DECISIONS_LOG.md). Same name in several folders = skipped.
  Anything else is left in the bucket and reported.

Guides are one-time: after a run the guide is moved to _archive/<timestamp>/guides/, so keep each batch's guide with its files.
Safety: paths outside the project are rejected; any file that gets overwritten is first
copied to file_placer_bucket/_archive/<timestamp>/ so nothing is ever lost.
Every placed file is logged, in order, in file_placer_bucket/chrono_file_order.md.
After placing, generate_structure.py (project root) is run automatically.
"""
import argparse
import io
import os
import re
import shutil
import subprocess
import sys
import zipfile
from datetime import datetime
from pathlib import Path

SELF = Path(__file__).resolve()
BUCKET = SELF.parent
ROOT = BUCKET.parent
ARCHIVE = BUCKET / "_archive"
CHRONO = BUCKET / "chrono_file_order.md"
STRUCTURE_SCRIPT = ROOT / "generate_structure.py"

SKIP_NAMES = {".DS_Store", "Thumbs.db", "desktop.ini", "__pycache__"}
COMMENT_STARTS = ("//", "/*", "*", "<!--", "#", "--", ";", "%")
HEADER_RE = re.compile(r"@path:\s*(.+?)\s*(?:\*/|-->|$)")
PLAN_FILE_RE = re.compile(r"^PLAN_P\d+.*\.md$", re.I)
GUIDE_RE = re.compile(r"^misc_file_guide.*\.(md|txt)$", re.I)


PRUNE = {".git", "node_modules", "__pycache__", ".venv", "venv", ".idea", ".vscode",
         "dist", "test-results"}
_name_index = None


def existing_by_name(name):
    """Project files (relative paths) that already have this file name. Built once, lazily."""
    global _name_index
    if _name_index is None:
        _name_index = {}
        for dp, dns, fns in os.walk(ROOT):
            dns[:] = [d for d in dns if d not in PRUNE and Path(dp, d) != BUCKET]
            for fn in fns:
                rel = Path(dp, fn).relative_to(ROOT).as_posix()
                _name_index.setdefault(fn.lower(), []).append(rel)
    return _name_index.get(name.lower(), [])


class Item:
    def __init__(self, source, name, data, owner, zip_rel=None):
        self.source = source      # for display
        self.name = name          # bare file name (never altered)
        self.data = data          # raw bytes
        self.owner = owner        # the file/zip in the bucket it came from
        self.zip_rel = zip_rel    # path inside the zip, if any


def find_header(data):
    head = data[:4096]
    if b"\x00" in head:           # binary file: no header possible
        return None
    for line in head.decode("utf-8-sig", errors="ignore").splitlines()[:5]:
        s = line.strip()
        if s.startswith(COMMENT_STARTS):
            m = HEADER_RE.search(s)
            if m:
                return m.group(1)
    return None


def clean_rel(raw):
    """Normalise a path to project-relative posix form, or None if unsafe/empty."""
    p = raw.strip().strip("\"'`").replace("\\", "/")
    while p.startswith("./"):
        p = p[2:]
    if not p or p.startswith("/") or re.match(r"^[A-Za-z]:", p):
        return None
    parts = [x for x in p.split("/") if x not in ("", ".")]
    if not parts or ".." in parts:
        return None
    if len(parts) > 1 and parts[0].lower() == ROOT.name.lower():
        parts = parts[1:]          # tolerate a leading "smart-fashion/"
    return "/".join(parts)


def norm_key(s):
    s = s.strip().strip("\"'` ").replace("\\", "/")
    while s.startswith("./"):
        s = s[2:]
    return s.lower()


def parse_guide(text):
    """Return [(file_key, destination), ...] from lines like:  name.png -> public/brand/name.png"""
    pairs = []
    for line in text.replace("\u2192", "->").replace("=>", "->").splitlines():
        if "->" not in line or line.lstrip().startswith("#"):
            continue
        left, right = line.split("->", 1)
        left = re.sub(r"^\s*(?:[-*+]|\d+[.)])\s+", "", left)
        key, dest = norm_key(left), right.strip().strip("\"'` ")
        if key and dest:
            pairs.append((key, dest))
    return pairs


def expand_zip(data, label, owner, depth=0):
    items = []
    with zipfile.ZipFile(io.BytesIO(data)) as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            parts = info.filename.replace("\\", "/").split("/")
            if "__MACOSX" in parts or parts[-1] in SKIP_NAMES:
                continue
            blob = zf.read(info)
            src = f"{label}!{info.filename}"
            if parts[-1].lower().endswith(".zip") and depth < 3:
                items += expand_zip(blob, src, owner, depth + 1)
            else:
                items.append(Item(src, parts[-1], blob, owner, info.filename))
    return items


def bucket_files():
    out = []
    for p in BUCKET.rglob("*"):
        if not p.is_file() or p == SELF or p == CHRONO or ARCHIVE in p.parents:
            continue
        if set(p.relative_to(BUCKET).parts) & SKIP_NAMES or p.suffix == ".pyc":
            continue
        out.append(p)
    return sorted(out, key=lambda x: x.stat().st_mtime)   # oldest first, newest wins


def append_chrono(entries, run_time):
    n = 0
    if CHRONO.exists():
        text = CHRONO.read_text(encoding="utf-8")
        n = max([int(x) for x in re.findall(r"^(\d+)\. ", text, re.M)], default=0)
    else:
        text = ("# Chrono File Order\n\nRecord of every file file_placer put into the "
                "project, oldest first.\n")
    lines = [f"\n## Run {run_time}\n"]
    for when, status, rel, src, how in entries:
        n += 1
        lines.append(f"{n}. {when} | {status} | `{rel}` (from `{src}`, via {how})")
    CHRONO.write_text(text.rstrip("\n") + "\n" + "\n".join(lines) + "\n", encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description="Place downloaded files into the project.")
    ap.add_argument("--dry-run", action="store_true", help="show what would happen")
    ap.add_argument("--keep", action="store_true", help="keep bucket files after placing")
    args = ap.parse_args()

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    files = bucket_files()
    if not files:
        print("Bucket is empty - drop files or zips next to file_placer.py first.")
        return

    outcome = {}   # bucket file -> list of bool (fully handled?)
    items = []
    for f in files:
        outcome.setdefault(f, [])
        if f.suffix.lower() == ".zip":
            try:
                items += expand_zip(f.read_bytes(), f.name, f)
            except (zipfile.BadZipFile, RuntimeError) as e:
                print(f"[SKIP] {f.name}: cannot read zip ({e})")
                outcome[f].append(False)
        else:
            items.append(Item(f.name, f.name, f.read_bytes(), f))

    # ---- read the misc_file_guide(s) ----
    guide_map, guide_used = {}, {}
    guides = [i for i in items if GUIDE_RE.match(i.name)]
    for g in guides:
        print(f"[GUIDE]   {g.source}")
        for key, dest in parse_guide(g.data.decode("utf-8-sig", errors="ignore")):
            guide_map[key] = dest              # later guide wins
            guide_used[key] = (False, g.owner)
    items = [i for i in items if not GUIDE_RE.match(i.name)]

    # names of files with no header (needed to spot ambiguous guide matches)
    name_count = {}
    for it in items:
        if not find_header(it.data):
            name_count[it.name.lower()] = name_count.get(it.name.lower(), 0) + 1

    counts = {"created": 0, "updated": 0, "same": 0, "skipped": 0}
    seen, log = {}, []

    for it in items:
        ok = outcome[it.owner]
        rel, how, why = None, None, "no @path header and not listed in misc_file_guide"

        hdr = find_header(it.data)
        if hdr:
            rel, how, why = clean_rel(hdr), "header", "invalid/unsafe @path"
        else:
            full = norm_key(it.zip_rel) if it.zip_rel else None
            short = it.name.lower()
            key = full if full in guide_map else (short if short in guide_map else None)
            if key:
                if key == short and key != full and name_count.get(short, 0) > 1:
                    why = "name appears more than once in this batch - ambiguous guide entry"
                else:
                    rel, how = clean_rel(guide_map[key]), "misc guide"
                    guide_used[key] = (True, guide_used[key][1])
                    why = "invalid/unsafe path in misc_file_guide"
            elif it.zip_rel and "/" in it.zip_rel.replace("\\", "/").strip("/"):
                rel, how, why = clean_rel(it.zip_rel), "zip path", "invalid/unsafe zip path"
            elif PLAN_FILE_RE.match(it.name):
                rel, how = it.name, "plan file -> project root"     # new PLAN_P<n>_*.md files
            else:
                # last resort: same file name already in the project -> replace that file
                hits = existing_by_name(it.name)
                if len(hits) == 1:
                    rel, how = hits[0], "matched existing file"
                elif len(hits) > 1:
                    why = ("no @path header and the name exists in several folders ("
                           + ", ".join(hits[:3]) + (", ..." if len(hits) > 3 else "")
                           + ") - add an @path header")

        if not rel:
            print(f"[SKIP] {it.source}: {why} (left in bucket)")
            counts["skipped"] += 1
            ok.append(False)
            continue
        dest = (ROOT / rel).resolve()
        if ROOT not in dest.parents or BUCKET in dest.parents or dest == SELF:
            print(f"[SKIP] {it.source}: unsafe destination '{rel}'")
            counts["skipped"] += 1
            ok.append(False)
            continue

        note = " (replaces an earlier file from this batch)" if rel in seen else ""
        seen[rel] = it.source
        if dest.exists() and dest.read_bytes() == it.data:
            print(f"[SAME]    {rel}  <- {it.source}")
            counts["same"] += 1
            ok.append(True)
            continue

        status = "UPDATED" if dest.exists() else "NEW"
        print(f"[{status}]".ljust(10), f"{rel}  <- {it.source} ({how}){note}")
        missing = []                      # folders that don't exist yet
        d = dest.parent
        while d != ROOT and not d.exists():
            missing.append(d)
            d = d.parent
        for d in reversed(missing):
            print(f"           + new folder: {d.relative_to(ROOT).as_posix()}/")
        if not args.dry_run:
            if dest.exists():
                bak = ARCHIVE / stamp / rel
                bak.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(dest, bak)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(it.data)
            log.append((datetime.now().strftime("%Y-%m-%d %H:%M:%S"), status, rel, it.source, how))
        counts["updated" if status == "UPDATED" else "created"] += 1
        ok.append(True)

    # guides are one-time: archive them, and warn about lines that matched no file
    for key, (used, _owner) in guide_used.items():
        if not used:
            print(f"[WARN] misc_file_guide lists '{key}' but no such file was in the bucket")
    for g in guides:
        outcome[g.owner].append(True)
        if not args.dry_run:
            gp = ARCHIVE / stamp / "guides" / re.sub(r"[^\w.\-]+", "_", g.source)
            gp.parent.mkdir(parents=True, exist_ok=True)
            gp.write_bytes(g.data)

    if not args.dry_run and not args.keep:
        for f, results in outcome.items():
            if results and all(results):
                f.unlink()
        for d in sorted((p for p in BUCKET.rglob("*") if p.is_dir()), reverse=True):
            if d != ARCHIVE and ARCHIVE not in d.parents and d.name != "__pycache__":
                try:
                    d.rmdir()          # only removes empty folders
                except OSError:
                    pass

    print(f"\nnew: {counts['created']}  updated: {counts['updated']}  "
          f"unchanged: {counts['same']}  skipped: {counts['skipped']}")
    if args.dry_run:
        print("(dry run - nothing was written)")
        return
    if log:
        append_chrono(log, datetime.now().strftime("%Y-%m-%d %H:%M:%S"))
        print(f"Logged {len(log)} file(s) in {CHRONO.name}")
    if counts["updated"]:
        print(f"Old versions backed up in {ARCHIVE.relative_to(ROOT)}/{stamp}/")

    if STRUCTURE_SCRIPT.exists():
        print("\nRunning generate_structure.py ...")
        subprocess.run([sys.executable, str(STRUCTURE_SCRIPT)], cwd=ROOT, check=False)
    else:
        print(f"\n(generate_structure.py not found at {STRUCTURE_SCRIPT})")


if __name__ == "__main__":
    main()
