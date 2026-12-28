<a href="https://themespace.app"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/hub-dark.svg"><img src="docs/readme/hub-light.svg" width="100%" alt="ThemeSpace hub: one theme for all your apps"></picture></a>

<p>
  <a href="LICENSE"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/license-dark.svg"><img src="docs/readme/license-light.svg" height="22" alt="license: MIT"></picture></a>
  <a href="https://themespace.app/explore"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/readme/themes-dark.svg"><img src="docs/readme/themes-light.svg" height="22" alt="themes: 447"></picture></a>
</p>

Change your theme once, and every app in the group changes with it: editors, terminals, notes, Git tools and more.

- **Group your apps** by dragging one onto another. A group shares one theme for light and one for dark.
- **Pick from inside an app too.** The hub adds ThemeSpace to the apps whose plugins can show it.
- **Take it back.** Every change can be undone, and your settings files come back as they were.

It asks before it changes an app for the first time, and only contacts themespace.app for what you open there.

## Install it

There's no download yet, and it has been tried on Linux only. You need Rust.

```sh
cargo install --git https://github.com/themespace-app/hub themespace-cli
themespace
```

The same program works from a terminal: `themespace apply nord --app ghostty,bat`. See [the commands](cli/README.md).

## What's here

| Folder | What it is |
| --- | --- |
| [src](src/) | The hub and the `themespace` command, one program |
| [plugins](plugins/) | What it adds inside other apps, copied from [their own repositories](https://github.com/themespace-app) |
| [cli](cli/) | How the command line works, and its tests |
| [bench](bench/) | Tries themes in the real apps, each in a home of its own |
| [specs](specs/themespace-everywhere/) | What was decided, and why |

[core](https://github.com/themespace-app/core) has the theme format and the panels. It's a submodule, so clone with `--recurse-submodules`.

The VS Code extension has [its own repository](https://github.com/themespace-app/vscode). The hub carries a built copy: `scripts/vscode.py <commit>` moves it to another version.

## License

[MIT](LICENSE). App logos belong to their owners, and Inter has [its own license](fonts/OFL.txt).
