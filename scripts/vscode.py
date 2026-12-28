#!/usr/bin/env python3
"""The hub's copy of the VS Code extension, built from the commit in data/vscode.json.

    scripts/vscode.py            builds it into data/vscode.vsix
    scripts/vscode.py --check    says whether that's what the commit makes
    scripts/vscode.py <commit>   moves to another commit first
"""
import json, os, subprocess as sp, sys, tempfile, zipfile

home = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../data/")
pin, copy = home + "vscode.json", home + "vscode.vsix"
args = [a for a in sys.argv[1:] if a != "--check"]
with open(pin) as file:
    source = json.load(file)
if args:
    source["commit"] = args[0]


def files(path):
    with zipfile.ZipFile(path) as package:
        return {name: package.read(name) for name in package.namelist()}


with tempfile.TemporaryDirectory() as folder:
    run = lambda *command: sp.run(command, cwd=folder, check=True, env={**os.environ, "SOURCE_DATE_EPOCH": "0"})
    run("git", "init", "-q")
    run("git", "fetch", "-q", "--depth=1", source["repository"], source["commit"])
    run("git", "checkout", "-q", "FETCH_HEAD")
    run("git", "submodule", "update", "-q", "--init", "--depth=1")
    run("npm", "ci", "--no-audit", "--no-fund", "--silent")
    run("npm", "run", "-s", "pack")
    made = files(folder + "/themespace.vsix")
    if "--check" in sys.argv:
        kept = files(copy)
        stale = sorted(name for name in made.keys() | kept.keys() if made.get(name) != kept.get(name))
        sys.exit("\n".join(["data/vscode.vsix isn't what its commit makes:", *stale]) if stale else 0)
    with open(folder + "/themespace.vsix", "rb") as new, open(copy, "wb") as old:
        old.write(new.read())
with open(pin, "w") as file:
    file.write(json.dumps(source, indent=2) + "\n")
