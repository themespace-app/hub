# 20 The hub installs on Linux, macOS and Windows

**Unlocks:** a download anyone can open, and the website's hub steps without "Coming soon".

## Contract

- **One download for each system**, made by `cargo packager` from `Cargo.toml`:

| System | What | What it puts there |
|---|---|---|
| Linux | AppImage, and a .deb | The hub in the menu, and `themespace` for terminals with the .deb |
| macOS | A .dmg, one for both kinds of Mac | ThemeSpace Hub in Applications |
| Windows | An installer, for one person, without an administrator | The hub in the Start menu |

- **Two programs, one of them small.** `themespace-hub` is what a menu opens. It starts `themespace
  hub` beside it, and passes on anything it's asked, as an AppImage is a single file.
- Packages are only built on GitHub. A disk that keeps every file private makes packages
  nobody else can open.
- **Nothing is released without the owner's yes.** Until then the website says "Coming soon".

## On macOS and Windows

- **The shared folder is the same on every system**: `themespace` in `XDG_DATA_HOME`, or in
  `~/.local/share`. Every app plugin already looks there, so none needs a new version. With it,
  every app that has a ThemeSpace panel shows its hub row on those systems too.
- **Each app says which systems it's offered on** (`App::on`), and an app that says nothing of a
  system isn't offered there. One is added only after its own docs or source said where its settings
  are on that system. `System::folder` has those places, and its tests run on every system.
- **First come the apps that read their files again by themselves**, or each time they run. An
  app the hub has to signal, paint, ask or restart needs to know what's open, which comes
  after. So nothing there says "at once" and isn't.
- **An app with a window counts as here** when it's in Applications on a Mac, or in the Start menu
  on Windows, as few of those have a command.
- **A Mac app opened from Finder gets hardly any `PATH`**, so the hub adds the folders
  Homebrew, MacPorts, Cargo and people themselves use.
- **On Windows the plugins for terminals aren't put in.** They're written for a path without `\`, and
  some for a Unix shell. VS Code's panel works there. The hub doesn't promise the others.
- **The window is drawn with Metal and DirectX there**, and with OpenGL on Linux. Windows has no OpenGL
  without a graphics driver, as on a remote desktop.
- Logos come from the hub there, as there's no folder of icons to read.

## Order

1. Linux packages (built, and the AppImage's window opened)
2. The tests run on macOS and Windows, but for those with a pretend Linux computer, which
   Windows can't have
3. The hub opens on macOS and Windows. What's Linux's own now:
   - the shared folder (`Hub::folder` in core)
   - which apps are open, and closing them (`/proc`)
   - whether the computer is in light mode (the desktop portal)
   - each app's settings folder there, and which of the apps exist there at all
4. A workflow that builds every package, and tries each where it was built
5. Release, and the website's download

## Verify

`.github/workflows/packages.yml` builds the packages for every pull request, installs each on its own
system, themes real apps with it, asks those apps whether they see the theme, takes it back, and keeps
a picture of the open window.

- Each package is installed on its own system, opens, themes one real app and takes it back.
- An app that isn't on a system isn't offered there.

## To find out first

- What someone sees when a program isn't signed: macOS refuses it until they allow it in
  Settings, and Windows warns. Signing costs money, so it's the owner's choice.
