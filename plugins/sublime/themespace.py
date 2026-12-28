"""ThemeSpace in Sublime Text. "ThemeSpace: Themes" lists the themes. If the ThemeSpace hub has
Sublime Text, a pick is for every app in its group. If not, it's for Sublime Text, and nothing
else is needed. The hub installs this file alone. `themespace_alone.py` is what works without it."""
import json
import os
import subprocess
import threading

import sublime
import sublime_plugin

try:
    from . import themespace_alone as alone
except ImportError:
    alone = None

APP = "sublime"
SWATCHES = ("background", "surface", "muted", "accent", "syntaxString", "syntaxKeyword", "syntaxNumber")


def say(wrong):
    sublime.set_timeout(lambda: sublime.error_message("ThemeSpace: " + wrong))


def ask(*args):
    """What the hub's program says. Nothing once it said what's wrong, and False if there's no
    hub or it doesn't have Sublime Text."""
    data = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    try:
        with open(os.path.join(data, "themespace", "program"), encoding="utf-8") as file:
            program = file.read().strip()
        out = subprocess.run([program, "pick", "--app", APP] + list(args), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=20)
    except OSError:
        return False
    except subprocess.TimeoutExpired:
        return say("the hub's program didn't answer.")
    if out.returncode == 3:
        return False
    if out.returncode:
        return say(out.stderr.decode("utf-8", "replace").strip())
    return out.stdout.decode("utf-8")


def every_theme():
    said = ask("--json")
    if said is None:
        return None
    if said is False and not alone:
        return say("Sublime Text isn't in the hub any more.")
    every = json.loads(said) if said else alone.every()
    if alone:
        # The hub doesn't know the color schemes Sublime Text has.
        pick = alone.kept()
        mine, built_in = alone.installed()
        if pick and pick.get("own"):
            every["light"] = every["dark"] = "own:" + pick["own"]
        themes = mine + every["themes"] + built_in
        themes.sort(key=lambda theme: theme["id"] not in (every["light"], every["dark"]))
        if pick:
            themes.append({"id": "own", "name": "My own settings", "own": True, "note": "", "light": None, "dark": None})
        every["themes"] = themes
    return every


def pick(id, mode):
    if id == "own":
        return sublime.set_timeout(alone.forget)
    said = False if id.startswith("own:") else ask(id, "--mode", mode)
    if said is None:
        return
    if alone:
        sublime.set_timeout(alone.leave if said is not False else lambda: alone.wear(id, mode))


class ThemespaceCommand(sublime_plugin.WindowCommand):
    def run(self, theme, mode="both"):
        # Off to the side, as it waits for every app.
        threading.Thread(target=pick, args=(theme, mode)).start()

    def input(self, args):
        every = every_theme()
        return Themes(every, args.get("mode", "both")) if every else None


class Themes(sublime_plugin.ListInputHandler):
    def __init__(self, every, mode):
        self.every, self.mode = every, mode
        self.themes = {theme["id"]: theme for theme in every["themes"] if mode == "both" or theme[mode]}

    def name(self):
        return "theme"

    def placeholder(self):
        others = self.every["others"]
        hint = "Pick a theme" if self.mode == "both" else "Pick a theme for %s mode" % self.mode
        return hint + (". It also changes " + ", ".join(others) if others else "")

    def list_items(self):
        items = []
        for theme in self.themes.values():
            worn = [name for name in ("light", "dark") if self.every[name] == theme["id"]]
            only = theme["note"] if "note" in theme else "" if theme["light"] and theme["dark"] else "Only light" if theme["light"] else "Only dark"
            note = "On" if len(worn) == 2 else "On in %s mode" % worn[0] if worn else only
            items.append(sublime.ListInputItem(theme["name"], theme["id"], annotation=note))
        return items

    def preview(self, id):
        """The colors of the one that's chosen, as the list itself can't show any."""
        theme = self.themes.get(id)
        if not theme:
            return ""
        colors = theme.get(self.mode) or theme["dark"] or theme["light"]
        if not colors:
            return ""
        return sublime.Html("".join('<span style="color:%s">████</span>' % colors[name] for name in SWATCHES))
