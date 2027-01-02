"""ThemeSpace in Sublime Text. "ThemeSpace: Themes" lists the themes. If the ThemeSpace hub has
Sublime Text, a pick is for every app in its group. If not, it's for Sublime Text, and nothing
else is needed. The hub installs this file alone. `themespace_alone.py` is what works without it."""
import json
import os
import re
import subprocess
import threading
import unicodedata

import sublime
import sublime_plugin

try:
    from . import themespace_alone as alone
except ImportError:
    alone = None

APP = "sublime"
SWATCHES = ("background", "surface", "muted", "accent", "syntaxString", "syntaxKeyword", "syntaxNumber")


COMMUNITY, COLLECTIONS = "Community", "Collections"
LOOKING = "Looking on ThemeSpace…"
# Rows that aren't themes. No theme's ID has a question mark.
SEARCH, IMPORT, AGAIN = "?search", "?import", "?again"
GONE = "Sublime Text isn't in the hub any more."
# What the palette should show when it opens next: the list, and what to choose in it.
coming = None
STAR_KEY = "Cmd+Enter" if sublime.platform() == "osx" else "Ctrl+Enter"


def say(wrong):
    sublime.set_timeout(lambda: sublime.error_message("ThemeSpace: " + wrong))


def run(*args):
    """What the hub says, and whether it worked. Nothing if there's none, or it doesn't have
    Sublime Text."""
    data = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    try:
        with open(os.path.join(data, "themespace", "program"), encoding="utf-8") as file:
            program = file.read().strip()
        out = subprocess.run([program, "pick", "--app", APP] + list(args), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=20)
    except OSError:
        return None, False
    except subprocess.TimeoutExpired:
        return "The hub's program didn't answer.", False
    if out.returncode == 3:
        return None, False
    worked = out.returncode == 0
    return (out.stdout if worked else out.stderr).decode("utf-8", "replace").strip(), worked


def plain(text):
    """Text that's safe to show: nothing in it moves the cursor or turns the text around."""
    return "".join(" " if unicodedata.category(c) in ("Cc", "Cf", "Cs", "Zl", "Zp") else c for c in str(text))


def sound(every):
    """What the hub said, without anything that isn't plainly a theme, as anyone can publish one."""
    themes = []
    for theme in every["themes"]:
        halves = [theme[mode] for mode in ("light", "dark") if theme.get(mode)]
        is_sound = halves and all(re.fullmatch("#[0-9a-fA-F]{6}", str(half.get(name))) for half in halves for name in (*SWATCHES, "foreground", "hover"))
        if is_sound and re.fullmatch("[A-Za-z0-9][A-Za-z0-9-]{0,63}", str(theme["id"])) and theme["id"] != "own":
            themes.append({**theme, "name": plain(theme["name"])[:60], "light": theme.get("light"), "dark": theme.get("dark")})
    return {**every, "themes": themes}


class Hub:
    """What the hub does for the list. `alone.py` has the same, for without it. Each gives an
    answer, and what went wrong."""

    @staticmethod
    def ask(*args):
        said, worked = run(*args)
        if not worked:
            return None, said or GONE
        try:
            return sound(json.loads(said))["themes"], None
        except ValueError:
            return None, "The ThemeSpace hub is too old for this."

    # Words someone typed come after `--`, so none of them is read as an option.
    def search(self, words):
        return self.ask("--online", "--json", "--", words)

    def bring(self, text):
        return self.ask("--import", "--json", "--", text)

    def star(self, theme):
        said, worked = run("--star", "--", theme["id"])
        return None, None if worked else said or GONE


def every_theme():
    said, worked = run("--json")
    if not worked and (said is not None or not alone):
        return say(said or GONE)
    every = sound(json.loads(said)) if worked else alone.every()
    every.update(act=Hub() if worked else alone, online={}, tried=("", ""))
    if alone:
        # The hub doesn't know the color schemes Sublime Text has.
        pick = alone.kept()
        mine, built_in = alone.installed()
        if pick and pick.get("own"):
            every["light"] = every["dark"] = "own:" + pick["own"]
        every["themes"] = mine + every["themes"] + built_in
        if pick:
            every["themes"].append({"id": "own", "name": "My own settings", "own": True, "note": "", "light": None, "dark": None})
    arrange(every)
    return every


def is_mine(theme):
    return bool(theme.get("mine")) or theme.get("note") == "Installed"


def arrange(every):
    """What's worn is first, then favorites, and then their own. What Sublime Text came with is
    last, and then the way back."""

    def place(theme):
        if theme["id"] == "own":
            return 5
        if theme["id"] in (every["light"], every["dark"]):
            return 0
        if theme["id"] in every.get("favorites", ()):
            return 1
        return 2 if is_mine(theme) else 4 if theme.get("own") else 3

    every["themes"].sort(key=place)


def themes_in(every, tab, inside=None, words=""):
    """Everything a tab has."""
    themes = every["themes"]
    if tab == COMMUNITY:
        return every["online"].get(words, ([], None))[0]
    if tab == COLLECTIONS:
        ids = next(one["themes"] for one in every["collections"] if one["name"] == inside)
        by_id = {theme["id"]: theme for theme in themes}
        return [by_id[id] for id in ids if id in by_id]
    fits = {
        "All": lambda theme: True,
        "Favorites": lambda theme: theme["id"] in every["favorites"],
        "Mine": is_mine,
        "Official": lambda theme: theme.get("official"),
    }
    return [theme for theme in themes if fits[tab](theme)]


def add(every, themes):
    """Puts those from online in the list, and gives them as they are there."""
    by_id = {theme["id"]: theme for theme in every["themes"]}
    themes = [by_id.get(theme["id"], theme) for theme in themes]
    every["themes"][:0] = [theme for theme in themes if theme["id"] not in by_id]
    return themes


def go(window, every, mode, path, at=None):
    """Opens the palette where someone was, or should be: `path` is what to choose in each list
    on the way there, so Backspace still goes back through them."""
    global coming
    coming = every, [*path, at]
    window.run_command("hide_overlay")
    window.run_command("show_overlay", {"overlay": "command_palette", "command": "themespace", "args": {"mode": mode}})
    for _ in path:
        window.run_command("select")


def aside(work, given, then):
    """Does it off to the side, as it can take a while, and `then` gets what came of it."""

    def start():
        try:
            answer = work(given)
        except OSError as wrong:
            answer = None, str(wrong)
        sublime.set_timeout(lambda: then(*answer))

    threading.Thread(target=start).start()


def pick(id, mode):
    if id == "own":
        return sublime.set_timeout(alone.forget)
    said, worked = (None, False) if id.startswith("own:") else run(id, "--mode", mode)
    if not worked and (said is not None or not alone):
        return say(said or GONE)
    if alone:
        # One that only the hub had is gone with it.
        sublime.set_timeout(alone.leave if worked else lambda: alone.wear(id, mode) or say(GONE))


class ThemespaceCommand(sublime_plugin.WindowCommand):
    def run(self, theme, mode="both", found=None, searched=None, **_):
        # What was chosen last is the theme, and a tab before it. Off to the side, as it waits
        # for every app.
        threading.Thread(target=pick, args=(searched or found or theme, mode)).start()

    def input(self, args):
        global coming
        (every, path), coming = coming or (every_theme(), []), None
        if not every:
            return None
        mode = args.get("mode", "both")
        tabs = Tabs(every, mode, path)
        # A hub from before the tabs has only the one.
        return tabs if len(tabs.names) > 1 else Themes(every, mode)


class Steps(sublime_plugin.ListInputHandler):
    """A list in the palette. `path` is what's chosen in it, and then in those after it."""

    def __init__(self, every, mode, path=()):
        self.every, self.mode, self.is_open = every, mode, True
        self.at, self.path = (path[0] if path else None), path[1:]

    def confirm(self, value, event=None):
        # Where it is when someone comes back.
        self.at, self.is_open = value, False

    def cancel(self):
        self.is_open = False

    def placed(self, items, first=0):
        """The items, with the one to start at."""
        self.is_open = True
        values = [item.value for item in items]
        return items, values.index(self.at) if self.at in values else first


class Collections(Steps):
    def name(self):
        return "collection"

    def placeholder(self):
        return "Pick a collection"

    def list_items(self):
        sizes = [(plain(one["name"]), one["name"], len(one["themes"])) for one in self.every["collections"]]
        return self.placed([sublime.ListInputItem(text, name, annotation="1 theme" if size == 1 else "%d themes" % size) for text, name, size in sizes])

    def next_input(self, args):
        path, self.path = self.path, ()
        return Themes(self.every, self.mode, COLLECTIONS, args["collection"], path=path, name="found")


class Themes(Steps):
    def __init__(self, every, mode, tab="All", inside=None, words="", path=(), name="theme"):
        super().__init__(every, mode, path)
        self.tab, self.inside, self.words, self.called = tab, inside, words, name

    def name(self):
        return self.called

    def placeholder(self):
        others = self.every["others"]
        hint = "Pick a theme" if self.mode == "both" else "Pick a theme for %s mode" % self.mode
        return hint + (". It also changes " + ", ".join(others) if others else "")

    def here(self):
        """What to choose on the way to this list."""
        return [self.tab] + ([self.inside] if self.inside else [SEARCH, self.words] if self.words else [])

    def again(self, at=None):
        """Shows it again, if it's still there."""
        if self.is_open:
            go(sublime.active_window(), self.every, self.mode, self.here(), at)

    def nothing(self, here):
        """The row to show when there's no theme."""
        if self.tab == COMMUNITY:
            if self.words not in self.every["online"]:
                return sublime.ListInputItem(LOOKING, "")
            why = self.every["online"][self.words][1]
            if why:
                return sublime.ListInputItem(plain(why), AGAIN, annotation="Try again")
        if here:
            text = "None here are for %s mode" % self.mode
        elif self.words:
            text = "No theme by that name"
        else:
            text = {
                "Favorites": "Press %s on a theme, and it's here next time" % STAR_KEY,
                "Mine": "Themes you import or install are here",
                COMMUNITY: "Nobody has shared one yet",
            }.get(self.tab, "No themes")
        return sublime.ListInputItem(text, "")

    def list_items(self):
        here = themes_in(self.every, self.tab, self.inside, self.words)
        items = []
        if self.tab == COMMUNITY and not self.words:
            items.append(sublime.ListInputItem("Search…", SEARCH, annotation="By a theme's or an author's name"))
        first = len(items)
        items += self.rows(here)
        if not self.themes:
            items.append(self.nothing(here))
        if self.tab == COMMUNITY and self.words not in self.every["online"]:
            self.look()
        return self.placed(items, first)

    def rows(self, here):
        """A row for each that's for the mode someone asked for."""
        self.themes = {theme["id"]: theme for theme in here if self.mode == "both" or theme[self.mode]}
        items = []
        for theme in self.themes.values():
            worn = [name for name in ("light", "dark") if self.every[name] == theme["id"]]
            only = theme["note"] if "note" in theme else "" if theme["light"] and theme["dark"] else "Only light" if theme["light"] else "Only dark"
            note = "On" if len(worn) == 2 else "On in %s mode" % worn[0] if worn else only
            star = "★" if theme["id"] in self.every.get("favorites", ()) else ""
            kind = (sublime.KIND_ID_COLOR_BLUISH, "●", "On") if worn else sublime.KIND_AMBIGUOUS
            items.append(sublime.ListInputItem(theme["name"], theme["id"], annotation=(note + "  " + star).strip(), kind=kind))
        return items

    def look(self):
        """Asks what people publish, and shows it here if someone still waits for it."""

        def found(themes, why):
            # One that's in the list already is that one, and Official has ThemeSpace's own.
            by_id = {theme["id"]: theme for theme in self.every["themes"]}
            themes = [by_id.get(theme["id"], theme) for theme in themes or []]
            self.every["online"][self.words] = [theme for theme in themes if not theme.get("official")], why
            self.again()

        aside(self.every["act"].search, self.words, found)

    def want_event(self):
        return True

    def validate(self, id, event=None):
        """Whether a theme was chosen. The other keys do something with it, and the list stays."""
        keys = (event or {}).get("modifier_keys", {})
        theme = (self.themes if id else {}).get(id)
        if id == AGAIN:
            del self.every["online"][self.words]
            sublime.set_timeout(self.again)
        elif theme and "favorites" in self.every and (keys.get("primary") or keys.get("ctrl")):
            self.star(theme)
        elif theme and keys.get("alt") and self.can_remove(theme):
            self.remove(theme)
        else:
            return bool(id)
        return False

    def star(self, theme):
        if theme.get("own"):
            return sublime.status_message("Only ThemeSpace's themes can be favorites")

        def done(_, why):
            if why:
                return say(why)
            starred = self.every["favorites"]
            starred.remove(theme["id"]) if theme["id"] in starred else starred.insert(0, theme["id"])
            add(self.every, [theme])
            self.again(theme["id"])

        aside(self.every["act"].star, theme, done)

    def can_remove(self, theme):
        return self.tab == "Mine" and theme.get("mine") and hasattr(self.every["act"], "remove")

    def remove(self, theme):
        def done(_, why):
            if why:
                return say(why)
            theme["mine"] = False
            if theme["id"] not in [*self.every["favorites"], self.every["light"], self.every["dark"]]:
                self.every["themes"].remove(theme)
            self.again()

        aside(self.every["act"].remove, theme, done)

    def next_input(self, args):
        path, self.path = self.path, ()
        return Words(self.every, self.mode, False, path[0] if path else "", path[1:]) if args.get("found") == SEARCH and not self.words else None

    def preview(self, id):
        """The colors of the one that's chosen, as the list itself can't show any, and the keys."""
        theme = self.themes.get(id) if id else None
        if not theme:
            return ""
        colors = theme.get(self.mode) or theme["dark"] or theme["light"]
        keys = ["Enter puts it on"]
        if "favorites" in self.every and not theme.get("own"):
            keys.append(STAR_KEY + ": favorite")
        if self.can_remove(theme):
            keys.append("Alt+Enter: remove")
        if self.here():
            keys.append("Backspace: back")
        swatches = "".join('<span style="color:%s">████</span>' % colors[name] for name in SWATCHES) + "<br>" if colors else ""
        return sublime.Html(swatches + " · ".join(keys))


class Tabs(Themes):
    """The first list: the tabs, and every theme under them, so typing a name finds it here."""

    def __init__(self, every, mode, path=()):
        super().__init__(every, mode, path=path)
        # A hub from before these has no such tabs.
        has = {
            "All": True,
            "Favorites": "favorites" in every,
            "Mine": any("mine" in theme or theme.get("own") for theme in every["themes"]),
            "Official": any("official" in theme for theme in every["themes"]),
            COMMUNITY: "favorites" in every,
            COLLECTIONS: bool(every.get("collections")),
        }
        self.names = [name for name, is_there in has.items() if is_there]

    def name(self):
        return "theme"

    def here(self):
        return []

    def validate(self, id, event=None):
        return id == IMPORT or id in self.names or super().validate(id, event)

    def about(self, tab):
        if tab == COMMUNITY:
            return "What people publish"
        if tab == COLLECTIONS:
            return "%d collections" % len(self.every["collections"])
        themes = [theme for theme in themes_in(self.every, tab) if theme["id"] != "own"]
        count = len([theme for theme in themes if self.mode == "both" or theme[self.mode]])
        return "%d of %d" % (count, len(themes)) if count != len(themes) else "1 theme" if count == 1 else "%d themes" % count

    def list_items(self):
        items = [sublime.ListInputItem(tab, tab, annotation=self.about(tab)) for tab in self.names]
        if "favorites" in self.every:
            items.append(sublime.ListInputItem("Import…", IMPORT, annotation="A theme's code or link"))
        return self.placed(items + self.rows(themes_in(self.every, "All")))

    def next_input(self, args):
        tab, path = args["theme"], self.path
        self.path = ()
        if not path:
            # Not while someone stars a few, so they stay put.
            arrange(self.every)
        if tab == IMPORT:
            return Words(self.every, self.mode, True, self.every["tried"][0])
        if tab not in self.names:
            return None
        if tab == COLLECTIONS:
            return Collections(self.every, self.mode, path)
        return Themes(self.every, self.mode, tab, path=path, name="found")


class Words(sublime_plugin.TextInputHandler):
    """Where someone types what to search for online, or what to import."""

    def __init__(self, every, mode, is_import, text="", path=()):
        self.every, self.mode, self.is_import, self.text, self.path = every, mode, is_import, text, path

    def name(self):
        return "codes" if self.is_import else "words"

    def placeholder(self):
        return "A theme's code or link, or several" if self.is_import else "A theme's or an author's name"

    def initial_text(self):
        return self.text

    def preview(self, text):
        tried, why = self.every["tried"]
        return plain(why) if self.is_import and text == tried else ""

    def validate(self, text):
        return bool(text.strip())

    def next_input(self, args):
        path, self.path = self.path, ()
        self.text = args[self.name()]
        words = plain(self.text).strip()
        return Bringing(self.every, self.mode, words) if self.is_import else Themes(self.every, self.mode, COMMUNITY, words=words, path=path, name="searched")


class Bringing(Steps):
    """Waits for what's imported."""

    def __init__(self, every, mode, text):
        super().__init__(every, mode)
        self.text = text

    def name(self):
        return "found"

    def list_items(self):
        aside(self.every["act"].bring, self.text, self.done)
        return [sublime.ListInputItem(LOOKING, "")]

    def validate(self, _):
        return False

    def done(self, themes, why):
        self.every["tried"] = (self.text, why) if why else ("", "")
        path, at = [IMPORT], None
        if themes:
            for theme in add(self.every, themes):
                theme["mine"] = not theme.get("official")
            # What comes with ThemeSpace isn't in Mine.
            path, at = ["Official" if theme.get("official") else "Mine"], theme["id"]
        if self.is_open:
            go(sublime.active_window(), self.every, self.mode, path, at)
