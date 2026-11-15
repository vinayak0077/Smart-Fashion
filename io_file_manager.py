#!/usr/bin/env python3
# @path: io_file_manager.py
"""io_file_manager - one prompt for both directions of moving files.

Run:   python io_file_manager.py

At the  action:  prompt you can type:
    place                 -> run file_placer (files from the bucket go into the project,
                             then generate_structure.py runs)
    place --dry-run       -> preview only (any file_placer flag works: --dry-run, --keep)
    "path1", "path2"      -> paste the line Claude gave you; those files are put on the
                             clipboard (zip if more than 20) so you can Ctrl+V into Claude.
                             The zip is temporary and never saved: it is deleted when you
                             run the next action or quit, so paste first.
    df                    -> copy the DEFAULT files to the clipboard: projectsf_v2.txt, PROGRESS.md,
                             ARCHITECTURE.md, CONTRACTS.md, DECISIONS_LOG.md + the newest
                             PLAN_P<n> file (edit DEFAULT_FILES in file_fetcher_to_clipb.py)
    df "path1", "path2"   -> the defaults plus extra files
    help                  -> show this
    quit                  -> leave   (Ctrl+C also works)

You can also run one action directly:   python io_file_manager.py place
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PLACER = ROOT / "file_placer_bucket" / "file_placer.py"

from file_fetcher_to_clipb import cleanup_zip, fetch_defaults, fetch_to_clipboard, zip_pending  # noqa: E402


def run_placer(flags):
    if not PLACER.exists():
        print(f"[ERROR] file_placer not found at {PLACER}")
        return
    subprocess.run([sys.executable, str(PLACER), *flags], check=False)


def handle(action):
    """Run one action. Returns False when the user wants to quit."""
    a = action.strip()
    if not a:
        return True
    cleanup_zip()                               # a previous temporary zip is no longer needed
    low = a.lower()
    if low in ("q", "quit", "exit"):
        return False
    if low in ("help", "?"):
        print(__doc__)
        return True
    first, *rest = a.split()
    if first.lower() == "place":
        run_placer(rest)
    elif first.lower() == "df":
        fetch_defaults(a[len(first):])
    else:
        fetch_to_clipboard(a)
    return True


def main():
    if len(sys.argv) > 1:                       # one-shot:  python io_file_manager.py place
        handle(" ".join(sys.argv[1:]))
        if zip_pending():
            try:
                input("Paste into Claude, then press Enter to delete the temporary zip... ")
            except (EOFError, KeyboardInterrupt):
                pass
        return
    print("io_file_manager  (type 'help' for options, 'quit' to leave)")
    while True:
        try:
            action = input("\naction: ")
        except (EOFError, KeyboardInterrupt):
            print()
            break
        if not handle(action):
            break


if __name__ == "__main__":
    main()
