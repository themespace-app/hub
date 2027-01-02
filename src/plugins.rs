//! ThemeSpace inside other apps, each written the way that app's plugins are. The rules
//! are in `specs/themespace-everywhere/slices/18-in-every-app.md`.
use std::{
    env,
    path::{Path, PathBuf},
};

use toml_edit::{ArrayOfTables, DocumentMut, InlineTable, Item, Table, Value, value};

use crate::{
    apps::{App, Change, Plan, desktop::vaults, ended},
    system::{Os, System, read},
};

static ZELLIJ_PLUGIN: &[u8] = include_bytes!("../plugins/zellij/themespace.wasm");
/// Where that is, among the person's data.
pub const ZELLIJ_AT: &str = "themespace/plugins/zellij.wasm";
/// A number a person is unlikely to have used.
pub const ALIAS: &str = "command-alias[97]";
/// Where the part for ThemeSpace goes in a file of someone's own.
const PART: &str = "@PART@";
const KITTY_KEY: &str = "map ctrl+shift+p>t kitten themespace.py\n";
const LAZYGIT: &str = r#"  - key: "<alt+t>"
    description: ThemeSpace, for the whole group
    commandMenu:
"#;
/// One of what's in there. Its themes are the last thing it asks.
const LAZYGIT_MENU: &str = r#"      - key: "@KEY@"
        description: @NAME@
        command: '"@PROGRAM@" pick @DOES@{{.Form.Theme | quote}} --app lazygit'
        prompts:
@ASKS@          - type: menuFromCommand
            title: "@TITLE@"
            key: Theme
            command: '"@PROGRAM@" pick --lines --app lazygit @LIST@'
            filter: '^(?P<id>[^\t]+)\t(?P<name>[^\t]+)\t(both|light|dark)(\t[^\t]*){3}(\t[^\tf]*(?P<star>f?))?'
            valueFormat: "{{ .id }}"
            labelFormat: "{{ .name }}{{ if .star }}  ★{{ end }}"
"#;
/// This has no shell of its own, and the collections are after the five tabs.
const LAZYGIT_COLLECTIONS: &str = r#"          - type: menuFromCommand
            title: Collections
            key: Collection
            command: 'sh -c ''"@PROGRAM@" pick --tabs --app lazygit | tail -n +6'''
"#;
const ZELLIJ: &str = r#"    shared_except "locked" {
        bind "Alt t" {
            LaunchOrFocusPlugin "file:@PLUGIN@" {
                floating true
                move_to_focused_tab true
            }
        }
    }
"#;

/// How someone opens it there, for the apps that have one. Not on Windows, whose paths aren't
/// [`plain`], so they aren't put in there.
pub fn opens(s: &System, app: &App) -> Option<&'static str> {
    if s.os == Os::Windows {
        return None;
    }
    Some(match app.id {
        "neovim" | "vim" => "Adds :ThemeSpace, which changes the whole group.",
        "sublime" => "Adds ThemeSpace to its command palette, which changes the whole group.",
        "wezterm" => "Adds ThemeSpace to its command palette, which changes the whole group.",
        "micro" => "Adds the command themespace, which changes the whole group.",
        "yazi" => "Adds ThemeSpace on T if that's free, which changes the whole group.",
        "kitty" => "Adds ThemeSpace on Ctrl Shift P then T, which changes the whole group.",
        "zellij" => "Adds ThemeSpace on Alt T if that's free, which changes the whole group.",
        "obsidian" => {
            "Adds ThemeSpace to its side bar, which changes the whole group, once you turn on community plugins there."
        }
        "opencode" | "claude" => "Adds /themespace, which changes the whole group.",
        "tmux" => "Adds the command themespace, which changes the whole group.",
        "rofi" => "Adds rofi -show themespace, which changes the whole group.",
        "lazygit" => "Adds ThemeSpace on Alt T if that's free, which changes the whole group.",
        _ => return None,
    })
}

/// This program, for the plugins to run. Nothing if its path can't be written in all of
/// their languages.
pub fn program() -> Option<String> {
    let path = env::var_os("APPIMAGE").map(PathBuf::from);
    let path = path.or_else(|| env::current_exe().ok())?;
    let path = path.to_str()?;
    let path = path.strip_suffix(" (deleted)").unwrap_or(path);
    plain(path).then(|| path.to_owned())
}

fn plain(path: &str) -> bool {
    !path.contains(['"', '\'', '\\', '$', '`', '#', '%']) && !path.contains(char::is_control)
}

/// Whether someone put the plugin in themselves, where it would be in the way of the hub's, or
/// be there twice. The others see to that themselves.
fn is_theirs(s: &System, app: &App) -> bool {
    let has = |path: &str| s.config.join(path).exists();
    let names = |path: PathBuf, name: &str| {
        let text = read(&path).ok().flatten();
        text.is_some_and(|text| text.contains(name))
    };
    match app.id {
        "micro" => has("micro/plug/themespace/alone.lua"),
        "yazi" => has("yazi/plugins/themespace.yazi/alone.lua"),
        "rofi" => {
            s.config.join("rofi/scripts/themespace").is_symlink() || has("rofi/scripts/alone.sh")
        }
        "sublime" => {
            let packages = s.folder("sublime-text").join("Packages").read_dir();
            let mut packages = packages.into_iter().flatten().flatten();
            packages.any(|package| package.path().join("themespace_alone.py").exists())
        }
        "opencode" => names(s.config.join("opencode/cli.json"), "opencode-themespace"),
        "claude" => names(
            s.home.join(".claude/plugins/installed_plugins.json"),
            "\"themespace@",
        ),
        _ => false,
    }
}

/// Puts the plugin in with an app's theme. Each file is as it is in the plugin's own
/// repository, and finds this program itself.
pub fn add(s: &System, app: &App, plan: &mut Plan) {
    if s.os == Os::Windows {
        return;
    }
    let Some(program) = program().filter(|_| !is_theirs(s, app)) else {
        return;
    };
    let config = |path: &str| s.config.join(path);
    let files: Vec<(PathBuf, String)> = match app.id {
        "neovim" => vec![(
            config("nvim/plugin/themespace.lua"),
            include_str!("../plugins/neovim/plugin/themespace.lua").to_owned(),
        )],
        "vim" => {
            // Beside its colors, where it looks.
            let Some(folder) = plan.first().and_then(|colors| colors.parent()?.parent()) else {
                return;
            };
            vec![(
                folder.join("plugin/themespace.vim"),
                include_str!("../plugins/vim/plugin/themespace.vim").to_owned(),
            )]
        }
        "sublime" => {
            let folder = s.folder("sublime-text").join("Packages/ThemeSpace");
            vec![
                (
                    folder.join(".python-version"),
                    include_str!("../plugins/sublime/.python-version").to_owned(),
                ),
                (
                    folder.join("themespace.py"),
                    include_str!("../plugins/sublime/themespace.py").to_owned(),
                ),
                (
                    folder.join("ThemeSpace.sublime-commands"),
                    include_str!("../plugins/sublime/ThemeSpace.sublime-commands").to_owned(),
                ),
            ]
        }
        "micro" => vec![(
            config("micro/plug/themespace/themespace.lua"),
            include_str!("../plugins/micro/themespace.lua").to_owned(),
        )],
        "opencode" => vec![
            (
                config("opencode/plugins/themespace/package.json"),
                include_str!("../plugins/opencode/package.json").to_owned(),
            ),
            (
                config("opencode/plugins/themespace/tui.js"),
                include_str!("../plugins/opencode/tui.js").to_owned(),
            ),
        ],
        "tmux" => {
            let path = config("tmux/themespace.sh");
            let Some(own) = path.to_str().filter(|path| plain(path)) else {
                return;
            };
            // With the colors, which an open one reads again.
            if let Some(theme) = plan.changes.first_mut() {
                theme.content += &format!(
                    "set -s {ALIAS} 'themespace=run-shell -b \"\\\"{own}\\\" \\\"#{{client_name}}\\\"\"'\n"
                );
            }
            vec![(
                path,
                include_str!("../plugins/tmux/themespace.sh").to_owned(),
            )]
        }
        "wezterm" => {
            // From the file it asks for its colors, before that gives anything back.
            if let Some(theme) = plan.changes.first_mut() {
                theme.content = theme.content.replacen(
                    "\nreturn function(",
                    "\nrequire(\"themespace-list\")\n\nreturn function(",
                    1,
                );
            }
            let folder = (app.file)(s).parent().map(PathBuf::from);
            let list = include_str!("../plugins/wezterm/plugin/themespace-list.lua").to_owned();
            let at = folder.map(|folder| folder.join("themespace-list.lua"));
            at.map(|path| (path, list)).into_iter().collect()
        }
        "rofi" => vec![(
            config("rofi/scripts/themespace"),
            include_str!("../plugins/rofi/themespace").to_owned(),
        )],
        "kitty" => {
            let path = config("kitty/kitty.conf");
            let Ok(text) = read(&path) else {
                return;
            };
            let mut files = vec![(
                config("kitty/themespace.py"),
                include_str!("../plugins/kitty/themespace.py").to_owned(),
            )];
            let text = text.unwrap_or_default();
            if let Some(text) = with_part(&text, "#", KITTY_KEY, |rest| {
                let is_taken = rest.lines().any(|line| {
                    let line = line.trim_start().to_lowercase();
                    line.starts_with("map ") && line.contains("p>t ")
                });
                (!is_taken).then(|| ended(rest.to_owned()) + PART)
            }) {
                files.push((path, text));
            }
            files
        }
        "yazi" => {
            let path = config("yazi/keymap.toml");
            let mut files = vec![(
                config("yazi/plugins/themespace.yazi/main.lua"),
                include_str!("../plugins/yazi/main.lua").to_owned(),
            )];
            files.extend(yazi_key(&path).map(|text| (path, text)));
            files
        }
        "lazygit" => {
            let part = lazygit_menus().replace("@PROGRAM@", &program);
            if let Some(settings) = plan.changes.last_mut()
                && let Some(text) = with_part(&settings.content, "#", &part, in_lazygit)
            {
                settings.content = text;
            }
            Vec::new()
        }
        "zellij" => {
            let place = s.data[0].join(ZELLIJ_AT);
            let Some(place_name) = place.to_str().filter(|path| plain(path)) else {
                return;
            };
            let part = ZELLIJ.replace("@PLUGIN@", place_name);
            if let Some(settings) = plan.changes.last_mut()
                && let Some(text) = with_part(&settings.content, "//", &part, in_zellij)
            {
                settings.content = text;
                plan.beside = Some((place, ZELLIJ_PLUGIN));
            }
            Vec::new()
        }
        "claude" => {
            let folder = s.home.join(".claude/skills/themespace");
            vec![
                (
                    folder.join(".claude-plugin/plugin.json"),
                    include_str!("../plugins/claude/.claude-plugin/plugin.json").to_owned(),
                ),
                (
                    folder.join("hooks/hooks.json"),
                    include_str!("../plugins/claude/hooks/hooks.json").to_owned(),
                ),
                (
                    folder.join("hooks/register.tsx"),
                    include_str!("../plugins/claude/hooks/register.tsx").to_owned(),
                ),
            ]
        }
        "obsidian" => vaults(s)
            .into_iter()
            .flat_map(|vault| {
                let folder = vault.join("plugins/themespace");
                let mut files = vec![
                    (
                        folder.join("manifest.json"),
                        include_str!("../plugins/obsidian/manifest.json").to_owned(),
                    ),
                    (
                        folder.join("main.js"),
                        include_str!("../plugins/obsidian/main.js").to_owned(),
                    ),
                ];
                let on = vault.join("community-plugins.json");
                if let Some(list) = read(&on).ok().and_then(|list| obsidian_on(list.as_deref())) {
                    files.push((on, list));
                }
                files
            })
            .collect(),
        _ => Vec::new(),
    };
    let last = plan.changes.pop();
    plan.changes
        .extend(files.into_iter().map(|(path, content)| Change {
            path,
            content,
            why: "Add ThemeSpace to it".to_owned(),
        }));
    plan.changes.extend(last);
}

/// Puts a part of ours in someone's file, between two comments, in place of the last
/// one. `place` gets the rest and says where, or nothing if it can't be there.
fn with_part(
    text: &str,
    comment: &str,
    part: &str,
    place: impl Fn(&str) -> Option<String>,
) -> Option<String> {
    let [start, end] =
        ["ThemeSpace", "ThemeSpace, to here"].map(|name| format!("{comment} {name}"));
    let mut is_ours = false;
    let is_theirs = |line: &&str| {
        let line = line.trim();
        is_ours |= line == start;
        let was = is_ours;
        is_ours &= line != end;
        !was
    };
    let rest: String = text.split_inclusive('\n').filter(is_theirs).collect();
    let part = format!("{start}\n{part}{end}\n");
    place(&rest).map(|text| text.replacen(PART, &part, 1))
}

/// What Lazygit's key opens. Its menus can't go back a step, so each tab is one of its own.
fn lazygit_menus() -> String {
    let menu = |key: &str, name: &str, does: &str, asks: &str, title: &str, list: &str| {
        LAZYGIT_MENU
            .replace("@KEY@", key)
            .replace("@NAME@", name)
            .replace("@DOES@", does)
            .replace("@ASKS@", asks)
            .replace("@TITLE@", title)
            .replace("@LIST@", list)
    };
    let typed = |title: &str| {
        format!("          - type: input\n            title: {title}\n            key: Words\n")
    };
    let mut all = LAZYGIT.to_owned();
    let tabs = ["All", "Favorites", "Mine", "Official", "Community"];
    for (i, tab) in tabs.into_iter().enumerate() {
        let list = format!("--tab {tab}");
        all += &menu(&(i + 1).to_string(), tab, "", "", tab, &list);
    }
    let (asks, name) = (LAZYGIT_COLLECTIONS, "{{.Form.Collection}}");
    let list = "--tab {{.Form.Collection | quote}}";
    all += &menu("6", "Collections", "", asks, name, list);
    let asks = typed("A theme's or an author's name");
    let list = "--online -- {{.Form.Words | quote}}";
    all += &menu("/", "Search Community", "", &asks, "Community", list);
    let asks = typed("A theme's code or link, or several");
    let list = "--import -- {{.Form.Words | quote}}";
    all += &menu("i", "Import", "", &asks, "Imported", list);
    let name = "Add to Favorites or take out";
    all + &menu("f", name, "--star ", "", name, "--tab All")
}

/// Among its own commands, if they're a list in lines of their own.
fn in_lazygit(rest: &str) -> Option<String> {
    let lower = rest.to_lowercase();
    if ["<a-t>", "<alt+t>", "<alt-t>"]
        .iter()
        .any(|key| lower.contains(key))
    {
        return None;
    }
    let lines: Vec<_> = rest.split_inclusive('\n').collect();
    let named = |line: &&str| line.starts_with("customCommands:");
    let Some(at) = lines.iter().position(named) else {
        return Some(format!("{}customCommands:\n{PART}", ended(rest.to_owned())));
    };
    let after = lines[at]["customCommands:".len()..]
        .split('#')
        .next()?
        .trim();
    let (before, rest) = (lines[..at].concat(), lines[at + 1..].concat());
    if after == "[]" {
        return Some(format!("{before}customCommands:\n{PART}{rest}"));
    }
    let first = rest
        .lines()
        .find(|line| !line.trim().is_empty() && !line.trim_start().starts_with('#'));
    // All of a list are set in the same, and ours by two.
    let is_same = first.is_some_and(|line| line.starts_with("  - "));
    (after.is_empty() && is_same).then(|| format!("{before}{}{PART}{rest}", lines[at]))
}

/// In its `keybinds`, if that's open over several lines.
fn in_zellij(rest: &str) -> Option<String> {
    let used = |line: &str| !line.trim_start().starts_with("//") && line.contains("\"Alt t\"");
    if rest.lines().any(used) {
        return None;
    }
    let lines: Vec<_> = rest.split_inclusive('\n').collect();
    let named = |line: &&str| line.split_whitespace().next() == Some("keybinds");
    match lines.iter().position(named) {
        Some(at) if lines[at].trim_end().ends_with('{') => {
            Some(lines[..=at].concat() + PART + &lines[at + 1..].concat())
        }
        Some(_) => None,
        None => Some(format!("{}keybinds {{\n{PART}}}\n", ended(rest.to_owned()))),
    }
}

/// The keys of Yazi with ours, if it's free. Nothing if there's nothing to change.
fn yazi_key(path: &Path) -> Option<String> {
    const RUN: &str = "plugin themespace";
    let text = read(path).ok()?.unwrap_or_default();
    let mut keys: DocumentMut = text.parse().ok()?;
    let is_ours = |run: Option<&str>| run == Some(RUN);
    let first = |on: Option<&Value>| match on {
        Some(Value::Array(all)) => all.get(0).and_then(|one| one.as_str().map(str::to_owned)),
        on => on.and_then(|on| on.as_str().map(str::to_owned)),
    };
    for list in ["keymap", "prepend_keymap", "append_keymap"] {
        let list = keys.get("mgr").and_then(|mgr| mgr.get(list));
        let all: Vec<(Option<String>, bool)> = match list {
            Some(Item::ArrayOfTables(all)) => all
                .iter()
                .map(|one| {
                    let on = one.get("on").and_then(Item::as_value);
                    (first(on), is_ours(one.get("run").and_then(Item::as_str)))
                })
                .collect(),
            Some(Item::Value(Value::Array(all))) => all
                .iter()
                .filter_map(Value::as_inline_table)
                .map(|one| {
                    (
                        first(one.get("on")),
                        is_ours(one.get("run").and_then(Value::as_str)),
                    )
                })
                .collect(),
            _ => Vec::new(),
        };
        if all.iter().any(|(_, ours)| *ours) {
            return Some(text);
        }
        if all.iter().any(|(on, _)| on.as_deref() == Some("T")) {
            return None;
        }
    }
    let pairs = [("on", "T"), ("run", RUN), ("desc", "ThemeSpace")];
    let mgr = keys.entry("mgr").or_insert_with(|| {
        let mut table = Table::new();
        table.set_implicit(true);
        Item::Table(table)
    });
    let list = mgr
        .as_table_like_mut()?
        .entry("prepend_keymap")
        .or_insert_with(|| Item::ArrayOfTables(ArrayOfTables::new()));
    match list {
        Item::ArrayOfTables(all) => {
            let mut table = Table::new();
            for (name, text) in pairs {
                table.insert(name, value(text));
            }
            all.push(table);
        }
        Item::Value(Value::Array(all)) => {
            let mut table = InlineTable::new();
            for (name, text) in pairs {
                table.insert(name, text.into());
            }
            all.push(table);
        }
        _ => return None,
    }
    Some(keys.to_string())
}

/// The plugins a vault has on, with ours, written as Obsidian does.
fn obsidian_on(list: Option<&str>) -> Option<String> {
    let mut on: Vec<String> = serde_json::from_str(list.unwrap_or("[]")).ok()?;
    if !on.iter().any(|id| id == "themespace") {
        on.push("themespace".to_owned());
    }
    serde_json::to_string_pretty(&on).ok()
}

// Their computer is a pretend Linux one.
#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::follow::tests::computer;

    #[test]
    fn a_part_goes_in_once_and_never_over_a_key_someone_uses() {
        let own = "gui:\n  a: 1\ncustomCommands:\n  - key: x\n    command: y\nos: z\n";
        let once = with_part(own, "#", "  - ours\n", in_lazygit).unwrap();
        assert_eq!(
            once,
            "gui:\n  a: 1\ncustomCommands:\n# ThemeSpace\n  - ours\n# ThemeSpace, to here\n  - key: x\n    command: y\nos: z\n"
        );
        assert_eq!(
            with_part(&once, "#", "  - ours\n", in_lazygit).unwrap(),
            once
        );
        assert!(in_lazygit("customCommands:\n  - key: <a-t>\n").is_none());
        assert!(in_lazygit("customCommands: [{key: x}]\n").is_none());
        assert_eq!(
            in_lazygit("customCommands: []\nos: z\n").unwrap(),
            format!("customCommands:\n{PART}os: z\n")
        );
        let own = "keybinds clear-defaults=true {\n    normal {\n    }\n}\n";
        let once = with_part(own, "//", "    ours\n", in_zellij).unwrap();
        assert!(once.starts_with("keybinds clear-defaults=true {\n// ThemeSpace\n    ours\n"));
        assert_eq!(
            with_part(&once, "//", "    ours\n", in_zellij).unwrap(),
            once
        );
        assert!(in_zellij("keybinds {\n normal { bind \"Alt t\" { NewTab; } }\n}\n").is_none());
    }

    #[test]
    fn a_plugin_someone_put_in_themselves_is_left_alone() {
        for (id, path, text) in [
            ("micro", ".config/micro/plug/themespace/alone.lua", ""),
            ("yazi", ".config/yazi/plugins/themespace.yazi/alone.lua", ""),
            ("rofi", ".config/rofi/scripts/alone.sh", ""),
            (
                "sublime",
                ".config/sublime-text/Packages/mine/themespace_alone.py",
                "",
            ),
            (
                "opencode",
                ".config/opencode/cli.json",
                "{\"plugins\": [\"github:themespace-app/opencode-themespace\"]}",
            ),
            (
                "claude",
                ".claude/plugins/installed_plugins.json",
                "{\"plugins\": {\"themespace@themespace\": []}}",
            ),
        ] {
            let folder = tempfile::tempdir().unwrap();
            let s = computer(folder.path(), &[]);
            let app = crate::apps::APPS.iter().find(|app| app.id == id).unwrap();
            let added = || {
                let mut plan = Plan::default();
                add(&s, app, &mut plan);
                plan.changes.len()
            };
            assert!(added() > 0, "{id}");
            let path = s.home.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
            assert_eq!(added(), 0, "{id}");
        }
    }

    #[test]
    fn yazi_gets_its_key_beside_those_someone_has() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("keymap.toml");
        let with = |text: &str| {
            std::fs::write(&path, text).unwrap();
            yazi_key(&path)
        };
        let ours = "[[mgr.prepend_keymap]]\non = \"T\"\nrun = \"plugin themespace\"\ndesc = \"ThemeSpace\"\n";
        assert_eq!(yazi_key(&path).unwrap(), ours);
        assert_eq!(with(ours).unwrap(), ours);
        let list = "[mgr]\nprepend_keymap = [\n  { on = \"x\", run = \"y\" }, # mine\n]\n";
        let new = with(list).unwrap();
        assert!(
            new.contains("# mine") && new.contains("plugin themespace"),
            "{new}"
        );
        assert!(new.parse::<DocumentMut>().is_ok());
        for taken in ["\"T\"", "[\"T\", \"a\"]"] {
            assert!(with(&format!("[[mgr.keymap]]\non = {taken}\nrun = \"y\"\n")).is_none());
        }
        assert!(with("not toml").is_none());
    }

    #[test]
    fn a_vault_keeps_the_plugins_it_has_on() {
        let ours = "[\n  \"themespace\"\n]";
        assert_eq!(obsidian_on(None).as_deref(), Some(ours));
        assert_eq!(obsidian_on(Some(ours)).as_deref(), Some(ours));
        let with = obsidian_on(Some("[\n  \"dataview\"\n]"));
        assert_eq!(with.unwrap(), "[\n  \"dataview\",\n  \"themespace\"\n]");
        assert!(obsidian_on(Some("{}")).is_none());
    }
}
