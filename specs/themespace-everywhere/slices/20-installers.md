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

## Order

1. Linux packages (built, and the AppImage's window opened)
2. The tests run on macOS and Windows, but for those with a pretend Linux computer
3. The hub opens on macOS and Windows. What's Linux's own now:
   - the shared folder (`Hub::folder` in core)
   - which apps are open, and closing them (`/proc`)
   - whether the computer is in light mode (the desktop portal)
   - each app's settings folder there, and which of the apps exist there at all
4. A workflow that builds every package, and tries each where it was built
5. Release, and the website's download

## Verify

- Each package is installed on its own system, opens, themes one real app and takes it back.
- An app that isn't on a system isn't offered there.

## To find out first

- What someone sees when a program isn't signed: macOS refuses it until they allow it in
  Settings, and Windows warns. Signing costs money, so it's the owner's choice.
