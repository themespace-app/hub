//! Changing a theme from the short list beside a piece.
use super::{looks::group, *};

fn open(h: &mut Harness<'_, Window>, piece: &str) {
    click(h, piece);
    click(h, "Change theme");
    assert!(says(h, "Search themes"));
}

fn typed(h: &mut Harness<'_, Window>, text: &str) {
    h.event(Event::Text(text.to_owned()));
    h.run();
}

fn press(h: &mut Harness<'_, Window>, key: Key) {
    h.key_press(key);
    h.run();
}

#[test]
fn a_theme_is_changed_without_leaving_the_board() {
    let mut desk = Desk::new(&[("Notes", "dracula"), ("Paint", "nord")]);
    let mut h = desk.open(1100.0);
    open(&mut h, "Paint, on its own");
    typed(&mut h, "gruv");
    click(&mut h, "Gruvbox");
    assert!(h.state().page == Page::Board);
    assert_eq!(desk.shows("Paint"), ["gruvbox", "gruvbox"]);
    assert_eq!(desk.wears("Paint"), "nord");
    // Still there, to try another.
    assert!(says(&h, "Search themes"));
    h.key_press_modifiers(Modifiers::COMMAND, Key::A);
    typed(&mut h, "dracula");
    click(&mut h, "Dracula, dark mode only");
    assert_eq!(desk.shows("Paint"), ["gruvbox", "dracula"]);
    // One click closes it and accepts.
    click(&mut h, "Accept both changes to Paint");
    assert!(!says(&h, "Search themes"));
    assert_eq!(desk.wears("Notes"), "dracula");
    assert!(!says(&h, "Accept"));
}

#[test]
fn it_works_with_only_the_keyboard() {
    let mut desk = Desk::new(&[("Notes", "dracula"), ("Paint", "nord")]);
    let mut h = desk.open(1100.0);
    open(&mut h, "Paint, on its own");
    // Its own theme is first, and the arrows stop at the ends.
    press(&mut h, Key::ArrowUp);
    press(&mut h, Key::ArrowDown);
    press(&mut h, Key::Enter);
    let first = desk.shows("Paint");
    assert_ne!(first, ["nord", "nord"]);
    assert!(!says(&h, "Search themes"));
    // The piece has the keyboard again.
    press(&mut h, Key::Enter);
    assert!(says(&h, "Copy theme"));
    click(&mut h, "Change theme");
    press(&mut h, Key::Escape);
    assert!(!says(&h, "Search themes") && !says(&h, "Copy theme"));
    assert_eq!(desk.shows("Paint"), first);
}

#[test]
fn typing_in_it_is_only_typing() {
    let mut desk = Desk::new(&[("Notes", "dracula"), ("Paint", "nord")]);
    let mut h = desk.open(1100.0);
    click(&mut h, "Notes, on its own");
    click(&mut h, "Copy theme");
    open(&mut h, "Paint, on its own");
    h.event(Event::Paste("gruvbox".to_owned()));
    h.run();
    assert!(says(&h, "Gruvbox") && !says(&h, "Accept"));
    undo(&mut h);
    assert_eq!(desk.shows("Paint"), ["nord", "nord"]);
    typed(&mut h, "zzzz");
    assert!(says(&h, "Search themes") && !says(&h, "Gruvbox"));
    press(&mut h, Key::Enter);
    assert!(!says(&h, "Accept"));
}

#[test]
fn it_is_for_the_whole_group_and_leads_to_every_theme() {
    let mut desk = Desk::new(&[("Mail", "matcha"), ("Notes", "dracula"), ("Paint", "nord")]);
    let mut h = desk.open(1100.0);
    group(&mut h, "Notes, on its own", "Paint");
    for (piece, theme, id) in [
        ("Notes, in Notes and Paint", "Gruvbox", "gruvbox"),
        ("Group: Notes and Paint", "Dracula", "dracula"),
    ] {
        open(&mut h, piece);
        typed(&mut h, id);
        click(&mut h, theme);
        for app in ["Notes", "Paint"] {
            assert_eq!(desk.shows(app), [id, id], "{app}");
        }
        press(&mut h, Key::Escape);
    }
    assert_eq!(desk.shows("Mail"), ["matcha", "matcha"]);
    // A menu starts with what it always does.
    open(&mut h, "Notes, in Notes and Paint");
    click(&mut h, "Paint, in Notes and Paint");
    press(&mut h, Key::Escape);
    click(&mut h, "Paint, in Notes and Paint");
    assert!(says(&h, "Copy theme") && !says(&h, "Search themes"));
    click(&mut h, "Change theme");
    click(&mut h, "All themes");
    assert!(h.state().page == Page::Themes);
    assert!(says(&h, "Hide"));
}

#[test]
fn the_apps_page_has_it_too() {
    let mut desk = Desk::new(&[("Notes", "dracula"), ("Paint", "nord")]);
    for (width, details) in [(1100.0, false), (420.0, true)] {
        let mut h = desk.open(width);
        click(&mut h, "Apps");
        let button = match details {
            true => {
                click(&mut h, "Details on Paint");
                "Change theme: Paint"
            }
            false => "Change Paint's theme",
        };
        click(&mut h, button);
        typed(&mut h, "gruvbox");
        click(&mut h, "Gruvbox");
        assert!(h.state().page == Page::Apps);
        assert_eq!(desk.shows("Paint"), ["gruvbox", "gruvbox"]);
    }
}

#[test]
fn it_opens_on_a_short_list_and_finds_them_all() {
    let mut desk = Desk::new(&[("Notes", "dracula"), ("Paint", "matcha")]);
    let mut h = desk.open(1100.0);
    open(&mut h, "Paint, on its own");
    let row = |h: &Harness<'_, Window>, name| h.query_by_label(name).is_some();
    // What it has on, and the classics.
    assert!(row(&h, "Matcha") && row(&h, "Catppuccin") && !row(&h, "Comfy"));
    typed(&mut h, "comfy");
    assert!(row(&h, "Comfy"));
    press(&mut h, Key::Enter);
    assert_eq!(desk.shows("Paint"), ["comfy", "comfy"]);

    // By click, and by the Tab key while the search keeps the keyboard.
    open(&mut h, "Paint, on its own");
    click(&mut h, "In use");
    assert!(row(&h, "Comfy") && row(&h, "Dracula") && !row(&h, "Nord"));
    h.key_press_modifiers(Modifiers::SHIFT, Key::Tab);
    h.run();
    assert!(!row(&h, "Comfy") && !row(&h, "Dracula"));
    press(&mut h, Key::Tab);
    typed(&mut h, "dracula");
    assert!(row(&h, "Dracula") && !row(&h, "Comfy"));
}

#[test]
fn a_color_looks_through_them_all() {
    let desk = Desk::new(&[("Notes", "dracula"), ("Paint", "nord")]);
    let mut h = desk.open(1100.0);
    open(&mut h, "Paint, on its own");
    let row = |h: &Harness<'_, Window>, name| h.query_by_label(name).is_some();
    click(&mut h, "Black");
    typed(&mut h, "vesper");
    assert!(row(&h, "Vesper"));
    click(&mut h, "Red");
    assert!(!row(&h, "Vesper"));
    click(&mut h, "Red");
    assert!(row(&h, "Vesper"));
    // Vesper's black page is its dark one.
    click(&mut h, "Black");
    click(&mut h, "Light");
    assert!(!row(&h, "Vesper"));
}

#[test]
fn it_never_covers_what_accepts_it() {
    let apps = ["Kettle", "Mail", "Notes", "Paint", "Sketch"].map(|app| (app, "nord"));
    for size in [vec2(1100.0, 750.0), vec2(1100.0, 600.0)] {
        let desk = Desk::new(&apps);
        let mut h = desk.open_at(size);
        click(&mut h, "Apps");
        for app in ["Sketch", "Paint"] {
            click(&mut h, &format!("Change {app}'s theme"));
            let all = h.get_by_label_contains("All themes").rect();
            typed(&mut h, "gruvbox");
            click(&mut h, "Gruvbox");
            assert_eq!(h.get_by_label_contains("All themes").rect(), all);
            let label = if app == "Sketch" {
                "both changes to"
            } else {
                "all"
            };
            for answer in ["Accept", "Reject"] {
                let answer = h.get_by_label_contains(&format!("{answer} {label}")).rect();
                assert!(all.bottom() < answer.top(), "{size}: {all} {answer}");
            }
            press(&mut h, Key::Escape);
        }
    }
}

#[test]
#[ignore = "makes pictures to look at"]
fn quick_pictures() {
    let out = PathBuf::from(std::env::var("SHOTS").unwrap());
    for (size, tag) in [
        (vec2(1100.0, 750.0), "l"),
        (vec2(700.0, 560.0), "m"),
        (vec2(360.0, 420.0), "s"),
    ] {
        for light in [false, true] {
            let save = |h: &mut Harness<'static, Window>, name: &str| {
                let file = format!("{tag}-{}-{name}.png", if light { "light" } else { "dark" });
                h.render().unwrap().save(out.join(file)).unwrap();
            };
            let desk = Desk::new(&[
                ("Kettle", "matcha"),
                ("Notes", "dracula"),
                ("Paint", "nord"),
                ("Sketch", "orchid"),
            ])
            .with_ghostty();
            let mut h = desk.open_at(size);
            if light {
                click(&mut h, "Dark hub");
            }
            if tag != "s" {
                group(&mut h, "Notes, on its own", "Paint");
            }
            click(&mut h, "Kettle, on its own");
            save(&mut h, "menu");
            click(&mut h, "Change theme");
            save(&mut h, "list");
            for (name, picture) in [("Yours", "yours"), ("All", "all"), ("Purple", "color")] {
                click(&mut h, name);
                save(&mut h, picture);
            }
            click(&mut h, "Purple");
            typed(&mut h, "blue");
            save(&mut h, "found");
            h.key_press_modifiers(Modifiers::COMMAND, Key::A);
            typed(&mut h, "nord");
            let half = h.get_by_label("Nord, dark mode only").rect().center();
            click(&mut h, "Nord");
            h.event(Event::PointerMoved(half));
            h.run();
            save(&mut h, "tried");
            h.key_press_modifiers(Modifiers::COMMAND, Key::A);
            typed(&mut h, "zzzz");
            save(&mut h, "none");
            press(&mut h, Key::Escape);
            click(&mut h, "Apps");
            if tag == "l" {
                click(&mut h, "Change Notes's theme");
                save(&mut h, "apps");
            }
        }
    }
}
