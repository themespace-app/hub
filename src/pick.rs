//! What ThemeSpace's plugins inside other apps ask: which themes there are, and to put
//! one on. It works whether the hub's window is open or not.
use std::{
    collections::{BTreeMap, BTreeSet},
    io::{self, Write},
    path::PathBuf,
    process::ExitCode,
    thread,
};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use themespace::{
    Added, Appearance, Collection, Error, Settings, Theme,
    hub::{Board, BoardApp, Hub, Pair},
    online::{self, Login, Opened},
    read_code,
};

use crate::{
    Args,
    apps::APPS,
    files::mode_name,
    follow::follow,
    print, problem, say,
    system::{self, System},
};

const BOTH: [Appearance; 2] = [Appearance::Light, Appearance::Dark];

/// The colors a plugin can show a theme with.
const SHOWN: [&str; 16] = [
    "background",
    "surface",
    "hover",
    "border",
    "foreground",
    "muted",
    "accent",
    "accentFill",
    "accentForeground",
    "selection",
    "syntaxKeyword",
    "syntaxString",
    "syntaxFunction",
    "syntaxNumber",
    "syntaxType",
    "syntaxComment",
];

/// Where one says what it did, for the hub's window to tell.
fn note(s: &System) -> PathBuf {
    s.state.join("themespace/hub/picked-in")
}

#[derive(Serialize, Deserialize)]
pub struct Note {
    pub app: String,
    /// The group, or the app on its own.
    pub item: String,
    pub pair: Pair,
}

/// What was picked in an app since this was last asked.
pub fn heard(s: &System) -> Option<Note> {
    let text = system::read(&note(s)).ok()??;
    let _ = system::remove(&note(s));
    serde_json::from_str(&text).ok()
}

/// What someone starred or imported in an app, until the hub has it too. Only the hub's
/// window writes what it keeps, so a change there and one in an app never undo each other.
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Left {
    pub starred: BTreeMap<String, bool>,
    pub added: Vec<Added>,
}

fn left_at(s: &System) -> PathBuf {
    s.state.join("themespace/hub/kept-in-apps")
}

fn left(s: &System) -> Left {
    let text = system::read(&left_at(s)).ok().flatten();
    let left = text.and_then(|text| serde_json::from_str(&text).ok());
    left.unwrap_or_default()
}

/// For the hub to take, later if it can't now.
pub fn leave(s: &System, left: &Left) -> Result<(), Error> {
    let text = serde_json::to_string(left).expect("plain JSON");
    system::write(&left_at(s), &text)
}

/// Takes what apps left since this was last asked.
pub fn take_left(s: &System) -> Option<Left> {
    system::read(&left_at(s)).ok()??;
    let left = left(s);
    let _ = system::remove(&left_at(s));
    Some(left)
}

/// The person's own themes and favorites: what the hub's window keeps, and what apps left.
pub fn own(s: &System) -> (Vec<Added>, Vec<String>) {
    #[derive(Deserialize)]
    struct Saved {
        settings: Settings,
        #[serde(default)]
        favorites: Vec<String>,
    }
    let text = system::read(&s.config.join("themespace/hub.json"));
    let saved = text.ok().flatten().and_then(|text| {
        let saved: Saved = serde_json::from_str(&text).ok()?;
        Some((saved.settings.added().to_vec(), saved.favorites))
    });
    let (mut added, mut favorites) = saved.unwrap_or_default();
    let left = left(s);
    added.extend(left.added);
    favorites.retain(|id| left.starred.get(id) != Some(&false));
    for (id, is_starred) in left.starred {
        if is_starred && !favorites.contains(&id) {
            favorites.push(id);
        }
    }
    (added, favorites)
}

/// Makes a theme a favorite, or not one any more. One from online is kept with it.
fn star(s: &System, server: &str, id: &str) -> Result<(), Error> {
    let (added, favorites) = own(s);
    let mut left = left(s);
    let is_known = Theme::all().iter().any(|theme| theme.id == id)
        || added.iter().any(|added| added.theme.id == id);
    let is_starred = !favorites.iter().any(|starred| starred == id);
    if is_starred && !is_known {
        let found = match read_code(id) {
            Some(code) => by_code(s, server, &code)?,
            None => None,
        };
        match found {
            Some(found) => left.added.push(found),
            None => return problem(format!("There's no theme called \"{id}\".")),
        }
    }
    left.starred.insert(id.to_owned(), is_starred);
    leave(s, &left)
}

/// Keeps the themes that codes or links name, and gives them.
fn import(s: &System, server: &str, text: &str) -> Result<Vec<Theme>, Error> {
    let words = text.split(|c: char| c.is_whitespace() || c == ',');
    let codes: Option<Vec<_>> = words
        .filter(|word| !word.is_empty())
        .map(|word| {
            let word = word.split(['?', '#']).next().unwrap_or_default();
            read_code(word.trim_end_matches('/').rsplit('/').next()?)
        })
        .collect();
    let Some(codes) = codes.filter(|codes| !codes.is_empty()) else {
        return problem("That isn't a theme's code or link.");
    };
    let mut left = left(s);
    let mut found = Vec::new();
    for code in codes {
        let Some(one) = by_code(s, server, &code)? else {
            return problem(format!("No theme you can open has the code {code}."));
        };
        found.push(one.theme.clone());
        if !Theme::all().iter().any(|theme| theme.id == one.theme.id) {
            left.added.retain(|added| added.theme.id != one.theme.id);
            left.added.push(one);
        }
    }
    leave(s, &left)?;
    Ok(found)
}

/// Those worn now, the person's own, and then every other. The first with an ID counts.
fn themes(s: &System, worn: Option<&Pair>) -> Vec<Theme> {
    let worn = worn.into_iter().flat_map(|pair| [&pair.dark, &pair.light]);
    let mut all: Vec<Theme> = Vec::new();
    let mut ids = BTreeSet::new();
    let every = worn
        .cloned()
        .chain(own(s).0.into_iter().map(|added| added.theme))
        .chain(Theme::all().iter().cloned());
    for theme in every {
        if ids.insert(theme.id.clone()) {
            all.push(theme);
        }
    }
    all
}

/// The themes people published with these words in them, and the one they're the code of. Each
/// has its code as its ID, since anyone may call a theme what they like.
pub fn published(s: &System, server: &str, words: &str) -> Result<Vec<Added>, Error> {
    let words = words.trim();
    let coded = match read_code(words) {
        Some(code) => by_code(s, server, &code)?,
        None => None,
    };
    let public = online::explore(server, words)?.into_iter();
    let public = public.map(|found| Added {
        theme: named_by(&found.code, found.theme),
        code: Some(found.code),
        private: found.private,
    });
    let mut ids = BTreeSet::new();
    let all = coded.into_iter().chain(public);
    Ok(all.filter(|one| ids.insert(one.theme.id.clone())).collect())
}

/// Anyone may call a theme what they like, also what a built-in one is called, so one from
/// online goes by its code. IDs are in lower case, and a code reads the same either way.
fn named_by(code: &str, mut theme: Theme) -> Theme {
    theme.id = code.to_lowercase();
    theme
}

/// The theme a code stands for. A private one opens for the person who signed in.
fn by_code(s: &System, server: &str, code: &str) -> Result<Option<Added>, Error> {
    if let Some(theme) = Theme::by_code(code) {
        return Ok(Some(Added {
            theme: theme.clone(),
            code: None,
            private: false,
        }));
    }
    let login = Login::open(&s.login_file());
    Ok(match online::by_code(server, code, login.as_ref())? {
        Opened::Theme(found) => Some(Added {
            theme: named_by(code, found.theme),
            code: Some(found.code),
            private: found.private,
        }),
        Opened::Nothing | Opened::SignInEnded => None,
    })
}

/// What a group or an app on its own has on.
struct Here<'a> {
    app: &'a BoardApp,
    item: String,
    members: Vec<&'a BoardApp>,
}

fn here<'a>(board: &'a Board, id: &str) -> Result<Here<'a>, Error> {
    let Some(app) = board.app(id).filter(|app| app.by_hub) else {
        let name = crate::apps::name_of(id);
        return problem(format!("{name} isn't in the ThemeSpace hub."));
    };
    Ok(Here {
        item: app.group.clone().unwrap_or_else(|| id.to_owned()),
        members: match &app.group {
            Some(group) => board.members(group).collect(),
            None => vec![app],
        },
        app,
    })
}

/// The pair with a theme put on: for both modes, or the one it has or someone chose.
fn with(pair: Option<&Pair>, theme: &Theme, mode: Option<Appearance>) -> Pair {
    let only = BOTH.into_iter().find(|mode| {
        let other = BOTH.into_iter().find(|other| other != mode);
        other.is_some_and(|other| theme.palette(other).is_none())
    });
    let mode = mode.or(only);
    let mut new = pair.cloned().unwrap_or_else(|| Pair {
        light: theme.clone(),
        dark: theme.clone(),
    });
    if mode != Some(Appearance::Dark) {
        new.light = theme.clone();
    }
    if mode != Some(Appearance::Light) {
        new.dark = theme.clone();
    }
    new
}

/// What it ends with when the app isn't in the hub, so its plugin works on its own.
const NOT_IN_HUB: u8 = 3;

/// Where plugins find this program.
fn address(s: &System) -> PathBuf {
    s.data[0].join("themespace/program")
}

/// Leaves this program's path for the plugins.
pub fn leave_address(s: &System) -> Result<(), Error> {
    let Some(program) = crate::plugins::program() else {
        return Ok(());
    };
    match system::read(&address(s))? {
        Some(now) if now == program => Ok(()),
        _ => system::write(&address(s), &program),
    }
}

pub fn pick(s: &System, args: &Args) -> Result<ExitCode, Error> {
    let folder = Hub::folder()
        .ok_or_else(|| Error("The hub needs a home folder, and there is none here.".to_owned()))?;
    let hub = Hub::new(&folder, "Hub");
    if let Some([id]) = args.app.as_deref()
        && let Err(error) = here(&hub.board()?, id)
    {
        let _ = writeln!(io::stderr(), "{error}");
        return Ok(ExitCode::from(NOT_IN_HUB));
    }
    leave_address(s)?;
    pick_in(s, &hub, args)?;
    Ok(ExitCode::SUCCESS)
}

pub fn pick_in(s: &System, hub: &Hub, args: &Args) -> Result<(), Error> {
    let Some([id]) = args.app.as_deref() else {
        return problem("Say which app: themespace pick nord --app neovim");
    };
    let board = hub.board()?;
    let here = here(&board, id)?;
    if args.online {
        let words = args.rest.join(" ");
        let found = published(s, args.server(), &words)?.into_iter();
        let found: Vec<_> = found.map(|one| one.theme).collect();
        list(s, &here, &found, args);
        return Ok(());
    }
    if args.import {
        let words = args.rest.join(" ");
        list(s, &here, &import(s, args.server(), &words)?, args);
        return Ok(());
    }
    if args.star {
        return star(s, args.server(), &args.rest.join(" "));
    }
    if args.tabs {
        let collections = Collection::all().iter().map(|one| one.name);
        TABS.into_iter().chain(collections).for_each(say);
        return Ok(());
    }
    let themes = themes(s, here.app.wears.as_ref());
    if let Some(tab) = &args.tab {
        list(s, &here, &in_tab(s, args.server(), themes, tab)?, args);
        return Ok(());
    }
    let Some(wanted) = args.rest.first() else {
        list(s, &here, &themes, args);
        return Ok(());
    };
    let theme = match themes.iter().find(|theme| theme.id == *wanted) {
        Some(theme) => Some(theme.clone()),
        None => match read_code(wanted) {
            Some(code) => by_code(s, args.server(), &code)?.map(|added| added.theme),
            None => None,
        },
    };
    let Some(theme) = &theme else {
        return problem(format!("There's no theme called \"{wanted}\"."));
    };
    let mode = match args.mode.as_deref() {
        None | Some("both") => None,
        Some("light") => Some(Appearance::Light),
        Some("dark") => Some(Appearance::Dark),
        Some(_) => return problem("The mode is light, dark or both."),
    };
    if let Some(mode) = mode.filter(|mode| theme.palette(*mode).is_none()) {
        return problem(format!("{} has no {} mode.", theme.name, mode_name(mode)));
    }
    let pair = with(here.app.wears.as_ref(), theme, mode);
    put_on(s, hub, &here, &pair)?;
    let names: Vec<_> = here.members.iter().map(|app| &*app.name).collect();
    match args.json {
        true => print(&json!({ "theme": pair.name(), "apps": names })),
        false => say(format!("{} on {}.", pair.name(), names.join(", "))),
    }
    Ok(())
}

fn put_on(s: &System, hub: &Hub, here: &Here, pair: &Pair) -> Result<(), Error> {
    let said = Note {
        app: here.app.program.clone(),
        item: here.item.clone(),
        pair: pair.clone(),
    };
    // First, so an open hub finds it once it hears of the change. Without it, the hub
    // only says less.
    let text = serde_json::to_string(&said).expect("plain JSON");
    let _ = system::write(&note(s), &text);
    hub.wear(&BTreeMap::from([(here.item.clone(), pair.clone())]))?;
    // An open hub does this too. Only one gets to change an app, and then the other
    // finds nothing left to do.
    let failed: Vec<_> = thread::scope(|scope| {
        let ours = here.members.iter().filter(|app| app.by_hub);
        let known = ours.filter_map(|app| APPS.iter().find(|known| known.id == app.program));
        let all: Vec<_> = known
            .map(|app| (app, scope.spawn(|| follow(s, app, Some(pair)))))
            .collect();
        let done = all.into_iter().map(|(app, one)| (app, one.join()));
        done.filter_map(|(app, one)| match one {
            Ok(Ok(())) => None,
            Ok(Err(error)) => Some(format!("{}: {error}", app.name)),
            Err(_) => Some(format!("{}: it couldn't be changed.", app.name)),
        })
        .collect()
    });
    match failed[..] {
        [] => Ok(()),
        _ => problem(failed.join("\n")),
    }
}

fn shown(theme: &Theme, mode: Appearance) -> Value {
    if theme.palette(mode).is_none() {
        return Value::Null;
    }
    let Some(colors) = theme.colors(mode) else {
        return Value::Null;
    };
    let colors = colors.iter().filter(|(name, _)| SHOWN.contains(&&**name));
    let colors = colors.map(|(name, color)| (name.to_string(), json!(color.to_string())));
    Value::Object(colors.collect::<Map<_, _>>())
}

/// For plugins in a language that can't read JSON: what's worn, and then a theme each. New
/// columns only go at the end, as a plugin can be newer or older than the hub.
fn lines(s: &System, here: &Here, themes: &[Theme]) -> Vec<String> {
    let (added, favorites) = own(s);
    let is_mine = |theme: &Theme| added.iter().any(|added| added.theme.id == theme.id);
    let is_official = |theme: &Theme| Theme::all().iter().any(|ours| ours.id == theme.id);
    let mut lines = Vec::new();
    // Lazygit would list what's worn as a theme too.
    if here.app.program != "lazygit" {
        let worn = here.app.wears.as_ref();
        let [light, dark] = [worn.map(|p| &*p.light.id), worn.map(|p| &*p.dark.id)];
        lines.push(format!(
            "{}\t{}\t{}\t{}",
            light.unwrap_or_default(),
            dark.unwrap_or_default(),
            others(here).collect::<Vec<_>>().join(", "),
            names(Collection::all().iter())
        ));
    }
    for theme in themes {
        let none = String::new;
        let colors = theme.colors(theme.default_appearance());
        let [back, front, accent] = colors.map_or([none(), none(), none()], |c| {
            [c.background, c.foreground, c.accent].map(|color| color.to_string())
        });
        let has = match BOTH.map(|mode| theme.palette(mode).is_some()) {
            [true, false] => "light",
            [false, true] => "dark",
            _ => "both",
        };
        let name = theme.name.replace(char::is_control, " ");
        let what = [
            ("o", is_official(theme) && !is_mine(theme)),
            ("m", is_mine(theme)),
            ("f", favorites.contains(&theme.id)),
        ];
        let what: String = what
            .iter()
            .filter(|(_, is)| *is)
            .map(|(what, _)| *what)
            .collect();
        let inside = Collection::all().iter();
        let inside = inside.filter(|one| !is_mine(theme) && holds(one, theme));
        lines.push(format!(
            "{}\t{name}\t{has}\t{back}\t{front}\t{accent}\t{what}\t{}",
            theme.id,
            names(inside)
        ));
    }
    lines
}

fn holds(collection: &Collection, theme: &Theme) -> bool {
    collection.themes.iter().any(|ours| ours.id == theme.id)
}

fn names<'a>(collections: impl Iterator<Item = &'a Collection>) -> String {
    let names: Vec<_> = collections.map(|one| one.name).collect();
    names.join("|")
}

/// The themes of one tab, or of a collection, by the name it's shown with.
fn in_tab(s: &System, server: &str, themes: Vec<Theme>, tab: &str) -> Result<Vec<Theme>, Error> {
    let (added, favorites) = own(s);
    let is_mine = |theme: &Theme| added.iter().any(|added| added.theme.id == theme.id);
    let collection = Collection::all().iter().find(|one| one.name == tab);
    if tab == "Community" {
        let found = published(s, server, "")?.into_iter();
        return Ok(found.map(|one| one.theme).collect());
    }
    let is_there = |theme: &Theme| match (tab, collection) {
        ("All", _) => true,
        ("Favorites", _) => favorites.contains(&theme.id),
        ("Mine", _) => is_mine(theme),
        ("Official", _) => !is_mine(theme) && Theme::all().iter().any(|ours| ours.id == theme.id),
        (_, Some(collection)) => !is_mine(theme) && holds(collection, theme),
        _ => false,
    };
    Ok(themes.into_iter().filter(is_there).collect())
}

/// What a menu with only one level starts with: the tabs, and then the collections.
const TABS: [&str; 5] = ["All", "Favorites", "Mine", "Official", "Community"];

fn list(s: &System, here: &Here, themes: &[Theme], args: &Args) {
    let worn = |mode| -> Option<&str> {
        let pair = here.app.wears.as_ref()?;
        Some(match mode {
            Appearance::Light => &pair.light.id,
            Appearance::Dark => &pair.dark.id,
        })
    };
    let [light, dark] = BOTH.map(worn);
    let (added, favorites) = own(s);
    let is_official = |theme: &Theme| Theme::all().iter().any(|ours| ours.id == theme.id);
    let is_mine = |theme: &Theme| added.iter().any(|added| added.theme.id == theme.id);
    if args.lines {
        for line in lines(s, here, themes) {
            say(line);
        }
        return;
    }
    if !args.json {
        for theme in themes {
            say(format!("{:24} {}", theme.id, theme.name));
        }
        return;
    }
    let all = themes.iter().map(|theme| {
        json!({
            "id": theme.id,
            "name": theme.name,
            "official": is_official(theme),
            "mine": is_mine(theme),
            "light": shown(theme, Appearance::Light),
            "dark": shown(theme, Appearance::Dark),
        })
    });
    let all = json!({
        "app": here.app.name,
        "others": others(here).collect::<Vec<_>>(),
        "light": light,
        "dark": dark,
        "favorites": favorites,
        "collections": collections(args),
        "themes": all.collect::<Vec<_>>(),
    });
    // On one line, as it's only for programs.
    say(all.to_string());
}

/// What's in each collection, by ID, in the order the hub shows them.
fn collections(args: &Args) -> Vec<Value> {
    // A search doesn't need them.
    let all = (!args.online && !args.import).then(Collection::all);
    let all = all.into_iter().flatten().map(|one| {
        let ids: Vec<_> = one.themes.iter().map(|theme| &theme.id).collect();
        json!({ "name": one.name, "themes": ids })
    });
    all.collect()
}

#[cfg(all(test, unix))]
pub fn lines_for(s: &System, hub: &Hub, id: &str, tab: &str) -> Vec<String> {
    let board = hub.board().unwrap();
    let here = here(&board, id).unwrap();
    let all = in_tab(s, "", themes(s, here.app.wears.as_ref()), tab).unwrap();
    lines(s, &here, &all)
}

/// The other apps a pick changes.
fn others<'a>(here: &'a Here) -> impl Iterator<Item = &'a str> {
    let others = here.members.iter();
    let others = others.filter(|app| app.program != here.app.program);
    others.map(|app| &*app.name)
}
