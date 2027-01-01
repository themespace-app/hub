//! A short list of themes beside what they're for, so changing one doesn't mean leaving
//! the page.
use eframe::egui::{
    Id, Key, Modifiers, Painter, Rect, Response, Role, ScrollArea, Sense, Stroke, StrokeKind, Ui,
    WidgetInfo, pos2, vec2,
};
use themespace::{Appearance, Theme};

use super::{
    Act, Look, Window,
    board::{Row, popup},
    filters::{Filters, Tab, check, star, star_name},
    look::{self, Sign, line, write},
    themes::{AGAIN, half, search_field},
    waiting::{has, only},
};

const WIDE: f32 = 340.0;
const ROW: f32 = 38.0;
/// How many rows there's room for, in a tall enough window.
const SEEN: f32 = 7.5;
/// What's over and under the rows.
const REST: f32 = 208.0;
/// Between the list and the window's edge, or the changes.
const EDGE: f32 = 8.0;
pub struct Quick {
    /// The group or app it's for.
    of: String,
    pub filters: Filters,
    /// The row the keyboard is on.
    at: usize,
    /// What was worn when it opened, so rows stay put while someone tries a few.
    first: Vec<String>,
    moved: bool,
    offset: f32,
}

impl Quick {
    /// To the top, with other rows.
    fn anew(&mut self) {
        (self.at, self.moved) = (0, true);
    }

    fn open(&mut self, tab: Tab, favorites: &[String]) {
        self.filters.open(tab, favorites);
        self.anew();
    }

    pub fn is_typing(&self) -> bool {
        self.filters.is_typing()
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
            filters: Filters {
                side: self.side,
                starred: self.now.favorites.clone(),
                ..Filters::default()
            },
            at: 0,
            first: pairs.flat_map(|p| [p.light.id, p.dark.id]).collect(),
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

    fn quick_themes(&self, quick: &Quick) -> Vec<&Theme> {
        let filters = &quick.filters;
        let is_worn = |theme: &Theme| quick.first.contains(&theme.id);
        let mut themes = self.filtered(filters, filters.tab, is_worn);
        // These have an order of their own.
        let has_order = matches!(filters.tab, Tab::Collections(_) | Tab::Community);
        if !quick.is_typing() && !has_order {
            themes.sort_by_key(|theme| {
                let first = quick.first.iter().position(|id| *id == theme.id);
                (
                    first.unwrap_or(usize::MAX),
                    !filters.starred.contains(&theme.id),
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
        self.side = quick.filters.side;
        self.quick = Some(quick);
        act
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
        let field = search_field(ui, at, "quick", &hint, &mut quick.filters.query, look);
        if !field.has_focus() {
            field.request_focus();
        }
        if field.changed() {
            quick.filters.widen();
            quick.anew();
        }
        ui.add_space(8.0);
        let was_choosing = quick.filters.choosing_side;
        let step = if back { Filters::BACK } else { next as usize };
        let size = vec2(wide, Filters::size(ui, wide).y);
        let at = ui.allocate_exact_size(size, Sense::hover()).0;
        // The search field keeps the keyboard, so nothing here takes it.
        let (sense, favorites) = (Sense::CLICK, &self.now.favorites);
        let (opened, side) = quick.filters.tabs(ui, at, step, favorites, sense, look);
        ui.add_space(2.0);
        let at = ui.allocate_exact_size(vec2(wide, 30.0), Sense::hover()).0;
        if quick.filters.colors(ui, at, sense, look) || opened {
            quick.anew();
        }
        ui.add_space(4.0);

        let mut height = self.rows_height(quick, ui.ctx().content_rect().height());
        // Inside a collection, the way back is over its themes.
        if let Tab::Collections(Some(name)) = quick.filters.tab {
            height -= ROW;
            let back = |painter: &Painter, at, color| look::back(painter, at, color);
            let row = Row::new(name).show(ui, look, back);
            ui.add_space(ROW - row.rect.height());
            if row.clicked() {
                quick.open(Tab::Collections(None), &self.now.favorites);
            }
        }

        let (mut themes, mut groups) = (Vec::new(), Vec::new());
        if quick.filters.tab == Tab::Collections(None) {
            groups = self.filled(&quick.filters);
        } else {
            themes = self.quick_themes(quick);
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
            let top = area.center_top() + vec2(0.0, 20.0);
            let text = self.nothing_in(&quick.filters);
            let bottom = look::lines(ui, top, &text, 13.0, look.quiet, wide - 24.0);
            if quick.filters.tab == Tab::Community && self.community.is_stuck() {
                let size = vec2(look::key_width(ui, AGAIN), 33.0);
                let at = Rect::from_center_size(pos2(top.x, bottom + 28.0), size);
                if look::key(ui, at, AGAIN, AGAIN, look::Key::Plain, look).clicked() {
                    act = Some(Act::LookAgain);
                }
            }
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
                    let is_starred = self.is_favorite(theme);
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
        if was_choosing && quick.filters.choosing_side && quick.filters.sides(ui, side, sense, look)
        {
            quick.anew();
        }
        act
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
    let name = star_name(theme, is_starred);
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
