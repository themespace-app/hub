//! Tools in a terminal that read a theme again while they're open, once they wear one,
//! and some that don't.
use std::path::{Path, PathBuf};

use themespace::{Appearance, Colors, Error, Mode, Theme, slugify};
use toml_edit::value;

use super::{
    Change, Plan, darkest, lacks, single,
    terminals::{in_sections, toml},
    tools::{in_place_of, is_scheme, under},
    version,
};
use crate::{
    files::{self, Json, map, mode_name},
    jsonc,
    system::{System, read},
    templates,
};

/// What a file is called when an open app only watches the one it wears.
const ALWAYS: &str = "themespace";

/// The colors for one appearance, or for the only one in use.
fn colors(theme: &Theme, mode: Mode, asked: Appearance) -> Result<Colors, Error> {
    let mode = single(mode).unwrap_or(asked);
    theme.colors(mode).ok_or_else(|| lacks(theme, mode))
}

fn dark_colors(theme: &Theme, mode: Mode) -> Result<Colors, Error> {
    colors(theme, mode, darkest(theme, mode)?)
}

fn cant(path: &Path) -> Error {
    let path = path.display();
    Error(format!(
        "{path} is written in a way it can't change, so it was left alone."
    ))
}

fn plan(theme: &Theme, files: Vec<(PathBuf, String)>, settings: (PathBuf, String)) -> Plan {
    let mut changes: Vec<_> = files
        .into_iter()
        .map(|(path, content)| Change {
            path,
            content,
            why: format!("Add the {} theme", theme.name),
        })
        .collect();
    changes.push(Change {
        path: settings.0,
        content: settings.1,
        why: format!("Set its theme to {}", theme.name),
    });
    Plan {
        changes,
        ..Plan::default()
    }
}

/// Its name on one line, in a comment.
fn titled(theme: &Theme) -> String {
    theme.name.replace(char::is_control, " ")
}

pub fn claude_file(s: &System) -> PathBuf {
    s.home.join(".claude/settings.json")
}

pub fn claude(s: &System, theme: &Theme, mode: Mode, _: &Path) -> Result<Plan, Error> {
    let shown = darkest(theme, mode)?;
    colors(theme, mode, shown)?;
    let file = templates::file("claude", theme, shown).content;
    let path = claude_file(s);
    let text = read(&path)?.unwrap_or_default();
    let named = Json::from(format!("custom:{ALWAYS}"));
    let folder = s.home.join(".claude/themes");
    Ok(plan(
        theme,
        vec![(folder.join(format!("{ALWAYS}.json")), file)],
        (path, jsonc::set(&text, &[("theme", named)])?),
    ))
}

pub fn opencode_file(s: &System) -> PathBuf {
    let [new, old] = ["cli.json", "tui.json"].map(|name| s.config.join("opencode").join(name));
    let is_old = old.exists() && !new.exists();
    if is_old { old } else { new }
}

/// In the older of its two formats, which has a color for each thing. The newer wants
/// nine steps of every hue.
pub fn opencode(s: &System, theme: &Theme, mode: Mode, _: &Path) -> Result<Plan, Error> {
    let version = version(s, "opencode");
    if version.is_some_and(|version| version < (1, 2)) {
        return Err(Error("It takes themes from version 1.2 on.".to_owned()));
    }
    let is_old = version.is_some_and(|version| version < (2, 0));
    for asked in [Appearance::Light, Appearance::Dark] {
        colors(theme, mode, asked)?;
    }
    let file = templates::files("opencode", theme, mode).swap_remove(0);
    let folder = s.config.join("opencode");
    let path = folder.join(if is_old { "tui.json" } else { "cli.json" });
    let text = read(&path)?.unwrap_or_default();
    let slug = slugify(&theme.name);
    let shown = single(mode).map_or("system", mode_name);
    let chosen = match is_old {
        // It always asks the terminal.
        true => slug.clone().into(),
        false => map! { "name": slug.clone(), "mode": shown },
    };
    Ok(plan(
        theme,
        vec![(
            folder.join("themes").join(format!("{slug}.json")),
            file.content,
        )],
        (path, jsonc::set(&text, &[("theme", chosen)])?),
    ))
}

pub fn yazi(s: &System, theme: &Theme, mode: Mode, _: &Path) -> Result<Plan, Error> {
    let folder = s.config.join("yazi");
    let slug = slugify(&theme.name);
    let mut made = Vec::new();
    let mut settings = toml(&folder.join("theme.toml"))?;
    for asked in [Appearance::Light, Appearance::Dark] {
        let shown = single(mode).unwrap_or(asked);
        let name = format!("{slug}-{}", mode_name(shown));
        settings["flavor"][mode_name(asked)] = value(&*name);
        if shown == asked {
            let c = colors(theme, mode, shown)?;
            let flavor = folder.join("flavors").join(format!("{name}.yazi"));
            made.push((
                flavor.join("flavor.toml"),
                templates::file("yazi", theme, shown).content,
            ));
            // For the code it previews.
            let code = files::bat(theme, shown, &c).content;
            made.push((flavor.join("tmtheme.xml"), code));
        }
    }
    if let Some(flavor) = settings["flavor"].as_inline_table_mut() {
        flavor.fmt();
    }
    let settings = (folder.join("theme.toml"), settings.to_string());
    Ok(plan(theme, made, settings))
}

/// `reactive` is its own setting for reading its skin again when that changes.
pub fn k9s(s: &System, theme: &Theme, mode: Mode, _: &Path) -> Result<Plan, Error> {
    let c = dark_colors(theme, mode)?;
    let folder = s.config.join("k9s");
    let path = folder.join("config.yaml");
    let text = read(&path)?.unwrap_or_default();
    let ours = format!("  ui:\n    skin: \"{ALWAYS}\"\n    reactive: true\n");
    let keys = ["skin", "reactive"];
    let settings = under(&text, &["k9s", "ui"], &keys, &ours).ok_or_else(|| cant(&path))?;
    let skin = folder.join("skins").join(format!("{ALWAYS}.yaml"));
    Ok(plan(theme, vec![(skin, k9s_skin(&c))], (path, settings)))
}

fn k9s_skin(c: &Colors) -> String {
    let Colors {
        background,
        foreground,
        surface,
        muted,
        accent,
        accent_fill,
        accent_foreground,
        border,
        focus,
        selection,
        success,
        warning,
        error,
        info,
        ..
    } = c;
    let special = c.ansi[5];
    format!(
        r#"k9s:
  body:
    fgColor: "{foreground}"
    bgColor: "{background}"
    logoColor: "{accent}"
  prompt:
    fgColor: "{foreground}"
    bgColor: "{background}"
    suggestColor: "{muted}"
  info:
    fgColor: "{accent}"
    sectionColor: "{foreground}"
  dialog:
    fgColor: "{foreground}"
    bgColor: "{surface}"
    buttonFgColor: "{foreground}"
    buttonBgColor: "{border}"
    buttonFocusFgColor: "{accent_foreground}"
    buttonFocusBgColor: "{accent_fill}"
    labelFgColor: "{muted}"
    fieldFgColor: "{foreground}"
  frame:
    border:
      fgColor: "{border}"
      focusColor: "{focus}"
    menu:
      fgColor: "{foreground}"
      keyColor: "{accent}"
      numKeyColor: "{special}"
    crumbs:
      fgColor: "{accent_foreground}"
      bgColor: "{accent_fill}"
      activeColor: "{info}"
    status:
      newColor: "{info}"
      modifyColor: "{warning}"
      addColor: "{success}"
      errorColor: "{error}"
      highlightColor: "{accent}"
      killColor: "{muted}"
      completedColor: "{muted}"
    title:
      fgColor: "{foreground}"
      bgColor: "{background}"
      highlightColor: "{accent}"
      counterColor: "{info}"
      filterColor: "{special}"
  views:
    charts:
      bgColor: "{background}"
      defaultDialColors: ["{accent}", "{error}"]
      defaultChartColors: ["{accent}", "{error}"]
    table:
      fgColor: "{foreground}"
      bgColor: "{background}"
      cursorFgColor: "{foreground}"
      cursorBgColor: "{selection}"
      header:
        fgColor: "{muted}"
        bgColor: "{background}"
        sorterColor: "{accent}"
    xray:
      fgColor: "{foreground}"
      bgColor: "{background}"
      cursorColor: "{selection}"
      graphicColor: "{accent}"
    yaml:
      keyColor: "{accent}"
      colonColor: "{muted}"
      valueColor: "{foreground}"
    logs:
      fgColor: "{foreground}"
      bgColor: "{background}"
      indicator:
        fgColor: "{foreground}"
        bgColor: "{surface}"
        toggleOnColor: "{success}"
        toggleOffColor: "{muted}"
"#
    )
}

pub fn micro(s: &System, theme: &Theme, mode: Mode, _: &Path) -> Result<Plan, Error> {
    let shown = single(mode).unwrap_or(darkest(theme, mode)?);
    colors(theme, mode, shown)?;
    let folder = s.config.join("micro");
    let path = folder.join("settings.json");
    let slug = slugify(&theme.name);
    let text = read(&path)?.unwrap_or_default();
    let settings = jsonc::set(&text, &[("colorscheme", slug.clone().into())])?;
    let file = folder.join("colorschemes").join(format!("{slug}.micro"));
    let named = templates::file("micro", theme, shown).content;
    Ok(plan(theme, vec![(file, named)], (path, settings)))
}

pub fn vim_file(s: &System) -> PathBuf {
    let usual = s.home.join(".vimrc");
    let places = [
        usual.clone(),
        s.home.join(".vim/vimrc"),
        s.config.join("vim/vimrc"),
    ];
    places.into_iter().find(|p| p.exists()).unwrap_or(usual)
}

/// It asks the terminal whether it's light or dark, and reads its colors again then.
pub fn vim(s: &System, theme: &Theme, mode: Mode, _: &Path) -> Result<Plan, Error> {
    let path = vim_file(s);
    // It only looks beside the settings it found.
    let folder = match path.starts_with(s.config.join("vim")) {
        true => s.config.join("vim"),
        false => s.home.join(".vim"),
    };
    for asked in [Appearance::Light, Appearance::Dark] {
        colors(theme, mode, asked)?;
    }
    let content = templates::files("vim", theme, mode).swap_remove(0).content;
    // With no settings, it reads these by itself.
    let own = || "source $VIMRUNTIME/defaults.vim\n".to_owned();
    let text = read(&path)?.unwrap_or_else(own);
    let comment = match text.trim_start().starts_with("vim9script") {
        true => "#",
        false => "\"",
    };
    let line = format!("colorscheme {ALWAYS} {comment} ThemeSpace");
    let settings = in_place_of(&text, is_scheme, &line);
    let file = folder.join("colors").join(format!("{ALWAYS}.vim"));
    Ok(plan(theme, vec![(file, content)], (path, settings)))
}

pub fn lazydocker(s: &System, theme: &Theme, mode: Mode, _: &Path) -> Result<Plan, Error> {
    let c = dark_colors(theme, mode)?;
    let path = s.config.join("lazydocker/config.yml");
    let text = read(&path)?.unwrap_or_default();
    let ours = format!(
        "  theme:\n    activeBorderColor:\n      - \"{}\"\n      - bold\n    inactiveBorderColor:\n      - \"{}\"\n    selectedLineBgColor:\n      - \"{}\"\n    optionsTextColor:\n      - \"{}\"\n",
        c.accent, c.muted, c.selection, c.accent,
    );
    let settings = under(&text, &["gui"], &["theme"], &ours).ok_or_else(|| cant(&path))?;
    Ok(plan(theme, Vec::new(), (path, settings)))
}

/// All in its settings: older ones don't know theme files.
pub fn cava(s: &System, theme: &Theme, mode: Mode, _: &Path) -> Result<Plan, Error> {
    let c = dark_colors(theme, mode)?;
    let path = s.config.join("cava/config");
    let text = read(&path)?.unwrap_or_default();
    let steps = [
        c.accent,
        c.accent.mix(c.accent2, 0.5),
        c.accent2,
        c.accent2.mix(c.accent3, 0.5),
        c.accent3,
    ];
    let steps = steps.iter().enumerate();
    let steps: String = steps
        .map(|(i, color)| format!("gradient_color_{} = '{color}'\n", i + 1))
        .collect();
    let ours = format!(
        "[color]\nbackground = '{}'\nforeground = '{}'\ngradient = 1\ngradient_count = 5\n{steps}",
        c.background, c.accent,
    );
    let settings = in_sections(&text, &["color"], &ours);
    Ok(plan(theme, Vec::new(), (path, settings)))
}

/// Both files are its own: what it had is kept, but for how it shows the end of a line.
pub fn gitui(s: &System, theme: &Theme, mode: Mode, _: &Path) -> Result<Plan, Error> {
    let shown = darkest(theme, mode)?;
    let c = colors(theme, mode, shown)?;
    let folder = s.config.join("gitui");
    let path = folder.join("theme.ron");
    let text = read(&path)?.unwrap_or_default();
    let own = text.lines().map(str::trim);
    let own = own.filter(|line| line.starts_with("line_break:") && line.ends_with("),"));
    let own: String = own.map(|line| format!("    {line}\n")).collect();
    let all = [
        ("selected_tab", c.accent),
        ("command_fg", c.foreground),
        ("selection_bg", c.selection),
        ("selection_fg", c.selection_foreground),
        ("cmdbar_bg", c.elevated),
        ("disabled_fg", c.muted),
        ("diff_line_add", c.success),
        ("diff_line_delete", c.error),
        ("diff_file_added", c.success),
        ("diff_file_removed", c.error),
        ("diff_file_moved", c.accent2),
        ("diff_file_modified", c.warning),
        ("commit_hash", c.accent2),
        ("commit_time", c.info),
        ("commit_author", c.success),
        ("danger_fg", c.error),
        ("push_gauge_bg", c.accent_fill),
        ("push_gauge_fg", c.accent_foreground),
        ("tag_fg", c.accent3),
        ("branch_fg", c.warning),
        ("block_title_focused", c.accent),
    ];
    let all = all.map(|(name, color)| format!("    {name}: Some(\"{color}\"),\n"));
    let settings = format!(
        "(\n{own}{}    syntax: Some(\"{ALWAYS}\"),\n)\n",
        all.concat()
    );
    let syntax = files::bat(theme, shown, &c).content;
    Ok(plan(
        theme,
        vec![(folder.join(format!("{ALWAYS}.tmTheme")), syntax)],
        (path, settings),
    ))
}

pub fn eza_file(s: &System) -> PathBuf {
    s.config.join("eza/theme.yml")
}

/// The whole file is its theme.
pub fn eza(s: &System, theme: &Theme, mode: Mode, _: &Path) -> Result<Plan, Error> {
    let c = dark_colors(theme, mode)?;
    let groups: [(&str, &[(&str, themespace::Color)]); 9] = [
        (
            "filekinds",
            &[
                ("normal", c.foreground),
                ("directory", c.accent),
                ("symlink", c.info),
                ("pipe", c.muted),
                ("block_device", c.warning),
                ("char_device", c.warning),
                ("socket", c.muted),
                ("special", c.accent3),
                ("executable", c.success),
                ("mount_point", c.accent2),
            ],
        ),
        (
            "perms",
            &[
                ("user_read", c.foreground),
                ("user_write", c.warning),
                ("user_execute_file", c.success),
                ("user_execute_other", c.success),
                ("group_read", c.foreground),
                ("group_write", c.warning),
                ("group_execute", c.success),
                ("other_read", c.foreground),
                ("other_write", c.warning),
                ("other_execute", c.success),
                ("special_user_file", c.accent3),
                ("special_other", c.muted),
                ("attribute", c.muted),
            ],
        ),
        (
            "size",
            &[
                ("major", c.syntax_number),
                ("minor", c.syntax_number),
                ("number_byte", c.foreground),
                ("number_kilo", c.foreground),
                ("number_mega", c.syntax_number),
                ("number_giga", c.warning),
                ("number_huge", c.error),
                ("unit_byte", c.muted),
                ("unit_kilo", c.muted),
                ("unit_mega", c.syntax_number),
                ("unit_giga", c.warning),
                ("unit_huge", c.error),
            ],
        ),
        (
            "users",
            &[
                ("user_you", c.foreground),
                ("user_root", c.error),
                ("user_other", c.accent3),
                ("group_yours", c.foreground),
                ("group_other", c.muted),
                ("group_root", c.error),
            ],
        ),
        (
            "links",
            &[("normal", c.muted), ("multi_link_file", c.warning)],
        ),
        (
            "git",
            &[
                ("new", c.success),
                ("modified", c.warning),
                ("deleted", c.error),
                ("renamed", c.info),
                ("typechange", c.accent2),
                ("ignored", c.muted),
                ("conflicted", c.error),
            ],
        ),
        (
            "git_repo",
            &[
                ("branch_main", c.foreground),
                ("branch_other", c.accent2),
                ("git_clean", c.success),
                ("git_dirty", c.warning),
            ],
        ),
        (
            "security_context",
            &[
                ("colon", c.muted),
                ("user", c.foreground),
                ("role", c.accent2),
                ("typ", c.muted),
                ("range", c.accent2),
            ],
        ),
        (
            "file_type",
            &[
                ("image", c.accent3),
                ("video", c.accent3),
                ("music", c.accent2),
                ("lossless", c.accent2),
                ("crypto", c.warning),
                ("document", c.foreground),
                ("compressed", c.error),
                ("temp", c.muted),
                ("compiled", c.muted),
                ("build", c.warning),
                ("source", c.syntax_function),
            ],
        ),
    ];
    let alone = [
        ("punctuation", c.muted),
        ("date", c.info),
        ("inode", c.muted),
        ("blocks", c.muted),
        ("header", c.foreground),
        ("octal", c.muted),
        ("flags", c.muted),
        ("symlink_path", c.info),
        ("control_char", c.error),
        ("broken_symlink", c.error),
        ("broken_path_overlay", c.muted),
    ];
    let line = |(name, color): &(&str, themespace::Color)| {
        // The terminal's own, which shows on whatever it's behind.
        let color = match *color == c.foreground {
            true => "Default".to_owned(),
            false => format!("\"{color}\""),
        };
        format!("{name}: {{ foreground: {color} }}\n")
    };
    let mut text = format!("# {}\ncolourful: true\n", titled(theme));
    for (name, all) in groups {
        text += &format!("{name}:\n");
        text.extend(all.iter().map(|one| format!("  {}", line(one))));
    }
    text.extend(alone.iter().map(line));
    Ok(plan(theme, Vec::new(), (eza_file(s), text)))
}

// Their computer is a pretend Linux one.
#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn only_the_skin_under_k9s_ui_changes() {
        let set = |text: &str| {
            let ours = "  ui:\n    skin: a\n";
            under(text, &["k9s", "ui"], &["skin"], ours)
        };
        assert_eq!(set("").unwrap(), "k9s:\n  ui:\n    skin: a\n");
        let own = "k9s:\n  refreshRate: 2\n  ui:\n    logoless: true\n    skin: mine\n  thresholds:\n    cpu:\n      skin: 1\n";
        let now = "k9s:\n  refreshRate: 2\n  ui:\n    skin: a\n    logoless: true\n  thresholds:\n    cpu:\n      skin: 1\n";
        assert_eq!(set(own).unwrap(), now);
        assert_eq!(set(now).unwrap(), now);
        // As someone else would write it.
        let own = "k9s:\n    ui:\n        # mine\n        skin: b\n";
        let now = "k9s:\n    ui:\n        skin: a\n        # mine\n";
        assert_eq!(set(own).unwrap(), now);
        assert_eq!(
            set("k9s:\n  a: 1\n").unwrap(),
            "k9s:\n  a: 1\n  ui:\n    skin: a\n"
        );
        assert!(set("k9s: { ui: {} }\n").is_none());
        assert!(set("k9s:\n  ui: { skin: b }\n").is_none());
    }

    #[test]
    fn a_vim_with_settings_of_its_own_keeps_its_place_and_style() {
        let folder = tempfile::tempdir().unwrap();
        let s = crate::follow::tests::computer(folder.path(), &[]);
        let theme = &Theme::all()[0];
        let plan = |s: &System| vim(s, theme, Mode::Dark, Path::new("")).unwrap().changes;
        // Its defaults would go with the first settings file.
        assert!(
            plan(&s)[1]
                .content
                .starts_with("source $VIMRUNTIME/defaults.vim\ncolorscheme")
        );
        let own = s.config.join("vim/vimrc");
        crate::system::write(&own, "vim9script\nset number\n").unwrap();
        let [colors, settings] = &plan(&s)[..] else {
            panic!("it's two files");
        };
        assert_eq!(colors.path, s.config.join("vim/colors/themespace.vim"));
        assert_eq!(
            (&settings.path, &*settings.content),
            (
                &own,
                "vim9script\nset number\ncolorscheme themespace # ThemeSpace\n"
            )
        );
    }
}
