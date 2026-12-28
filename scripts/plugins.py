#!/usr/bin/env python3
"""The hub's copies of the plugins, each from its own repository, at the commits in
data/plugins.json. Lazygit's has nothing in it that the hub needs.

    scripts/plugins.py                    copies them
    scripts/plugins.py --check            says whether that's what the commits have
    scripts/plugins.py neovim <commit>    moves one to another commit first
"""
import json, os, subprocess as sp, sys, tempfile

home = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
pins = home + "/data/plugins.json"
with open(pins) as file:
    plugins = json.load(file)
is_check = sys.argv[1:] == ["--check"]
if not is_check and len(sys.argv) == 3:
    plugins[sys.argv[1]]["commit"] = sys.argv[2]
stale = []
for app, source in plugins.items():
    with tempfile.TemporaryDirectory() as folder:
        run = lambda *command: sp.run(command, cwd=folder, check=True, stdout=sp.PIPE).stdout
        run("git", "init", "-q")
        run("git", "fetch", "-q", "--depth=1", source["repository"], source["commit"])
        for name in source["files"]:
            made, copy = run("git", "show", "FETCH_HEAD:" + name), f"{home}/plugins/{app}/{name}"
            if is_check:
                with open(copy, "rb") as file:
                    stale += [f"plugins/{app}/{name}"] if file.read() != made else []
            else:
                os.makedirs(os.path.dirname(copy), exist_ok=True)
                with open(copy, "wb") as file:
                    file.write(made)
if stale:
    sys.exit("\n".join(["These aren't what their commits have:", *stale]))
if not is_check:
    with open(pins, "w") as file:
        file.write(json.dumps(plugins, indent=2) + "\n")
