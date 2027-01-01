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
  ID of a person's theme is its code, as anyone may call one `nord`. ThemeSpace's own keep theirs, so one
  the plugin carries isn't there twice. A plugin finds colors by their names there,
  so one from before a change still can.
- The hub's are `themespace pick --app <app> --online [words] --json`, or `--lines`, and `--star <theme>` and
  `--import <code>`. `themespace pick <code>` puts one on.

Neovim has it. The others get it once the owner has seen that one, and so do the hub, the website and the
panels for Official and Community.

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
