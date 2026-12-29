//! A short list of themes beside what they're for, so changing one doesn't mean leaving
//! the page.
use std::f32::consts::PI;

use eframe::egui::{
    Color32, Id, Key, Modifiers, Painter, Pos2, Rect, Response, Role, ScrollArea, Sense, Shape,
    Stroke, StrokeKind, Ui, Vec2, WidgetInfo, pos2, vec2,
};
use themespace::{Appearance, Theme};

use super::{
    Act, Look, Window,
    board::{Row, popup},
    explore::{Tint, collections, place_in},
    look::{self, Sign, line, write},
    themes::{fits, half, search_field},
    waiting::{has, only},
};

const WIDE: f32 = 340.0;
const ROW: f32 = 38.0;
/// How many rows there's room for, in a tall enough window.
const SEEN: f32 = 7.5;
/// What's over and under the rows.
const REST: f32 = 170.0;
/// Between the list and the window's edge, or the changes.
const EDGE: f32 = 8.0;
/// The button for light and dark, at the end of the tabs.
const SIDES: f32 = 46.0;

#[derive(Clone, Copy, PartialEq)]
enum Tab {
    All,
    Favorites,
    Mine,
    InUse,
    /// All of them, or the themes in one.
    Collections(Option<&'static str>),
}

const TABS: [(Tab, &str); 5] = [
    (Tab::All, "All"),
    (Tab::Favorites, "Favorites"),
    (Tab::Mine, "Mine"),
    (Tab::InUse, "In use"),
    (Tab::Collections(None), "Collections"),
];

pub struct Quick {
    /// The group or app it's for.
    of: String,
    query: String,
    tab: Tab,
    /// Leaves out what's only for the other one.
    pub side: Option<Appearance>,
    choosing_side: bool,
    color: Option<Tint>,
    /// The row the keyboard is on.
    at: usize,
    /// What was worn when it opened, so rows stay put while someone tries a few.
    first: Vec<String>,
    /// The favorites as the tab was opened, so one that loses its star doesn't jump away.
    starred: Vec<String>,
    moved: bool,
    offset: f32,
}

impl Quick {
    /// To the top, with other rows.
    fn anew(&mut self) {
        (self.at, self.moved) = (0, true);
    }

    /// A search or a color is for themes, not for the names of collections.
    fn widen(&mut self) {
        if self.tab == Tab::Collections(None) {
            self.tab = Tab::All;
        }
        self.anew();
    }

    fn open(&mut self, tab: Tab, favorites: &[String]) {
        self.tab = tab;
        self.starred = favorites.to_vec();
        self.anew();
    }

    pub fn is_typing(&self) -> bool {
        !self.query.is_empty()
    }
}

/// What someone did to a row.
enum Did {
    /// For the mode it's for, or both.
    PutOn(Option<Appearance>),
    Star,
}

impl Window {
    pub(super) fn quick_list(&self, of: &str) -> Quick {
        let others = self.in_order().into_iter().filter(|id| id != of);
        let pairs = std::iter::once(of.to_owned())
            .chain(others)
            .filter_map(|id| self.wears(&id));
        Quick {
            of: of.to_owned(),
            query: String::new(),
            tab: Tab::All,
            side: self.quick_side,
            choosing_side: false,
            color: None,
            at: 0,
            first: pairs.flat_map(|p| [p.light.id, p.dark.id]).collect(),
            starred: self.now.favorites.clone(),
            moved: false,
            offset: 0.0,
        }
    }

    /// How tall the rows are, all together: the same whatever is found, so it stays put.
    fn rows_height(&self, quick: &Quick, window: f32) -> f32 {
        let room = window - self.changes_with(&quick.of, window) - EDGE * 2.0 - REST;
        (ROW * SEEN).min(room).max(ROW * 3.0)
    }

    /// What the list opens beside, moved high enough up to leave the changes in sight.
    pub(super) fn quick_beside(&self, by: &Response) -> Option<Rect> {
        let quick = self.quick.as_ref()?;
        let (at, window) = (by.interact_rect, by.ctx.content_rect());
        let lowest = window.bottom()
            - self.changes_with(&quick.of, window.height())
            - EDGE
            - REST
            - self.rows_height(quick, window.height());
        let top = at.top().min(lowest).max(window.top() + EDGE);
        Some(at.translate(vec2(0.0, top - at.top())))
    }

    /// The list on its own, under a button.
    pub(super) fn quick_menu(&mut self, button: &Response, of: &str, look: &Look) -> Option<Act> {
        if button.clicked() {
            self.quick = Some(self.quick_list(of));
        }
        let mut act = None;
        let at = self.quick_beside(button);
        popup(button, at, |ui| act = self.quick(ui, button.id, look));
        act
    }

    fn quick_themes(&self, quick: &Quick, tab: Tab) -> Vec<&Theme> {
        let is_starred = |theme: &Theme| quick.starred.contains(&theme.id);
        let modes = match quick.side {
            Some(Appearance::Light) => &[Appearance::Light][..],
            Some(Appearance::Dark) => &[Appearance::Dark],
            None => &[Appearance::Light, Appearance::Dark],
        };
        let mut themes = self.every();
        themes.retain(|theme| {
            let is_there = match tab {
                Tab::All | Tab::Collections(None) => true,
                Tab::Favorites => is_starred(theme),
                Tab::Mine => self.is_yours(theme),
                Tab::InUse => quick.first.contains(&theme.id),
                Tab::Collections(Some(name)) => {
                    !self.is_yours(theme) && place_in(name, theme).is_some()
                }
            };
            let mut pages = modes.iter().filter_map(|mode| theme.palette(*mode));
            is_there
                && match quick.color {
                    Some(color) => pages.any(|page| Tint::of(page.background) == color),
                    None => pages.next().is_some(),
                }
        });
        if quick.is_typing() {
            themes.retain(|theme| fits(theme, &quick.query).is_some());
            themes.sort_by_key(|theme| fits(theme, &quick.query));
        } else if let Tab::Collections(Some(name)) = tab {
            themes.sort_by_key(|theme| place_in(name, theme));
        } else {
            themes.sort_by_key(|theme| {
                let first = quick.first.iter().position(|id| *id == theme.id);
                (
                    first.unwrap_or(usize::MAX),
                    !is_starred(theme),
                    !self.is_yours(theme),
                )
            });
        }
        themes
    }

    /// `by` is what opened it, which has the keyboard again after.
    pub(super) fn quick(&mut self, ui: &mut Ui, by: Id, look: &Look) -> Option<Act> {
        // Drawing only reads the rest.
        let mut quick = self.quick.take()?;
        let act = self.quick_rows(ui, by, &mut quick, look);
        self.quick_side = quick.side;
        self.quick = Some(quick);
        act
    }

    /// The tabs and colors.
    fn quick_filters(
        &self,
        ui: &mut Ui,
        quick: &mut Quick,
        [back, next]: [bool; 2],
        look: &Look,
    ) -> Rect {
        let wide = ui.available_width();
        let whole = ui.allocate_exact_size(vec2(wide, 32.0), Sense::hover()).0;
        let (at, side) = whole.split_left_right_at_x(whole.right() - SIDES);
        let now = TABS.iter().position(|(tab, _)| *tab == quick.tab);
        // Inside a collection, that tab is still the one that's open.
        let now = now.unwrap_or(TABS.len() - 1);
        let mut chosen = look::segment(ui, at, &TABS.map(|(_, name)| name), now, look);
        if back || next {
            let step = if next { 1 } else { TABS.len() - 1 };
            chosen = Some((now + step) % TABS.len());
        }
        if let Some(i) = chosen {
            quick.open(TABS[i].0, &self.now.favorites);
        }
        self.quick_side_button(ui, quick, side.with_min_x(side.left() + 4.0), look);
        ui.add_space(2.0);
        let row = ui.allocate_exact_size(vec2(wide, 30.0), Sense::hover()).0;
        let wide = wide / Tint::ALL.len() as f32;
        for (i, (color, name, fill)) in Tint::ALL.into_iter().enumerate() {
            let left = row.min + vec2(wide * i as f32, 0.0);
            let area = Rect::from_min_size(left, vec2(wide, row.height()));
            let dot = ui.interact(area, ui.scope_id().with(name), Sense::CLICK);
            let is_on = quick.color == Some(color);
            dot.widget_info(|| WidgetInfo::selected(Role::Button, true, is_on, name));
            let [_, r, g, b] = u32::to_be_bytes(fill);
            let fill = Color32::from_rgb(r, g, b);
            // The others step back, so the chosen one is easy to find.
            let much = if quick.color.is_some() && !is_on && !dot.hovered() {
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
            if dot.clicked() {
                quick.color = (!is_on).then_some(color);
                quick.widen();
            }
        }
        side
    }

    /// Which side it looks at, and what opens the choice.
    fn quick_side_button(&self, ui: &Ui, quick: &mut Quick, at: Rect, look: &Look) {
        let button = ui.interact(at, ui.scope_id().with("side"), Sense::CLICK);
        let name = format!("Show: {}", side_name(quick.side));
        button.widget_info(|| WidgetInfo::labeled(Role::Button, true, &name));
        let painter = ui.painter();
        let is_open = quick.choosing_side;
        let fill = if is_open || button.hovered() {
            look.ink.gamma_multiply(0.1)
        } else {
            look.rail
        };
        painter.rect_filled(at, 10, fill);
        let behind = look.plate;
        draw_side(
            painter,
            at.left_center() + vec2(14.0, 0.0),
            quick.side,
            behind,
            look,
        );
        let points = [(-3.0, -1.5), (0.0, 1.5), (3.0, -1.5)];
        let points = points.map(|(x, y)| at.right_center() + vec2(x - 11.0, y));
        painter.line(points.to_vec(), Stroke::new(1.6, look.quiet));
        if button.clicked() {
            quick.choosing_side = !is_open;
        }
    }

    /// The choice, over the rows. A click anywhere else closes it.
    fn quick_sides(&self, ui: &Ui, quick: &mut Quick, under: Rect, look: &Look) {
        let size = vec2(124.0, 3.0 * 32.0 + 8.0);
        let area = Rect::from_min_size(under.right_bottom() + vec2(-size.x, 4.0), size);
        let painter = ui.painter();
        painter.rect(
            area,
            9,
            look.board,
            Stroke::new(1.0, look.line),
            StrokeKind::Outside,
        );
        for (i, side) in [None, Some(Appearance::Light), Some(Appearance::Dark)]
            .into_iter()
            .enumerate()
        {
            let top = area.min + vec2(4.0, 4.0 + 32.0 * i as f32);
            let at = Rect::from_min_size(top, vec2(size.x - 8.0, 32.0));
            let name = side_name(side);
            let row = ui.interact(at, ui.scope_id().with(("side", name)), Sense::CLICK);
            let is_on = quick.side == side;
            let label = format!("Show {name}");
            row.widget_info(|| WidgetInfo::selected(Role::Button, true, is_on, &label));
            if row.hovered() {
                painter.rect_filled(at, 6, look.ink.gamma_multiply(0.1));
            }
            draw_side(
                painter,
                at.left_center() + vec2(14.0, 0.0),
                side,
                look.board,
                look,
            );
            let text = line(ui, name, 13.5, is_on, look.ink, 70.0);
            write(painter, at.left_center() + vec2(30.0, 0.0), text);
            if is_on {
                check(painter, at.right_center() - vec2(12.0, 0.0), look);
            }
            if row.clicked() {
                quick.side = side;
                quick.choosing_side = false;
                quick.anew();
            }
        }
    }

    fn quick_rows(&self, ui: &mut Ui, by: Id, quick: &mut Quick, look: &Look) -> Option<Act> {
        let wide = WIDE.min(ui.ctx().content_rect().width() - 30.0);
        ui.set_width(wide);
        ui.spacing_mut().item_spacing.y = 0.0;
        let key = |ui: &Ui, key| ui.input_mut(|i| i.consume_key(Modifiers::NONE, key));
        // Before the search field sees them.
        let by_keys = key(ui, Key::ArrowDown) as isize - key(ui, Key::ArrowUp) as isize;
        let entered = key(ui, Key::Enter);
        let back = ui.input_mut(|i| i.consume_key(Modifiers::SHIFT, Key::Tab));
        let next = key(ui, Key::Tab);

        let at = ui.allocate_exact_size(vec2(wide, 34.0), Sense::hover()).0;
        // The list can be over what it's for.
        let hint = format!("Find a theme for {}", self.title(&quick.of));
        let field = search_field(ui, at, "quick", &hint, &mut quick.query, look);
        if !field.has_focus() {
            field.request_focus();
        }
        if field.changed() {
            quick.widen();
        }
        ui.add_space(8.0);
        let was_choosing = quick.choosing_side;
        let side = self.quick_filters(ui, quick, [back, next], look);
        ui.add_space(4.0);

        let mut height = self.rows_height(quick, ui.ctx().content_rect().height());
        // Inside a collection, the way back is over its themes.
        if let Tab::Collections(Some(name)) = quick.tab {
            height -= ROW;
            let back = |painter: &Painter, at, color| look::back(painter, at, color);
            let row = Row::new(name).show(ui, look, back);
            ui.add_space(ROW - row.rect.height());
            if row.clicked() {
                quick.open(Tab::Collections(None), &self.now.favorites);
            }
        }

        let (mut themes, mut groups) = (Vec::new(), Vec::new());
        if quick.tab == Tab::Collections(None) {
            groups.extend(collections().filter_map(|name| {
                let themes = self.quick_themes(quick, Tab::Collections(Some(name)));
                (!themes.is_empty()).then_some((name, themes))
            }));
        } else {
            themes = self.quick_themes(quick, quick.tab);
        }
        let count = themes.len().max(groups.len());
        if by_keys != 0 {
            quick.at = quick
                .at
                .saturating_add_signed(by_keys)
                .min(count.saturating_sub(1));
            quick.moved = true;
        }
        let mut act = None;
        let mut opened = None;
        let put_on = |theme: &Theme, mode| Act::PutOn {
            id: quick.of.clone(),
            theme: Box::new(theme.clone()),
            mode,
        };
        if entered && let Some(theme) = themes.get(quick.at) {
            act = Some(put_on(theme, None));
            ui.memory_mut(|memory| memory.request_focus(by));
            ui.close();
        } else if entered {
            opened = groups.get(quick.at).map(|(name, _)| *name);
        }

        let mut scroll = ScrollArea::vertical()
            .id_salt("quick")
            .max_height(height)
            .min_scrolled_height(height)
            .auto_shrink(false);
        if std::mem::take(&mut quick.moved) {
            // Just far enough to have it in sight.
            let top = quick.at as f32 * ROW;
            scroll = scroll
                .vertical_scroll_offset(quick.offset.clamp((top + ROW - height).max(0.0), top));
        }
        if count == 0 {
            let area = ui.allocate_exact_size(vec2(wide, height), Sense::hover()).0;
            let text = match (quick.tab, quick.color) {
                _ if quick.is_typing() => "No theme like that. Try a color, like blue.",
                (Tab::Favorites, None) => "Star a theme, and it's here next time.",
                (Tab::Mine, None) => "Themes you make or add appear here.",
                (Tab::InUse, None) => "No app is wearing a theme yet.",
                _ => "None in that color here.",
            };
            look::write_middle(
                ui.painter(),
                area.center_top() + vec2(0.0, 28.0),
                line(ui, text, 13.0, false, look.quiet, wide),
            );
        } else {
            let wears = self.wears(&quick.of);
            let mut clicked = None;
            let shown = scroll.show_rows(ui, ROW, count, |ui, seen| {
                for i in seen {
                    let is_at = i == quick.at;
                    if let Some((name, themes)) = groups.get(i) {
                        if collection_row(ui, name, themes, is_at, look) {
                            opened = Some(*name);
                        }
                        continue;
                    }
                    let theme = themes[i];
                    let on = [Appearance::Light, Appearance::Dark].map(|mode| {
                        let pair = wears.as_ref();
                        has(theme, mode) && pair.is_some_and(|p| half(p, mode).id == theme.id)
                    });
                    let is_starred = self.now.favorites.contains(&theme.id);
                    match quick_row(ui, theme, is_at, on, is_starred, look) {
                        Some(Did::PutOn(mode)) => {
                            clicked = Some(i);
                            act = Some(put_on(theme, mode));
                        }
                        Some(Did::Star) => act = Some(Act::Star(theme.id.clone())),
                        None => {}
                    }
                }
            });
            quick.offset = shown.state.clamped_offset().y;
            quick.at = clicked.unwrap_or(quick.at);
        }
        if let Some(name) = opened {
            quick.open(Tab::Collections(Some(name)), &self.now.favorites);
        }

        ui.add_space(4.0);
        ui.separator();
        ui.add_space(4.0);
        let count = self.every().len().to_string();
        let all = Row {
            end: &count,
            ..Row::new("All themes")
        };
        if all.pick(ui, look, Sign::Theme) {
            act = Some(Act::SetFor(quick.of.clone()));
        }

        // Last, so it's over the rows and gets the clicks there.
        if was_choosing && quick.choosing_side {
            self.quick_sides(ui, quick, side, look);
            if ui.input(|i| i.pointer.any_click()) {
                quick.choosing_side = false;
            }
        }
        act
    }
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

/// A collection, with a few of its themes one behind the other. Whether it was clicked.
fn collection_row(ui: &mut Ui, name: &str, themes: &[&Theme], is_at: bool, look: &Look) -> bool {
    let size = vec2(ui.available_width(), ROW);
    let (at, row) = ui.allocate_exact_size(size, Sense::CLICK);
    row.widget_info(|| WidgetInfo::labeled(Role::Button, true, name));
    let painter = ui.painter();
    if row.hovered() || is_at {
        let much = if is_at { 0.1 } else { 0.06 };
        painter.rect_filled(at, 7, look.ink.gamma_multiply(much));
    }
    for (n, theme) in themes.iter().take(3).enumerate().rev() {
        let left = at.min + vec2(6.0 + 9.0 * n as f32, 5.0);
        let picture = Rect::from_min_size(left, vec2(30.0, 28.0));
        painter.rect_filled(picture.expand(1.0), 6, look.plate);
        match only(theme) {
            Some(mode) => look::one_mode(painter, picture, theme, mode),
            None => look::tile(painter, picture, theme, theme),
        }
    }
    let count = line(ui, &themes.len().to_string(), 12.0, false, look.quiet, 40.0);
    let left = at.right() - 12.0 - count.size().x;
    write(painter, pos2(left, at.center().y), count);
    let name = line(ui, name, 13.5, false, look.ink, left - at.left() - 72.0);
    write(painter, pos2(at.left() + 64.0, at.center().y), name);
    row.clicked()
}

fn star(painter: &Painter, at: Pos2, is_on: bool, color: Color32) {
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

/// One theme.
fn quick_row(
    ui: &mut Ui,
    theme: &Theme,
    is_at: bool,
    on: [bool; 2],
    is_starred: bool,
    look: &Look,
) -> Option<Did> {
    // The search field keeps the keyboard, so these don't take it.
    let sense = Sense::CLICK;
    let (whole, row) = ui.allocate_exact_size(vec2(ui.available_width(), ROW), sense);
    let is_on = on[0] || on[1];
    row.widget_info(|| WidgetInfo::selected(Role::Button, true, is_on, &theme.name));
    let painter = ui.painter().clone();
    let is_over = ui.rect_contains_pointer(whole);
    if is_over || is_at {
        let much = if is_at { 0.1 } else { 0.06 };
        painter.rect_filled(whole, 7, look.ink.gamma_multiply(much));
    }
    let picture = Rect::from_min_size(whole.min + vec2(6.0, 5.0), vec2(48.0, 28.0));
    let mut did = row.clicked().then_some(Did::PutOn(None));
    // Its place is kept, so nothing moves when it shows.
    let at = Rect::from_min_max(pos2(whole.right() - 34.0, whole.top()), whole.max);
    let button = ui.interact(at, row.id.with("star"), sense);
    let name = match is_starred {
        true => format!("Take {} out of favorites", theme.name),
        false => format!("Add {} to favorites", theme.name),
    };
    button.widget_info(|| WidgetInfo::labeled(Role::Button, true, &name));
    if is_starred || is_over || is_at {
        let color = if is_starred || button.hovered() {
            look.ink
        } else {
            look.quiet
        };
        star(&painter, at.center(), is_starred, color);
    }
    if button.clicked() {
        did = Some(Did::Star);
    }
    let end = pos2(at.left() - 8.0, whole.center().y);
    let mut says = match only(theme) {
        Some(Appearance::Light) => "Light only",
        Some(Appearance::Dark) => "Dark only",
        None => "",
    };
    let mut on_half = false;
    match only(theme) {
        Some(mode) => look::one_mode(&painter, picture, theme, mode),
        None => {
            look::tile(&painter, picture, theme, theme);
            let (light, dark) = picture.split_left_right_at_x(picture.center().x);
            for (area, mode, word, what) in [
                (light, Appearance::Light, "light", "Just light"),
                (dark, Appearance::Dark, "dark", "Just dark"),
            ] {
                let half = ui.interact(area, row.id.with(word), sense);
                let name = format!("{}, {word} mode only", theme.name);
                half.widget_info(|| WidgetInfo::labeled(Role::Button, true, &name));
                if half.hovered() {
                    // Here, a tooltip would be over the next theme.
                    (says, on_half) = (what, true);
                    let edge = Stroke::new(2.0, look.accent);
                    painter.rect_stroke(area, 6, edge, StrokeKind::Outside);
                }
                if half.clicked() {
                    did = Some(Did::PutOn(Some(mode)));
                }
            }
        }
    }
    let mut right = at.left() - 2.0;
    match on {
        // What a click would do, not what it wears.
        _ if on_half => right += 18.0,
        [true, true] => check(&painter, end, look),
        [true, false] => look::sun(&painter, end, look.ink),
        [false, true] => look::moon(&painter, end, look.ink, look.plate),
        [false, false] => right += 18.0,
    }
    right -= 18.0;
    let says = line(ui, says, 12.0, false, look.quiet, 80.0);
    let left = right - says.size().x;
    write(&painter, pos2(left, end.y), says);
    let name = line(
        ui,
        &theme.name,
        13.5,
        is_on,
        look.ink,
        left - whole.left() - 72.0,
    );
    write(&painter, pos2(whole.left() + 64.0, end.y), name);
    did
}

fn check(painter: &Painter, at: Pos2, look: &Look) {
    let points = [(-5.0, 0.5), (-1.5, 4.0), (5.0, -3.5)];
    let points = points.map(|(x, y)| at + vec2(x, y));
    painter.line(points.to_vec(), Stroke::new(1.8, look.ink));
}
