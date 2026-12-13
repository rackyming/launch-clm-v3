#!/usr/bin/env python3
"""Count brand-red hex usage. #E62129 belongs in the token files only."""
import pathlib
import sys

root = pathlib.Path(__file__).resolve().parents[1] / "src"
allow = {"globals.css"}
brand = ("#e62129", "#E62129")
bad = []
for path in root.rglob("*"):
    if path.suffix not in {".ts", ".tsx", ".css"}:
        continue
    text = path.read_text(encoding="utf-8", errors="ignore")
    if any(token in text for token in brand) and path.name not in allow:
        bad.append(str(path.relative_to(root)))
if bad:
    print("brand red outside tokens:", ", ".join(bad))
    sys.exit(1)
print("brand red token check ok")
