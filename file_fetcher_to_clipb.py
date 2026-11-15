#!/usr/bin/env python3
# @path: file_fetcher_to_clipb.py
"""file_fetcher_to_clipb - put the files you name on the Windows clipboard, ready to paste (Ctrl+V)
into Claude's upload box.

Usage:
    python file_fetcher_to_clipb.py "src/core/dom.js", "index.html"

Or let io_file_manager.py call it for you (recommended).

Default files ("df"): the files you upload to Claude at the start of every session, in one go:
    python file_fetcher_to_clipb.py df
    python file_fetcher_to_clipb.py df "src/core/dom.js"     (defaults + extra files)
The list is DEFAULT_FILES below (edit it any time), plus the NEWEST plan file: the PLAN_P<n>_*.md
with the highest phase number n; if several files share that n, the most recently modified one.

- Paths are relative to the project root (the folder this file sits in). Absolute paths work too.
- Accepts the line Claude gives you:  "path1", "path2"   (quotes, commas, or one path per line)
- 20 files or fewer  -> all files go on the clipboard individually.
- More than 20 files -> one zip (folders inside it are kept) goes on the clipboard instead,
  because Claude won't take more than 20 files at once. The zip is NOT kept: it lives in a
  hidden temp folder only long enough for you to paste it, and is deleted when you run the
  next action, quit, or press Enter in the one-shot mode.
- Missing paths and folders are reported and skipped; the rest still get copied.
- Needs Windows PowerShell (Set-Clipboard), which is built into Windows.
"""
import atexit
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MAX_FILES = 20
DEFAULT_FILES = [                            # edit this list to change what "df" copies
    "projectsf_v2.txt",
    "PROGRESS.md",
    "ARCHITECTURE.md",
    "CONTRACTS.md",
    "DECISIONS_LOG.md",
    "personall/main_prompt2.md"
]
PLAN_RE = re.compile(r"^PLAN_P(\d+)(?!\d)", re.I)
_zip_dir = None                              # temp folder holding the current zip, if any
PS_QUOTES = "'\u2018\u2019\u201a\u201b"      # PowerShell treats all of these as a single quote


def parse_paths(text):
    """Pull the paths out of a line like:  "a/b.js", "c.html"  (or plain comma/newline separated).
    Curly quotes (what chat apps often turn " into when you copy) are treated as normal quotes."""
    text = (text.replace("\u201c", '"').replace("\u201d", '"').replace("\u201e", '"')
                .replace("\u201f", '"').replace("\u2018", "'").replace("\u2019", "'")
                .replace("\u201a", "'").replace("\u201b", "'"))
    for pattern in (r'"([^"]+)"', r"'([^']+)'"):
        found = re.findall(pattern, text)
        if found:
            raw = found
            break
    else:
        raw = re.split(r"[,\n;]+", text)
    out = []
    for r in raw:
        r = r.strip().strip("`").strip()
        if r and r not in out:
            out.append(r)
    return out


def resolve(raw):
    p = raw.replace("\\", "/")
    while p.startswith("./"):
        p = p[2:]
    path = Path(p)
    if path.is_absolute():
        return path
    cand = ROOT / p
    if not cand.exists():                       # tolerate a leading "smart-fashion/"
        parts = p.split("/")
        if len(parts) > 1 and parts[0].lower() == ROOT.name.lower():
            cand = ROOT / "/".join(parts[1:])
    return cand


def cleanup_zip():
    """Delete the temporary zip (if any). Safe to call any time."""
    global _zip_dir
    if _zip_dir is not None:
        shutil.rmtree(_zip_dir, ignore_errors=True)
        if not _zip_dir.exists():
            _zip_dir = None


def zip_pending():
    return _zip_dir is not None


atexit.register(cleanup_zip)                 # also runs on quit / Ctrl+C


def make_zip(paths):
    global _zip_dir
    cleanup_zip()                            # never keep more than one
    _zip_dir = Path(tempfile.mkdtemp(prefix="sf_upload_"))
    zp = _zip_dir / "upload_files.zip"
    with zipfile.ZipFile(zp, "w", zipfile.ZIP_DEFLATED) as zf:
        for p in paths:
            try:
                arc = p.resolve().relative_to(ROOT).as_posix()
            except ValueError:
                arc = p.name
            zf.write(p, arc)
    return zp


def copy_to_clipboard(paths):
    exe = shutil.which("powershell") or shutil.which("pwsh")
    if not exe:
        raise RuntimeError("PowerShell not found - this copy step only works on Windows.")
    items = []
    for p in paths:
        s = str(p)
        for q in PS_QUOTES:
            s = s.replace(q, q * 2)
        items.append("'" + s + "'")
    cmd = "Set-Clipboard -LiteralPath @(" + ",".join(items) + ")"
    r = subprocess.run([exe, "-NoProfile", "-NonInteractive", "-Command", cmd],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip() or "Set-Clipboard failed")


def latest_plan():
    """Newest plan file: highest phase number n; ties go to the most recently modified file.
    Returns (path, how_many_plan_files_share_that_n) or (None, 0)."""
    plans = []
    for p in ROOT.glob("*.md"):
        m = PLAN_RE.match(p.name)
        if m and p.is_file():
            plans.append((int(m.group(1)), p.stat().st_mtime, p))
    if not plans:
        return None, 0
    top = max(n for n, _, _ in plans)
    same = [x for x in plans if x[0] == top]
    return max(same, key=lambda x: x[1])[2], len(same)


def fetch_defaults(extra_text="", dry_run=False):
    """The 'df' action: DEFAULT_FILES + newest plan file (+ any extra paths)."""
    raw = list(DEFAULT_FILES)
    plan, n_same = latest_plan()
    if plan:
        note = f", newest of {n_same} files for that phase" if n_same > 1 else ""
        print(f"Plan file: {plan.name}{note}")
        raw.append(plan.name)
    else:
        print("[MISSING] no PLAN_P<n>_*.md file found")
    for r in parse_paths(extra_text) if extra_text.strip() else []:
        if r not in raw:
            raw.append(r)
    return _fetch(raw, dry_run)


def fetch_to_clipboard(text, dry_run=False):
    """Returns True if something was put on the clipboard."""
    return _fetch(parse_paths(text), dry_run)


def _fetch(raw_paths, dry_run=False):
    found, missing = [], []
    for raw in raw_paths:
        p = resolve(raw)
        if p.is_dir():
            print(f"[SKIP] {raw}: this is a folder, give file paths")
        elif p.is_file():
            if p not in found:
                found.append(p)
        else:
            missing.append(raw)
    for m in missing:
        print(f"[MISSING] {m}")
    if not found:
        print("Nothing to copy.")
        return False

    try:
        if len(found) > MAX_FILES:
            zp = make_zip(found)
            print(f"{len(found)} files is more than {MAX_FILES} -> zipped (temporary, not saved)")
            targets = [zp]
        else:
            targets = found
        if dry_run:
            print(f"(dry run) would copy {len(targets)} item(s) to the clipboard")
            return True
        copy_to_clipboard(targets)
    except (RuntimeError, OSError) as e:
        print(f"[ERROR] {e}")
        return False

    what = "1 zip" if len(targets) == 1 and len(found) > MAX_FILES else f"{len(found)} file(s)"
    print(f"Copied {what} to the clipboard - now press Ctrl+V in Claude.")
    if zip_pending():
        print("Paste it BEFORE your next action or quitting: the temporary zip is deleted then.")
    if missing:
        print(f"({len(missing)} path(s) were missing and not copied)")
    return True


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    arg = " ".join(sys.argv[1:])
    first, _, rest = arg.strip().partition(" ")
    ok = fetch_defaults(rest) if first.lower() == "df" else fetch_to_clipboard(arg)
    if ok and zip_pending():
        try:
            input("Paste into Claude, then press Enter to delete the temporary zip... ")
        except (EOFError, KeyboardInterrupt):
            pass
    sys.exit(0 if ok else 1)
