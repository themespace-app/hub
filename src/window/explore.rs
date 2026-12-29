//! Collections of themes, and the colors the website's Explore sorts them by.
use themespace::{Color, Theme};

/// Widely known themes, in the order they're shown. The website's Explore has the same ones.
const CLASSICS: [&str; 16] = [
    "Catppuccin",
    "Tokyo Night",
    "Dracula",
    "Nord",
    "Gruvbox",
    "Rosé Pine",
    "Solarized",
    "Atom One Dark",
    "Kanagawa",
    "Everforest",
    "GitHub",
    "Monokai",
    "Ayu",
    "SynthWave '84",
    "Flexoki",
    "Vesper",
];

/// The families with a few themes in them, by how their names start.
const FAMILIES: [&str; 14] = [
    "Atelier",
    "Black Metal",
    "Catppuccin",
    "Da One",
    "Everforest",
    "GitHub",
    "Gruvbox",
    "Lumina",
    "Material",
    "Nightfox",
    "Rosé Pine",
    "Stranger Theme",
    "Tokyo Night",
    "Windows",
];

/// Themes that belong together, by name.
pub(super) fn collections() -> impl Iterator<Item = &'static str> {
    ["Classics", "ThemeSpace"]
        .into_iter()
        .chain(FAMILIES)
        .chain(["Tinted Theming"])
}

/// Where a theme is in a collection, if it's in it. One the person made never is.
pub(super) fn place_in(collection: &str, theme: &Theme) -> Option<usize> {
    let name = theme.name.to_lowercase();
    let is_in = match collection {
        "Classics" => return CLASSICS.iter().position(|classic| *classic == theme.name),
        "ThemeSpace" => theme.author == "ThemeSpace",
        // A theme of its own, not one of that family.
        "Material" if name == "material dark" => false,
        "Tinted Theming" => theme
            .description
            .ends_with("from the Tinted Theming collection."),
        "Nightfox" => {
            let foxes = ["night", "carbon", "dawn", "day", "dusk", "nord", "tera"];
            let fox = name.strip_suffix("fox");
            fox.is_some_and(|which| foxes.contains(&which))
        }
        family => name
            .strip_prefix(&family.to_lowercase())
            .is_some_and(|rest| !rest.starts_with(char::is_alphanumeric)),
    };
    is_in.then_some(0)
}

/// What someone would call the color of a theme's page, however faint. The website's
/// Explore has the same ones, and where each ends.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Tint {
    Blue,
    Purple,
    Pink,
    Red,
    Orange,
    Yellow,
    Green,
    Teal,
    Black,
    Gray,
    White,
}

impl Tint {
    pub(super) const ALL: [(Self, &str, u32); 11] = [
        (Self::Blue, "Blue", 0x3b82f6),
        (Self::Purple, "Purple", 0x8b5cf6),
        (Self::Pink, "Pink", 0xec4899),
        (Self::Red, "Red", 0xdc3545),
        (Self::Orange, "Orange", 0xe8792b),
        (Self::Yellow, "Yellow", 0xe5b82e),
        (Self::Green, "Green", 0x3f9d58),
        (Self::Teal, "Teal", 0x1f9ea8),
        (Self::Black, "Black", 0x141414),
        (Self::Gray, "Gray", 0x6b7280),
        (Self::White, "White", 0xffffff),
    ];

    pub(super) fn of(color: Color) -> Self {
        let [light, a, b] = oklab(color);
        if a.hypot(b) < 0.012 {
            return match light {
                l if l > 0.85 => Self::White,
                l if l < 0.24 => Self::Black,
                _ => Self::Gray,
            };
        }
        match b.atan2(a).to_degrees().rem_euclid(360.0) {
            h if h < 6.0 => Self::Pink,
            h if h < 38.0 => Self::Red,
            h if h < 72.0 => Self::Orange,
            h if h < 112.0 => Self::Yellow,
            h if h < 165.0 => Self::Green,
            h if h < 228.0 => Self::Teal,
            h if h < 287.0 => Self::Blue,
            h if h < 322.0 => Self::Purple,
            _ => Self::Pink,
        }
    }
}

/// How light it is, and its tint as two sides, in OKLab.
fn oklab(color: Color) -> [f64; 3] {
    let [r, g, b] = [color.r, color.g, color.b].map(|value| {
        let value = f64::from(value) / 255.0;
        match value <= 0.04045 {
            true => value / 12.92,
            false => ((value + 0.055) / 1.055).powf(2.4),
        }
    });
    let l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459945 * b).cbrt();
    let m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b).cbrt();
    let s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b).cbrt();
    [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use themespace::Appearance;

    #[test]
    fn every_collection_has_its_themes() {
        for name in CLASSICS {
            assert!(Theme::all().iter().any(|t| t.name == name), "{name}");
        }
        for collection in collections() {
            let themes = Theme::all().iter();
            let count = themes.filter(|t| place_in(collection, t).is_some()).count();
            assert!(count >= 3, "{collection} {count}");
        }
        let find = |id: &str| Theme::all().iter().find(|t| t.id == id).unwrap();
        assert!(place_in("Tokyo Night", find("tokyo-night")).is_some());
        assert!(place_in("Material", find("nord")).is_none());
    }

    #[test]
    fn a_page_is_called_what_people_see() {
        for (id, appearance, tint) in [
            ("nord", Appearance::Dark, Tint::Blue),
            ("gruvbox", Appearance::Light, Tint::Yellow),
            ("dracula", Appearance::Dark, Tint::Blue),
            ("vesper", Appearance::Dark, Tint::Black),
        ] {
            let theme = Theme::all().iter().find(|t| t.id == id).unwrap();
            let page = theme.palette(appearance).unwrap().background;
            assert_eq!(Tint::of(page), tint, "{id}");
        }
        // The gray to click has a little blue in it, like the website's.
        for (tint, name, color) in Tint::ALL.into_iter().filter(|(t, ..)| *t != Tint::Gray) {
            let [_, r, g, b] = u32::to_be_bytes(color);
            let color = Color { r, g, b };
            assert_eq!(Tint::of(color), tint, "{name}");
        }
    }
}
