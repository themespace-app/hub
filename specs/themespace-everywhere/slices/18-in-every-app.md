# 18 ThemeSpace inside every app that takes it

From the conversation of 2026-12-27: "Let's try to do this for all of the apps we've made so far",
and "do the same as VS Code, make it ThemeSpace extension, plugin, whatever they call it … a native
ThemeSpace integration in the app". [17](17-vscode-extension.md) is the first.

## Which apps

An app gets ThemeSpace inside it if its own plugins can show a list and run a program. It's written
the way that app's plugins are, and looks like the app: never a second program's window over it.

| App | What it is there | How it opens |
| --- | --- | --- |
| VS Code, VSCodium, Cursor | Extension with the panel | Side bar ([17](17-vscode-extension.md)) |
| Obsidian | Plugin, a list in the side bar | Its icon, or "ThemeSpace: Themes" in the command palette |
| Neovim | Lua plugin, a floating window | `:ThemeSpace` |
| Vim | Script, a popup | `:ThemeSpace` |
| Sublime Text | Plugin, its own quick panel | "ThemeSpace: Themes" in the command palette |
| micro | Lua plugin, a pane | `themespace` on its command line |
| Yazi | Lua plugin, a list over the files | A key |
| Claude Code | Plugin, a pane | `/themespace` |
| OpenCode | Plugin, its own dialog | `/themespace`, or its command list |
| kitty | A kitten | A key, or its command palette |
| WezTerm | Its own selector | "ThemeSpace" in its command palette |
| Zellij | Plugin, a floating pane | A key |
| tmux | Its own menu | `:themespace` |
| Lazygit | Its own menu | A key |
| Rofi | A mode of its own | `rofi -show themespace` |

The rest take nothing like it, and keep the theme file: Ghostty, Alacritty, foot, Konsole, GNOME
Terminal, Warp, Zed (its extensions can't show anything), Vesktop (its plugins are built into it),
Helix, SmartGit, GitComet, GNOME Text Editor, gedit (since version 50 it runs only
compiled plugins, and one made for another version could take it down), bat, btop, cava, Starship, eza, GitUI, lazydocker and
k9s (its plugins only run a program).

## On its own, and with the hub

Each has [its own repository](https://github.com/themespace-app), which says how to install it.

From 2026-12-28: "the plugin is compatible with the hub but also should work fully standalone. Like
the VS Code one … imagine VS Code, but it uses ThemeSpace for the theme management". So a plugin
needs nothing else installed, and somebody who never heard of the hub can use it.

| | On its own | With the hub |
| --- | --- | --- |
| Themes | The ones ThemeSpace ships, inside the plugin | Those, and the person's own from the hub |
| A pick changes | This app | The app's whole group |
| It's kept | In the plugin's own file | By the hub |

- **It asks the hub each time it opens**, and nobody has to choose. The hub leaves the path of its
  program in `$XDG_DATA_HOME/themespace/program`. The plugin runs that one's `pick --app <app> --json`.
  If there's no such file or program, or it ends with 3 because the app isn't in the hub, the plugin
  works on its own. Any other failure is shown.
- **Themes the app already has are in the list too**, where the app can say which those are: the ones
  someone installed after what's worn now, and those the app came with after ours. Each looks like the others, with its colors, where those can be read without putting it on.
  Picking one changes only this app, as ThemeSpace doesn't know its colors well enough for others.
- **Installing it changes nothing.** The first pick does. "My own settings", last in the list once
  something was picked, forgets the pick.
- **OpenCode doesn't say which themes it came with**, so a row at the end opens its own list.
- **An open Claude Code keeps the custom theme it started with**, so the first pick shows in the next
  session, and the plugin says so. Later picks show at once.
- **The hub's own theme file is never in the list**, as it's what the hub wrote and not a theme someone put there.
- **The newest choice wins.** A pick made in the app on its own stays until the hub gives the app a
  theme after it.

## The list

From 2026-12-31 and 2027-01-01: "plugins should work online as well", and "make it have like the different
tabs … like how we've made it in the hub and like the import and all of that". So the list in an app is the
hub's quick list, as far as that app can draw it. Apps that only have a menu get the tabs as its first rows.

| Tab | Has |
| --- | --- |
| All | Everything in the list. What's worn is first, then favorites, then the person's own |
| Favorites | What they starred |
| Mine | What they imported or made, and themes they had already installed in the app |
| Official | The themes that come with ThemeSpace, whoever made them |
| Community | What people publish on ThemeSpace, the newest first. The only tab that goes online |
| Collections | The same as the hub's. One opens to its themes |

- **Search** is for the tab it's used in, and stays when another tab is opened. In Community it asks
  ThemeSpace, by a theme's or an author's name.
- **Import** takes a theme's code or its link, or several. They're in Mine from then on, also without
  internet, until they're removed.
- **A favorite from Community is kept too**, with its colors.
- **With the hub, these are the hub's**: its favorites, its own themes and its collections. A star or an import
  made in the app is the hub's as well, open or not. The hub asks ThemeSpace, so a person who signed in there
  can import their own private themes. On its own, a plugin opens only what anyone can.
- **Nothing is sent until someone opens Community or imports**, and then only what they typed. Without internet
  it says so, and everything else works.
- **What comes back is never trusted.** An ID is letters, digits and dashes, a name has no control characters, and a
  color is six hexadecimal digits. Anything else is left out, before any of it reaches a file or a
  command.
- ThemeSpace's server works out the colors, with the same `core` that wrote the plugin's own themes, as
  `GET /api/plugins/<app>/themes?q=`: the file the plugin carries, with the themes found in it. The
  ID of a person's theme is its code, as anyone may call one `nord`. Community leaves out what the plugin
  carries, which Official has. A plugin finds colors by their names there,
  so one from before a change still can.
- **An app has In use only where it's the hub's.** In an app, what's worn is the first of All.

### How it looks and works, in every app

An app draws it with its own list, menu or window. Within that:

- The tabs are in the hub's order and with its names. The open one is filled, not only bolder.
- What's worn has a dot, a favorite a star. The list says how many themes it has, such as `12 of 661`.
- **Where someone can type**, typing searches at once, as in the hub, and Tab and Shift+Tab go through the
  tabs. Ctrl+F stars, Ctrl+O imports, Ctrl+X takes one out of Mine, Ctrl+L goes between light, dark and both,
  and Escape goes a step back and then closes. Neovim keeps its own way, with plain keys and `/`.
- **Where there's only a menu**, the first menu is the tabs, with a row for Import, and each opens its themes.
  In it, the first rows go back and search. A favorite is made in the app's own way if it has one. If it
  has none, the row that's worn can be starred from the first menu.
- The keys that work are named at the foot, the one for tabs too.

### What a plugin and the hub say to each other

A plugin asks the hub with `themespace pick --app <app>`. On its own, its own part answers the same questions
in the same words, so the list is made once.

| Asked with | Does |
| --- | --- |
| `--json` or `--lines` | Gives every theme that's here |
| `--online [words]`, with one of those | Gives what people publish with these words, or the newest |
| `--star <theme>` | Makes it a favorite, or not one any more. One from online is kept |
| `--import <codes or links>`, with `--json` or `--lines` | Puts them in Mine, and gives them |
| `--tab <name>`, with `--json` or `--lines` | Gives only one tab's, or a collection's, by its name |
| `--tabs` | Gives the names of those, a line each, for a menu that can only go one step |
| `<theme> [--mode light or dark]` | Puts it on. A code works too |

`--json` has each theme's `official` and `mine`, and then `favorites` and `collections` by ID. `--lines` is for
languages that can't read JSON, in columns with a tab between them:

- The first line: what's worn in light, in dark, the other apps it changes, and the collections' names in the
  hub's order with `|` between them.
- Then a theme each: ID, name, `light`, `dark` or `both`, page, text and accent color, what it is, and its
  collections with `|` between them. What it is has an `o` for official, an `m` for mine and an `f` for
  favorite. Lazygit has no first line, as it would be a theme there.

New columns are only ever added at the end, and a plugin does without one that's missing: someone can have a
newer plugin than hub. A favorite's order isn't in `--lines`, so they're in the order of the list.

A plugin's own `themes.tsv` has the colors' names and then the collections' names on its first line, and a
theme each: ID, name, light half, dark half, radius and collections. A color that's mixed is named after
what it's mixed from, so that a table from another day still fits.

### What proves it

Each plugin's check has a pretend ThemeSpace on this computer and nothing else: it's told where that is, and
fails if anything else is asked. It has a theme whose ID, name and colors try to get out of the place they're put
in, and that one is left out or harmless.

## What each does

- It lists every theme, those worn now first, and finds one by typing where the app can. Each has its
  colors beside it, except where the app's own list can't show any: micro, Lazygit and OpenCode. Sublime
  Text shows those of the chosen one.
- With the hub it says which other apps change too. Lazygit's title can only say it's for the whole
  group.
- **With the hub, a pick is for the whole group, at once, and nobody is asked**, as in VS Code. The
  hub says so, with **Undo**, if it's open.
- **It works while the hub is closed.** The apps in the group still change, and the hub knows when it
  opens.
- A theme with only a light or a dark version is for that mode, and the other mode stays.
- Leaving the list changes nothing.

## Rules

- **`core` owns the colors.** What a plugin carries is written by `core`'s `scripts/plugin.ts`, from
  the exporters the website uses. No plugin works out a color or a file format itself, and its checks
  write those files again and compare.
- **The part the hub installs is one of the repository's own files, unchanged.** It has the list and
  asks the hub. What only the plugin on its own needs is beside it, and the hub doesn't bring that.
- **Someone can have both.** The app then loads one of them. Where it would load both, or they'd be in
  the same place, the hub leaves its own out: micro, Yazi, Rofi, Sublime Text, OpenCode and Claude Code.
  It never takes out what someone installed.
- **Lazygit's is only a part of its settings**, so the hub writes that itself, with its program's path.
- The hub writes the plugin with the app's first theme and takes it out when the app leaves the hub.
  It says so before **Add**.
- It never takes a key someone already uses. Where an app has a command line or palette, there's no
  key at all.
- Obsidian runs no plugin until someone allows it, once for each vault. The hub says so before
  **Add**, and never allows it for them. Until then the theme file does the work.
- It contacts ThemeSpace only for a search online, and takes no file watcher. micro doesn't look at its colors again by itself, so
  its plugin asks once a second whether they changed.
- `themespace apply` alone still only writes themes.
- A plugin that can't start never keeps the app from starting.

## What proves it

`bench/plugins.py` opens the real app in a home of its own, opens ThemeSpace the
way a person would, picks a theme, and looks whether the app and another one in its group changed.
Then it takes the app off the hub and compares every settings file with what was there.

Each plugin's own repository has a check that installs it as its README says, in the real app, in a
home with no hub: it picks one of ours and one the app had, starts the app again, and goes back to
the person's own settings.
