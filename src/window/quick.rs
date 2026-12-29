//! A short list of themes beside what they're for, so changing one doesn't mean leaving
//! the page.
use eframe::egui::{
    Color32, Id, Key, Modifiers, Pos2, Rect, Response, Role, ScrollArea, Sense, Stroke, StrokeKind,
    Ui, WidgetInfo, pos2, vec2,
};
use themespace::{Appearance, Theme};

use super::{
    Act, Look, Window,
    board::{Row, popup},
    explore::{CLASSICS, Tint},
    look::{self, Sign, line, write},
    themes::{Show, fits, half, search_field},
    waiting::{has, only},
};

const WIDE: f32 = 300.0;
const ROW: f32 = 38.0;
/// How many rows there's room for, in a tall enough window.
const SEEN: f32 = 7.5;
/// What's over and under the rows.
const REST: f32 = 170.0;
/// Between the list and the window's edge, or the changes.
const EDGE: f32 = 8.0;

/// The one it opens on is short. The Themes page has the rest too.
const TABS: [(Show, &str); 6] = [
    (Show::Classics, "Classics"),
    (Show::Yours, "Yours"),
    (Show::InUse, "In use"),
    (Show::Light, "Light"),
    (Show::Dark, "Dark"),
    (Show::All, "All"),
];

pub struct Quick {
    /// The group or app it's for.
    of: String,
    query: String,
    show: Show,
    color: Option<Tint>,
    /// The row the keyboard is on.
    at: usize,
    /// What was worn when it opened, so rows stay put while someone tries a few.
    first: Vec<String>,
    /// How many of those are its own.
    had: usize,
    moved: bool,
    offset: f32,
}

impl Quick {
    /// The classics are only where it starts: looking for something looks through them all.
    fn widen(&mut self) {
        if self.show == Show::Classics {
            self.show = Show::All;
        }
    }

    pub fn is_typing(&self) -> bool {
        !self.query.is_empty()
    }
}

impl Window {
    pub(super) fn quick_list(&self, of: &str) -> Quick {
        let others = self.in_order().into_iter().filter(|id| id != of);
        let pairs = std::iter::once(of.to_owned())
            .chain(others)
            .filter_map(|id| self.wears(&id));
        let had = if self.wears(of).is_some() { 2 } else { 0 };
        Quick {
            had,
            of: of.to_owned(),
            query: String::new(),
            show: Show::Classics,
            color: None,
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
        let mut themes = self.every();
        themes.retain(|theme| {
            let worn = quick.first.contains(&theme.id);
            let modes = match quick.show {
                Show::Light => &[Appearance::Light][..],
                Show::Dark => &[Appearance::Dark],
                _ => &[Appearance::Light, Appearance::Dark],
            };
            let is_in = |color| {
                let pages = modes.iter().filter_map(|mode| theme.palette(*mode));
                pages.map(|p| Tint::of(p.background)).any(|c| c == color)
            };
            // What it had on is always there to go back to.
            let had = quick.show == Show::Classics && quick.first[..quick.had].contains(&theme.id);
            (had || self.belongs(theme, quick.show, worn)) && quick.color.is_none_or(is_in)
        });
        if quick.is_typing() {
            themes.retain(|theme| fits(theme, &quick.query).is_some());
            themes.sort_by_key(|theme| fits(theme, &quick.query));
            return themes;
        }
        themes.sort_by_key(|theme| {
            let first = quick.first.iter().position(|id| *id == theme.id);
            let classic = CLASSICS.iter().position(|name| *name == theme.name);
            (
                first.unwrap_or(usize::MAX),
                !self.is_yours(theme),
                classic.unwrap_or(usize::MAX),
            )
        });
        themes
    }

    /// `by` is what opened it, which has the keyboard again after.
    pub(super) fn quick(&mut self, ui: &mut Ui, by: Id, look: &Look) -> Option<Act> {
        // Drawing only reads the rest.
        let mut quick = self.quick.take()?;
        let act = self.quick_rows(ui, by, &mut quick, look);
        self.quick = Some(quick);
        act
    }

    /// The tabs and colors. Whether one was chosen.
    fn quick_filters(
        &self,
        ui: &mut Ui,
        quick: &mut Quick,
        [back, next]: [bool; 2],
        look: &Look,
    ) -> bool {
        let at = ui.allocate_exact_size(vec2(WIDE, 32.0), Sense::hover()).0;
        let now = TABS.iter().position(|(show, _)| *show == quick.show);
        let now = now.unwrap_or(0);
        let mut chosen = look::segment(ui, at, &TABS.map(|(_, name)| name), now, look);
        if back || next {
            let step = if next { 1 } else { TABS.len() - 1 };
            chosen = Some((now + step) % TABS.len());
        }
        if let Some(i) = chosen {
            quick.show = TABS[i].0;
        }
        ui.add_space(2.0);
        let row = ui.allocate_exact_size(vec2(WIDE, 30.0), Sense::hover()).0;
        let wide = WIDE / Tint::ALL.len() as f32;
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
                chosen = Some(now);
            }
        }
        chosen.is_some()
    }

    fn quick_rows(&self, ui: &mut Ui, by: Id, quick: &mut Quick, look: &Look) -> Option<Act> {
        ui.set_width(WIDE);
        ui.spacing_mut().item_spacing.y = 0.0;
        let key = |ui: &Ui, key| ui.input_mut(|i| i.consume_key(Modifiers::NONE, key));
        // Before the search field sees them.
        let by_keys = key(ui, Key::ArrowDown) as isize - key(ui, Key::ArrowUp) as isize;
        let entered = key(ui, Key::Enter);
        let back = ui.input_mut(|i| i.consume_key(Modifiers::SHIFT, Key::Tab));
        let next = key(ui, Key::Tab);

        let at = ui.allocate_exact_size(vec2(WIDE, 34.0), Sense::hover()).0;
        // The list can be over what it's for.
        let hint = format!("Find a theme for {}", self.title(&quick.of));
        let field = search_field(ui, at, "quick", &hint, &mut quick.query, look);
        if !field.has_focus() {
            field.request_focus();
        }
        if field.changed() {
            (quick.at, quick.moved) = (0, true);
            quick.widen();
        }
        ui.add_space(8.0);
        if self.quick_filters(ui, quick, [back, next], look) {
            (quick.at, quick.moved) = (0, true);
        }
        ui.add_space(4.0);

        let themes = self.quick_themes(quick);
        if by_keys != 0 {
            let last = themes.len().saturating_sub(1);
            quick.at = quick.at.saturating_add_signed(by_keys).min(last);
            quick.moved = true;
        }
        let mut act = None;
        let mut put_on = |theme: &Theme, mode| {
            act = Some(Act::PutOn {
                id: quick.of.clone(),
                theme: Box::new(theme.clone()),
                mode,
            });
        };
        if entered && let Some(theme) = themes.get(quick.at) {
            put_on(theme, None);
            ui.memory_mut(|memory| memory.request_focus(by));
            ui.close();
        }

        let height = self.rows_height(quick, ui.ctx().content_rect().height());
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
        if themes.is_empty() {
            let area = ui.allocate_exact_size(vec2(WIDE, height), Sense::hover()).0;
            let text = match (quick.show, quick.color) {
                _ if quick.is_typing() => "No theme like that. Try a color, like blue.",
                (Show::Yours, None) => "Themes you make or add appear here.",
                (Show::InUse, None) => "No app is wearing a theme yet.",
                _ => "None in that color here.",
            };
            look::write_middle(
                ui.painter(),
                area.center_top() + vec2(0.0, 28.0),
                line(ui, text, 13.0, false, look.quiet, WIDE),
            );
        } else {
            let wears = self.wears(&quick.of);
            let shown = scroll.show_rows(ui, ROW, themes.len(), |ui, seen| {
                for i in seen {
                    let theme = themes[i];
                    let on = [Appearance::Light, Appearance::Dark].map(|mode| {
                        let pair = wears.as_ref();
                        has(theme, mode) && pair.is_some_and(|p| half(p, mode).id == theme.id)
                    });
                    if let Some(mode) = quick_row(ui, theme, i == quick.at, on, look) {
                        quick.at = i;
                        put_on(theme, mode);
                    }
                }
            });
            quick.offset = shown.state.clamped_offset().y;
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
        act
    }
}

/// One theme. Clicking it gives the mode it's for, or `None` in that for both.
fn quick_row(
    ui: &mut Ui,
    theme: &Theme,
    is_at: bool,
    on: [bool; 2],
    look: &Look,
) -> Option<Option<Appearance>> {
    // The search field keeps the keyboard, so these don't take it.
    let sense = Sense::CLICK;
    let (whole, row) = ui.allocate_exact_size(vec2(ui.available_width(), ROW), sense);
    let is_on = on[0] || on[1];
    row.widget_info(|| WidgetInfo::selected(Role::Button, true, is_on, &theme.name));
    let painter = ui.painter().clone();
    if ui.rect_contains_pointer(whole) || is_at {
        let much = if is_at { 0.1 } else { 0.06 };
        painter.rect_filled(whole, 7, look.ink.gamma_multiply(much));
    }
    let picture = Rect::from_min_size(whole.min + vec2(6.0, 5.0), vec2(48.0, 28.0));
    let mut picked = row.clicked().then_some(None);
    let end = whole.right_center() - vec2(16.0, 0.0);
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
                    picked = Some(Some(mode));
                }
            }
        }
    }
    let mut right = whole.right() - 10.0;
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
    picked
}

fn check(painter: &eframe::egui::Painter, at: Pos2, look: &Look) {
    let points = [(-5.0, 0.5), (-1.5, 4.0), (5.0, -3.5)];
    let points = points.map(|(x, y)| at + vec2(x, y));
    painter.line(points.to_vec(), Stroke::new(1.8, look.ink));
}
