# 19 Each part in its own repository

ThemeSpace is split under [themespace-app](https://github.com/themespace-app) so that each
part can be found, downloaded and changed on its own.

| Repository | Holds |
| --- | --- |
| `core` | The theme format, its colors and exports, and the React, egui and GPUI panels |
| `themes` | The themes ThemeSpace ships, where they're from and their licenses |
| `fonts` | The fonts a theme can name, with their licenses |
| `website` | themespace.app |
| `hub`, `browser-extension`, `vscode` | One each |
| One for each app's plugin, such as `themespace.nvim` | The plugin, which works without the hub too. The hub ships its main file from a fixed commit |

## How the others use core

As a submodule at `core/`, at a fixed commit. They need its source and not a package: the
website puts the generators in every download, and Mozilla gets the Companion's source. The
website's image is also built without Git.

- `core` owns the theme format. Nobody else keeps a copy of its rules.
- A change to the format is made and tested in `core` first. Each other repository then moves
  to the new commit when its own checks pass with it.
- `core` has `themes` at `data/` and `fonts` at `typefaces/`, as submodules, so nothing that reads
  them has to know. Others clone with `--recurse-submodules`, and Actions with `submodules: recursive`.
  A new theme or font goes to its own repository first, then `core` moves to it.
- The few themes shown first are code in `core`, and the Rust crates carry a built copy of all of them,
  so apps in Rust don't need either repository.
- The website serves `core/typefaces` as `/typefaces`, through a link in `web/public`.
- Files the hub ships, or must match, are made by `core` too (`hubFiles` in
  `lib/rust-fixtures.ts`). `npm run fixtures` in the hub's `cli` writes them.
- Apps in Rust use `core` from Git. Nothing is on npm or crates.io yet.

## How the parts find each other

- The website builds the Companion people download, from the `browser-extension` commit it has as
  the submodule `extension/`. That one brings its own `core`, the commit its tests passed with.
- The hub carries a built copy of the VS Code extension, made by `scripts/vscode.py` from the
  commit in `data/vscode.json`. The hub's checks build it again and compare.
- The VS Code extension's tests with the real hub need the hub's repository beside it, or its
  place in `THEMESPACE_HUB`.
- The hub's copy of a plugin's file is made by `scripts/plugins.py`, from the commit in
  `data/plugins.json`. The hub's checks compare them.
- A plugin has no `core` submodule, since plugin managers would bring all of it. It has the commit in
  `core.txt`, and its checks write its colors again from there. What each does is in
  [18](18-in-every-app.md).
- These specs live in the hub's repository.

## Steps

- [x] `website`
- [x] `core`
- [x] `hub`, `browser-extension`, `vscode`
- [x] `themespace.nvim`
- [x] The other 14 plugins, from 2026-12-28
- [x] `themes` and `fonts`, out of `core`, from 2027-01-01

History moves with the files. The first repository stays at `hashimkarim/themespace`. Each part was cut with
`git filter-repo`, keeping its folders and moving them to the top.
