//! What people publish on ThemeSpace. It's only asked for once someone opens its tab.
use std::time::{Duration, Instant};

use eframe::egui::{Context, Popup};
use themespace::{Added, Error, Theme};

use super::{
    Page, Window,
    account::Coming,
    filters::{Filters, Tab},
};
use crate::{pick, system::System};

/// So that typing a name isn't a question for each letter.
const CALM: Duration = Duration::from_millis(350);

type Answer = Result<Vec<Added>, Error>;

pub(super) struct Community {
    system: System,
    server: String,
    /// What's being looked for, and since when.
    wanted: Option<(String, Instant)>,
    /// What the last question was, until someone leaves the tab.
    asked: Option<String>,
    coming: Option<Coming<Answer>>,
    /// The last answer. It stays until the next one, so nothing flashes.
    found: Vec<Added>,
    problem: Option<String>,
}

impl Community {
    pub fn new(system: &System, server: &str) -> Self {
        Self {
            system: system.clone(),
            server: server.to_owned(),
            wanted: None,
            asked: None,
            coming: None,
            found: Vec::new(),
            problem: None,
        }
    }

    pub fn themes(&self) -> impl Iterator<Item = &Theme> {
        self.found.iter().map(|found| &found.theme)
    }

    pub fn find(&self, id: &str) -> Option<&Added> {
        self.found.iter().find(|found| found.theme.id == id)
    }

    pub fn again(&mut self) {
        self.asked = None;
    }

    pub fn is_stuck(&self) -> bool {
        self.problem.is_some()
    }

    /// Why there's nothing, if that isn't up to the filters.
    pub fn says(&self) -> Option<&str> {
        let is_done = self.coming.is_none() && self.asked.is_some();
        match &self.problem {
            Some(problem) => Some(problem),
            None => (!is_done).then_some("Looking on ThemeSpace…"),
        }
    }

    fn look(&mut self, ctx: &Context, words: &str) {
        if let Some(answer) = self.coming.as_ref().and_then(Coming::take) {
            self.coming = None;
            match answer {
                Ok(found) => self.found = found,
                Err(error) => {
                    self.found.clear();
                    self.problem = Some(error.to_string());
                }
            }
        }
        if self.wanted.as_ref().is_none_or(|(now, _)| now != words) {
            self.wanted = Some((words.to_owned(), Instant::now()));
        }
        // One at a time, so an old answer never comes after a newer one.
        if self.coming.is_some() || self.asked.as_deref() == Some(words) {
            return;
        }
        let since = self.wanted.as_ref().map(|(_, since)| since.elapsed());
        let left = CALM.saturating_sub(since.unwrap_or_default());
        if !words.is_empty() && !left.is_zero() {
            return ctx.request_repaint_after(left);
        }
        self.problem = None;
        self.asked = Some(words.to_owned());
        let (system, server) = (self.system.clone(), self.server.clone());
        let words = words.to_owned();
        self.coming = Some(Coming::start(ctx, move || {
            pick::published(&system, &server, &words)
        }));
    }
}

impl Window {
    /// The code of a theme, kept here or only seen on ThemeSpace.
    pub(super) fn code_of(&self, id: &str) -> Option<&str> {
        let seen = || self.community.find(id)?.code.as_deref();
        self.now.settings.code(id).or_else(seen)
    }

    /// Asks ThemeSpace when the tab is open, for what's typed there.
    pub(super) fn look_online(&mut self, ctx: &Context) {
        let quick = self.quick.as_ref().filter(|_| Popup::is_any_open(ctx));
        let filters: Option<&Filters> = match quick {
            Some(quick) => Some(&quick.filters),
            None => (self.page == Page::Themes).then_some(&self.library.filters),
        };
        match filters.filter(|filters| filters.tab == Tab::Community) {
            Some(filters) => self.community.look(ctx, filters.query.trim()),
            // Opening it later looks again.
            None => self.community.asked = None,
        }
    }
}
