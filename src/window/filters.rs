//! What's the same wherever themes are listed: the tabs, light or dark, the colors, and the
//! star that makes one a favorite.
use std::f32::consts::PI;

use eframe::egui::{
    Color32, Painter, Pos2, Rect, Role, Sense, Shape, Stroke, StrokeKind, Ui, Vec2, WidgetInfo,
    vec2,
};
use themespace::{Appearance, Theme};

use super::{
    Look, Window,
    explore::{Tint, collections, is_official, place_in},
    look::{self, line, write},
    themes::fits,
    waiting::has,
};

/// The button for light and dark, at the end of the tabs.
const SIDES: f32 = 46.0;
const ROW: f32 = 34.0;

#[derive(Clone, Copy, Default, PartialEq)]
pub(super) enum Tab {
    #[default]
    All,
    Favorites,
    Mine,
    InUse,
    /// What comes with ThemeSpace.
    Official,
    /// What people publish there.
    Community,
    /// All of them, or the themes in one.
    Collections(Option<&'static str>),
}

/// The person's own, which are the first row where they don't fit in one.
const OWN: usize = 4;
const TABS: [(Tab, &str); 7] = [
    (Tab::All, "All"),
    (Tab::Favorites, "Favorites"),
    (Tab::Mine, "Mine"),
    (Tab::InUse, "In use"),
    (Tab::Official, "Official"),
    (Tab::Community, "Community"),
    (Tab::Collections(None), "Collections"),
];

/// Which themes a list shows.
#[derive(Default)]
pub(super) struct Filters {
    pub query: String,
    pub tab: Tab,
    /// Leaves out what's only for the other one.
    pub side: Option<Appearance>,
    /// The choice of side is open.
    pub choosing_side: bool,
    pub color: Option<Tint>,
    /// The favorites as the tab was opened, so one that loses its star doesn't jump away.
    pub starred: Vec<String>,
}

impl Filters {
    pub fn is_typing(&self) -> bool {
        !self.query.trim().is_empty()
    }

    /// A search or a color is for themes, not for the names of collections.
    pub fn widen(&mut self) {
        let is_for_themes = self.is_typing() || self.color.is_some();
        if self.tab == Tab::Collections(None) && is_for_themes {
            self.tab = Tab::All;
        }
    }

    pub fn open(&mut self, tab: Tab, favorites: &[String]) {
        self.tab = tab;
        self.starred = favorites.to_vec();
    }

    /// The tab as it's called. Inside a collection, that's still the one that's open.
    pub fn name(&self) -> &'static str {
        TABS[self.place()].1
    }

    fn place(&self) -> usize {
        let place = TABS.iter().position(|(tab, _)| *tab == self.tab);
        place.unwrap_or(TABS.len() - 1)
    }

    /// Why the list is empty.
    pub fn nothing(&self) -> String {
        match (self.tab, self.color, self.side) {
            (Tab::Community, None, None) => match self.query.trim() {
                "" => "Nobody has published a theme yet.".to_owned(),
                query => format!("Nobody has published a theme called \"{query}\"."),
            },
            _ if self.is_typing() => {
                let query = self.query.trim();
                format!("No theme matches \"{query}\". Try a color, like blue.")
            }
            (Tab::Favorites, None, _) if self.starred.is_empty() => {
                "Star a theme, and it's here next time.".to_owned()
            }
            (Tab::Mine, None, None) => "Themes you make or add appear here.".to_owned(),
            (Tab::InUse, None, None) => "No app is wearing a theme yet.".to_owned(),
            (_, None, Some(side)) => {
                format!("No {} ones here.", side_name(Some(side)).to_lowercase())
            }
            _ => "None in that color here.".to_owned(),
        }
    }

    /// The room for the tabs and the button at their end. They take two rows where the names
    /// wouldn't fit in one.
    pub fn size(ui: &Ui, most: f32) -> Vec2 {
        let names = TABS.iter().map(|(_, name)| look::key_width(ui, name) - 2.0);
        let wide = names.sum::<f32>() + 6.0 + SIDES;
        match wide <= most {
            true => vec2(wide, ROW),
            false => vec2(most, ROW * 2.0 + 4.0),
        }
    }

    /// The tabs, with light or dark at their end. Whether another was opened, and where the
    /// button is. `step` is how many tabs the keyboard moves on.
    pub fn tabs(
        &mut self,
        ui: &Ui,
        whole: Rect,
        step: usize,
        favorites: &[String],
        sense: Sense,
        look: &Look,
    ) -> (bool, Rect) {
        let now = self.place();
        let names = TABS.map(|(_, name)| name);
        let is_split = whole.height() > ROW;
        let first = whole.with_max_y(whole.top() + whole.height().min(ROW));
        let (at, side) = first.split_left_right_at_x(whole.right() - SIDES);
        let (above, below) = names.split_at(if is_split { OWN } else { names.len() });
        // Out of range where another row has the open one.
        let mut chosen = look::segment(ui, at, above, now, look);
        if is_split {
            let at = whole.with_min_y(whole.bottom() - ROW);
            let now = now.checked_sub(OWN).unwrap_or(usize::MAX);
            let other = look::segment(ui, at, below, now, look);
            chosen = chosen.or(other.map(|i| i + OWN));
        }
        if step > 0 {
            chosen = Some((now + step) % TABS.len());
        }
        if let Some(i) = chosen {
            self.open(TABS[i].0, favorites);
        }
        self.side_button(ui, side.with_min_x(side.left() + 4.0), sense, look);
        (chosen.is_some(), side)
    }

    /// A step back, for `tabs`.
    pub const BACK: usize = TABS.len() - 1;

    /// Which side it looks at, and what opens the choice.
    fn side_button(&mut self, ui: &Ui, at: Rect, sense: Sense, look: &Look) {
        let button = ui.interact(at, ui.scope_id().with("side"), sense);
        let name = format!("Show: {}", side_name(self.side));
        button.widget_info(|| WidgetInfo::labeled(Role::Button, true, &name));
        let painter = ui.painter();
        let is_open = self.choosing_side;
        let fill = if is_open || button.hovered() {
            look.ink.gamma_multiply(0.1)
        } else {
            look.rail
        };
        painter.rect_filled(at, 10, fill);
        let mark = at.left_center() + vec2(14.0, 0.0);
        draw_side(painter, mark, self.side, look.plate, look);
        let points = [(-3.0, -1.5), (0.0, 1.5), (3.0, -1.5)];
        let points = points.map(|(x, y)| at.right_center() + vec2(x - 11.0, y));
        painter.line(points.to_vec(), Stroke::new(1.6, look.quiet));
        if button.has_focus() {
            look::focus(painter, at, look);
        }
        if button.clicked() {
            self.choosing_side = !is_open;
        }
    }

    /// The choice of side, over what's below. Drawn last, so it gets the clicks there. A click
    /// anywhere else closes it. Whether another was chosen.
    pub fn sides(&mut self, ui: &Ui, under: Rect, sense: Sense, look: &Look) -> bool {
        let size = vec2(124.0, 3.0 * 32.0 + 8.0);
        let area = Rect::from_min_size(under.right_bottom() + vec2(-size.x, 4.0), size);
        let painter = ui.painter();
        let edge = Stroke::new(1.0, look.line);
        painter.rect(area, 9, look.board, edge, StrokeKind::Outside);
        let mut chosen = false;
        for (i, side) in [None, Some(Appearance::Light), Some(Appearance::Dark)]
            .into_iter()
            .enumerate()
        {
            let top = area.min + vec2(4.0, 4.0 + 32.0 * i as f32);
            let at = Rect::from_min_size(top, vec2(size.x - 8.0, 32.0));
            let name = side_name(side);
            let row = ui.interact(at, ui.scope_id().with(("side", name)), sense);
            let is_on = self.side == side;
            let label = format!("Show {name}");
            row.widget_info(|| WidgetInfo::selected(Role::Button, true, is_on, &label));
            if row.hovered() {
                painter.rect_filled(at, 6, look.ink.gamma_multiply(0.1));
            }
            let mark = at.left_center() + vec2(14.0, 0.0);
            draw_side(painter, mark, side, look.board, look);
            let text = line(ui, name, 13.5, is_on, look.ink, 70.0);
            write(painter, at.left_center() + vec2(30.0, 0.0), text);
            if is_on {
                check(painter, at.right_center() - vec2(12.0, 0.0), look);
            }
            if row.has_focus() {
                look::focus(painter, at, look);
            }
            if row.clicked() {
                self.side = side;
                self.choosing_side = false;
                chosen = true;
            }
        }
        if ui.input(|i| i.pointer.any_click()) {
            self.choosing_side = false;
        }
        chosen
    }

    /// A row of colors to choose from. Whether another was chosen.
    pub fn colors(&mut self, ui: &Ui, row: Rect, sense: Sense, look: &Look) -> bool {
        let wide = row.width() / Tint::ALL.len() as f32;
        let mut chosen = false;
        for (i, (color, name, fill)) in Tint::ALL.into_iter().enumerate() {
            let left = row.min + vec2(wide * i as f32, 0.0);
            let area = Rect::from_min_size(left, vec2(wide, row.height()));
            let dot = ui.interact(area, ui.scope_id().with(name), sense);
            let is_on = self.color == Some(color);
            dot.widget_info(|| WidgetInfo::selected(Role::Button, true, is_on, name));
            let [_, r, g, b] = u32::to_be_bytes(fill);
            let fill = Color32::from_rgb(r, g, b);
            // The others step back, so the chosen one is easy to find.
            let much = if self.color.is_some() && !is_on && !dot.hovered() {
                0.4
            } else {
                1.0
            };
            let size = if dot.hovered() || is_on { 8.0 } else { 7.0 };
            let painter = ui.painter();
            painter.circle_filled(area.center(), size, fill.gamma_multiply(much));
            // Black or white would be lost on the list otherwise.
            let edge = Stroke::new(1.0, look.quiet.gamma_multiply(0.5));
            painter.circle_stroke(area.center(), size, edge);
            if is_on {
                painter.circle_stroke(area.center(), 11.0, Stroke::new(2.0, look.ink));
            }
            if dot.has_focus() {
                look::focus(painter, area, look);
            }
            if dot.clicked() {
                self.color = (!is_on).then_some(color);
                self.widen();
                chosen = true;
            }
        }
        chosen
    }
}

impl Window {
    /// The themes of a tab that fit the rest of the filters. A search puts the best first,
    /// and a collection has its own order.
    pub(super) fn filtered(
        &self,
        filters: &Filters,
        tab: Tab,
        is_worn: impl Fn(&Theme) -> bool,
    ) -> Vec<&Theme> {
        let modes = match filters.side {
            Some(Appearance::Light) => &[Appearance::Light][..],
            Some(Appearance::Dark) => &[Appearance::Dark],
            None => &[Appearance::Light, Appearance::Dark],
        };
        let mut themes = match tab {
            Tab::Community => self.community.themes().collect(),
            _ => self.every(),
        };
        themes.retain(|theme| {
            let is_there = match tab {
                // ThemeSpace did the search there.
                Tab::All | Tab::Collections(None) | Tab::Community => true,
                Tab::Favorites => filters.starred.contains(&theme.id),
                Tab::Mine => self.is_yours(theme),
                Tab::InUse => is_worn(theme),
                Tab::Official => is_official(theme) && !self.is_yours(theme),
                Tab::Collections(Some(name)) => {
                    !self.is_yours(theme) && place_in(name, theme).is_some()
                }
            };
            let mut there = modes.iter().filter(|mode| has(theme, **mode));
            is_there
                && match filters.color {
                    Some(color) => there.any(|mode| {
                        let page = theme.palette(*mode);
                        page.is_some_and(|page| Tint::of(page.background) == color)
                    }),
                    None => there.next().is_some(),
                }
        });
        if tab == Tab::Community {
            return themes;
        }
        if filters.is_typing() {
            themes.retain(|theme| fits(theme, &filters.query).is_some());
            themes.sort_by_key(|theme| fits(theme, &filters.query));
        } else if let Tab::Collections(Some(name)) = tab {
            themes.sort_by_key(|theme| place_in(name, theme));
        }
        themes
    }

    /// The collections with anything in them that fits the filters.
    pub(super) fn filled(&self, filters: &Filters) -> Vec<(&'static str, Vec<&Theme>)> {
        let all = collections().map(|name| {
            let themes = self.filtered(filters, Tab::Collections(Some(name)), |_| false);
            (name, themes)
        });
        all.filter(|(_, themes)| !themes.is_empty()).collect()
    }

    pub(super) fn is_favorite(&self, theme: &Theme) -> bool {
        self.now.favorites.contains(&theme.id)
    }
}

/// What a star's button does.
pub(super) fn star_name(theme: &Theme, is_starred: bool) -> String {
    match is_starred {
        true => format!("Take {} out of favorites", theme.name),
        false => format!("Add {} to favorites", theme.name),
    }
}

pub(super) fn star(painter: &Painter, at: Pos2, is_on: bool, color: Color32) {
    let points = (0..10).map(|i| {
        let far = if i % 2 == 0 { 6.8 } else { 3.1 };
        at + vec2(0.0, 0.4) + Vec2::angled(i as f32 * PI / 5.0 - PI / 2.0) * far
    });
    let points: Vec<_> = points.collect();
    if is_on {
        // A star isn't convex, so it's filled from its middle.
        for i in 0..10 {
            let part = vec![at, points[i], points[(i + 1) % 10]];
            painter.add(Shape::convex_polygon(part, color, Stroke::new(0.6, color)));
        }
    }
    painter.add(Shape::closed_line(points, Stroke::new(1.3, color)));
}

pub(super) fn check(painter: &Painter, at: Pos2, look: &Look) {
    let points = [(-5.0, 0.5), (-1.5, 4.0), (5.0, -3.5)];
    let points = points.map(|(x, y)| at + vec2(x, y));
    painter.line(points.to_vec(), Stroke::new(1.8, look.ink));
}

fn side_name(side: Option<Appearance>) -> &'static str {
    match side {
        None => "All",
        Some(Appearance::Light) => "Light",
        Some(Appearance::Dark) => "Dark",
    }
}

fn draw_side(painter: &Painter, at: Pos2, side: Option<Appearance>, behind: Color32, look: &Look) {
    match side {
        Some(Appearance::Light) => look::sun(painter, at, look.ink),
        Some(Appearance::Dark) => look::moon(painter, at, look.ink, behind),
        None => {
            painter.circle_filled(at, 5.5, look.ink);
            let right = Rect::from_min_max(at - vec2(0.0, 6.0), at + vec2(6.0, 6.0));
            painter
                .with_clip_rect(right.intersect(painter.clip_rect()))
                .circle_filled(at, 4.2, behind);
        }
    }
}
