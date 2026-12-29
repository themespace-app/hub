//! The Themes page's tabs, stars, colors and collections.
use super::*;

fn opens_card(h: &Harness<'_, Window>, name: &str) -> bool {
    says(h, &format!("Open {name},"))
}

#[test]
fn a_star_is_the_same_on_every_list() {
    let desk = Desk::new(&[("Notes", "dracula"), ("Paint", "nord")]);
    let mut h = desk.open(1100.0);
    click(&mut h, "Themes");
    search(&mut h, "kanagawa");
    click(&mut h, "Add Kanagawa to favorites");
    assert!(!says(&h, "Accept"));
    search(&mut h, "");
    click(&mut h, "Favorites");
    assert!(opens_card(&h, "Kanagawa") && !opens_card(&h, "Nord"));
    // It stays put, so a slip can be undone.
    click(&mut h, "Take Kanagawa out of favorites");
    click(&mut h, "Add Kanagawa to favorites");

    // Its own page has it, and so does the short list.
    click(&mut h, "Open Kanagawa, light and dark mode");
    assert!(says(&h, "Take Kanagawa out of favorites"));
    click(&mut h, "Board");
    click(&mut h, "Paint, on its own");
    click(&mut h, "Change theme");
    click(&mut h, "Favorites");
    assert!(says(&h, "Take Kanagawa out of favorites"));
}

#[test]
fn a_collection_opens_and_closes() {
    let desk = Desk::new(&[("Notes", "dracula"), ("Paint", "nord")]);
    let mut h = desk.open(1100.0);
    click(&mut h, "Themes");
    click(&mut h, "Collections");
    assert!(says(&h, "Open Classics, 16 themes") && !opens_card(&h, "Nord"));
    click(&mut h, "Open Classics, 16 themes");
    assert!(opens_card(&h, "Nord") && !opens_card(&h, "Comfy"));
    // A search there stays in it, and the way out is there when nothing is found.
    search(&mut h, "comfy");
    assert!(!opens_card(&h, "Comfy"));
    click(&mut h, "All collections");
    assert!(!says(&h, "Open Classics"));
    search(&mut h, "");
    assert!(says(&h, "Open Classics, 16 themes"));
    // Where they're listed, a search is for themes.
    search(&mut h, "comfy");
    assert!(opens_card(&h, "Comfy"));
}

#[test]
fn light_or_dark_is_one_choice() {
    let desk = Desk::new(&[("Notes", "dracula"), ("Paint", "nord")]);
    let mut h = desk.open(1100.0);
    click(&mut h, "Themes");
    // The choice is over the cards, and gets the click.
    click(&mut h, "Show: All");
    click(&mut h, "Show Light");
    assert!(!says(&h, "Show Dark") && h.state().library.open.is_none());
    search(&mut h, "nordfox");
    assert!(!opens_card(&h, "Nordfox"));
    click(&mut h, "Board");
    click(&mut h, "Paint, on its own");
    click(&mut h, "Change theme");
    assert!(says(&h, "Show: Light"));
    click(&mut h, "Show: Light");
    click(&mut h, "Show Dark");
    h.key_press(Key::Escape);
    h.run();
    click(&mut h, "Themes");
    assert!(says(&h, "Show: Dark") && opens_card(&h, "Nordfox"));

    click(&mut h, "White");
    assert!(!opens_card(&h, "Nordfox"));
    click(&mut h, "Show all themes");
    assert!(says(&h, "Show: All") && opens_card(&h, "Dracula"));
}

#[test]
#[ignore = "makes pictures to look at"]
fn shelf_pictures() {
    let out = PathBuf::from(std::env::var("SHOTS").unwrap());
    for (size, tag) in [
        (vec2(1100.0, 750.0), "l"),
        (vec2(760.0, 560.0), "m"),
        (vec2(360.0, 560.0), "s"),
    ] {
        for light in [false, true] {
            let save = |h: &mut Harness<'static, Window>, name: &str| {
                let file = format!("{tag}-{}-{name}.png", if light { "light" } else { "dark" });
                h.render().unwrap().save(out.join(file)).unwrap();
            };
            let desk = Desk::new(&[("Notes", "dracula"), ("Paint", "nord")]);
            let mut h = desk.open_at(size);
            if light {
                click(&mut h, "Dark hub");
            }
            click(&mut h, "Themes");
            click(&mut h, "Add Nord to favorites");
            save(&mut h, "all");
            click(&mut h, "Show: All");
            save(&mut h, "sides");
            click(&mut h, "Show All");
            click(&mut h, "Favorites");
            save(&mut h, "favorites");
            click(&mut h, "Mine");
            save(&mut h, "mine");
            click(&mut h, "Collections");
            save(&mut h, "collections");
            h.get_by_label_contains("Open Classics").click();
            h.run();
            save(&mut h, "collection");
            click(&mut h, "All");
            click(&mut h, "Purple");
            save(&mut h, "color");
            click(&mut h, "Purple");
            click(&mut h, "Set for a group");
            save(&mut h, "setting");
        }
    }
}
