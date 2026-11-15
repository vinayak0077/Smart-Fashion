#!/usr/bin/env python3
"""Writes the folder/file structure of this folder into folder_file_structure.md.

Usage (from a terminal):
    python generate_structure.py
"""
import os

OUTPUT_NAME = "folder_file_structure.md"
IGNORE = {".git", "node_modules", "__pycache__", ".venv", "venv", ".idea", ".vscode", ".DS_Store"}

ROOT = os.path.dirname(os.path.abspath(__file__))
SKIP_FILES = {OUTPUT_NAME, os.path.basename(__file__)}


def build_tree(path, prefix=""):
    lines = []
    entries = [
        e for e in os.listdir(path)
        if e not in IGNORE and not (path == ROOT and e in SKIP_FILES)
    ]
    # folders first, then files, each alphabetically
    entries.sort(key=lambda e: (not os.path.isdir(os.path.join(path, e)), e.lower()))

    for i, name in enumerate(entries):
        full = os.path.join(path, name)
        last = i == len(entries) - 1
        connector = "└── " if last else "├── "
        if os.path.isdir(full):
            lines.append(f"{prefix}{connector}{name}/")
            lines.extend(build_tree(full, prefix + ("    " if last else "│   ")))
        else:
            lines.append(f"{prefix}{connector}{name}")
    return lines


def main():
    tree = [os.path.basename(ROOT) + "/"] + build_tree(ROOT)
    content = "# Folder Structure\n\n```\n" + "\n".join(tree) + "\n```\n"
    with open(os.path.join(ROOT, OUTPUT_NAME), "w", encoding="utf-8") as f:
        f.write(content)
    print(f"Done! Structure written to {OUTPUT_NAME}")


if __name__ == "__main__":
    main()
