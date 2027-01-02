// ThemeSpace in Obsidian. Its side bar lists the themes. If the ThemeSpace hub has Obsidian, a
// pick is for every app in its group. If not, it's for this vault, and nothing else is needed.
const { ItemView, Modal, Notice, Platform, Plugin, requestUrl, Scope, SearchComponent, setIcon, TextComponent } = require("obsidian");

const VIEW = "themespace";
const NAME = "ThemeSpace";
const SWATCHES = ["background", "surface", "muted", "accent", "syntaxString", "syntaxKeyword", "syntaxNumber"];
const COMMUNITY = "Community";
const TABS = ["All", "Favorites", "Mine", "Official", COMMUNITY, "Collections"];
const EMPTY = {
  Favorites: "Press a theme's star, and it's here",
  Mine: "Themes you import or install are here",
  [COMMUNITY]: "Nobody has shared one yet",
};
const MODES = { both: ["sun-moon", "For light and dark"], light: ["sun", "Only for light"], dark: ["moon", "Only for dark"] };

const tell = (error) => void new Notice(`ThemeSpace: ${error.message}`);

/** The hub's program, if it left its name. */
function program() {
  if (!Platform.isDesktopApp) return;
  const { env } = process;
  try {
    const data = env.XDG_DATA_HOME || `${env.HOME}/.local/share`;
    return require("fs").readFileSync(`${data}/themespace/program`, "utf8").trim();
  } catch {}
}

/** What the hub says, or false if there's none or it doesn't have Obsidian. */
const ask = (...args) =>
  new Promise((done, failed) => {
    const path = program();
    if (!path) return done(false);
    require("child_process").execFile(path, ["pick", "--app", "obsidian", ...args], { maxBuffer: 1 << 26 }, (error, out, wrong) => {
      if (!error) return done(out);
      if (error.code === 3 || error.code === "ENOENT" || error.code === "EACCES") return done(false);
      failed(new Error(wrong.trim() || error.message));
    });
  });

/** The themes in a table, as the hub would say them, and the collections' names. Anyone can share
 * one, so only what's plainly a theme is taken. Colors go by their names, as a table from another
 * day has others. */
function read(table, needed = []) {
  const [first, ...lines] = table.split("\n");
  const [names, collections = ""] = first.split("\t");
  const all = names.split(" ");
  const has = needed.every((name) => all.includes(name));
  const is = (half) => half === "" || (half.length === all.length * 6 && /^[0-9a-f]+$/i.test(half));
  const colors = (half) => (half ? Object.fromEntries(all.map((name, i) => [name, `#${half.slice(i * 6, i * 6 + 6)}`])) : null);
  const themes = [];
  for (const line of lines) {
    const [id, said = "", light = "", dark = "", radius = "", inside = ""] = line.split("\t");
    if (!has || !/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(id) || !is(light) || !is(dark) || !(light || dark)) continue;
    const name = [...said.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, "")].slice(0, 60).join("") || id;
    themes.push({
      id,
      name,
      light: colors(light),
      dark: colors(dark),
      radius: /^\d{1,2}(\.\d+)?$/.test(radius) ? Number(radius) : 8,
      inside: inside.split("|"),
      // To keep it, and read it again.
      table: `${names}\n${[id, name, light, dark, radius].join("\t")}`,
    });
  }
  return { names: all, collections: collections.split("|").filter(Boolean), themes };
}

let ours;
/** The themes it carries. */
const carried = () => (ours ??= read(TABLE));
const isCarried = (id) => carried().themes.some((theme) => theme.id === id);
/** Those in a table from elsewhere. */
const readOther = (table) => read(table, carried().names).themes.map((theme) => ({ ...theme, id: theme.id.toLowerCase() }));

/** What's kept without the hub: favorites and what was imported, by ID, what each vault wears,
 * and the tables of those that aren't carried. */
const keptAt = () => {
  const { join } = require("path");
  return join(process.env.XDG_STATE_HOME || join(require("os").homedir(), ".local/state"), "themespace/obsidian.json");
};
function library() {
  let all;
  try {
    all = JSON.parse(require("fs").readFileSync(keptAt(), "utf8"));
  } catch {}
  return { favorites: [], mine: [], worn: {}, tables: {}, ...all };
}
const keptThemes = (all) => Object.values(all.tables).flatMap(readOther);

/** Changes what's kept. The table of a theme that isn't a favorite, imported or worn any more goes. */
function change(how, ...themes) {
  const fs = require("fs");
  const all = library();
  how(all);
  for (const { id, table } of themes) if (!isCarried(id)) all.tables[id] = table;
  const used = new Set([...all.favorites, ...all.mine, ...Object.values(all.worn).flat()]);
  for (const id of Object.keys(all.tables)) if (!used.has(id)) delete all.tables[id];
  const path = keptAt();
  fs.mkdirSync(require("path").dirname(path), { recursive: true });
  fs.writeFileSync(`${path}.new`, JSON.stringify(all));
  fs.renameSync(`${path}.new`, path);
}
const without = (ids, id) => ids.filter((one) => one !== id);

/** What ThemeSpace has for these words, or the newest. They're all it's sent. */
async function look(words) {
  const server = process.env.THEMESPACE_SERVER || "https://themespace.app";
  const url = `${server}/api/plugins/obsidian/themes?q=${encodeURIComponent(words)}`;
  let timer;
  const late = new Promise((_, failed) => (timer = setTimeout(failed, 15000)));
  try {
    // Without this it would say which Obsidian it is.
    const { status, arrayBuffer } = await Promise.race([requestUrl({ url, headers: { "User-Agent": "Mozilla/5.0" }, throw: false }), late]);
    if (status === 200 && arrayBuffer.byteLength <= 4e6) return readOther(new TextDecoder().decode(arrayBuffer));
  } catch {
  } finally {
    clearTimeout(timer);
  }
  throw new Error("Couldn't reach ThemeSpace");
}

/** What people publish. Official has what it carries. */
async function online(words) {
  const said = await ask("--online", "--json", "--", words);
  const found = said === false ? await look(words) : JSON.parse(said).themes;
  return found.filter((theme) => !theme.official && !isCarried(theme.id));
}

/** Puts the themes that codes or links name in Mine, and gives their IDs. */
async function bring(text) {
  const said = await ask("--import", "--json", "--", text);
  if (said !== false) return JSON.parse(said).themes.map(({ id }) => id);
  const codes = text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((word) => word.replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop().replaceAll("-", "").toLowerCase());
  if (!codes.length || !codes.every((code) => /^[a-z0-9]{5,8}$/.test(code))) throw new Error("That isn't a theme's code or link");
  const found = [];
  for (const code of codes) {
    const [theme] = await look(code.toUpperCase());
    if (!theme || (theme.id.replaceAll("-", "") !== code && !isCarried(theme.id))) throw new Error(`No theme you can open has the code ${code.toUpperCase()}`);
    found.push(theme);
  }
  const mine = found.filter(({ id }) => !isCarried(id));
  change((all) => (all.mine = [...new Set([...mine.map(({ id }) => id), ...all.mine])]), ...mine);
  return found.map(({ id }) => id);
}

/** Its style sheet: one theme for light mode, one for dark. */
function css(light, dark) {
  const halves = { light: light.light ?? light.dark, dark: dark.dark ?? dark.light };
  return CSS.replace(/\{\{([^}]+)\}\}/g, (_, place) => {
    // It's in a comment, which a name can't end.
    if (place === "name") return [...new Set([light.name, dark.name])].join(" and ").replaceAll("*/", "* /");
    const [, part] = place.split("radius");
    if (part !== undefined) return String(dark.radius * Number(part.slice(1) || 1));
    const [mode, name] = place.split(".");
    return halves[mode][name].slice(1);
  });
}

/** Asks for codes or links, and stays open until they're found. */
class Import extends Modal {
  constructor(app, done) {
    super(app);
    this.done = done;
  }
  onOpen() {
    this.setTitle("Import a theme");
    const form = this.contentEl.createEl("form");
    const field = new TextComponent(form).setPlaceholder("A theme's code or link");
    field.inputEl.style.width = "100%";
    field.inputEl.focus();
    const note = form.createDiv({ cls: "setting-item-description" });
    const button = form.createDiv({ cls: "modal-button-container" }).createEl("button", { cls: "mod-cta", text: "Import", type: "submit" });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (button.disabled || !field.getValue().trim()) return;
      button.disabled = true;
      note.setText("Looking on ThemeSpace…");
      try {
        const ids = await bring(field.getValue().trim());
        this.close();
        await this.done(ids);
      } catch (error) {
        note.setText(error.message);
      }
      button.disabled = false;
    });
  }
}

class Themes extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.tab = "All";
    this.mode = "both";
    /** The chosen row. */
    this.at = 0;
    /** What was found in Community: `words`, and then `themes` or what went `wrong`. */
    this.found = {};
  }
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return "ThemeSpace";
  }
  getIcon() {
    return "palette";
  }

  async onOpen() {
    this.contentEl.empty();
    this.contentEl.style.cssText = "display: flex; flex-direction: column; gap: 8px; padding-bottom: var(--size-4-8); overflow: hidden";
    const top = this.contentEl.createDiv();
    top.style.cssText = "display: flex; align-items: center; gap: 4px";
    this.find = new SearchComponent(top).setPlaceholder("Find a theme").onChange(() => this.fresh());
    this.find.containerEl.style.cssText = "flex: 1; margin: 0";
    const icon = (run) => {
      const button = top.createEl("button", { cls: "clickable-icon" });
      button.addEventListener("click", run);
      return button;
    };
    this.turn = icon(() => this.next_());
    this.bring = icon(() => this.import_());
    setIcon(this.bring, "download");
    this.bring.ariaLabel = "Import a theme";
    this.tabs = this.contentEl.createDiv({ attr: { role: "tablist" } });
    this.tabs.style.cssText = "display: flex; flex-wrap: wrap; gap: 2px";
    this.others = this.contentEl.createDiv({ cls: "setting-item-description" });
    this.others.style.padding = "0";
    this.head = this.contentEl.createDiv({ cls: "setting-item-description" });
    this.head.style.cssText = "display: flex; align-items: center; gap: 4px; padding: 0";
    this.list = this.contentEl.createDiv();
    // Room for the ring around the chosen one.
    this.list.style.cssText = "flex: 1; overflow-y: auto; padding: 2px";
    this.foot = this.contentEl.createDiv({ cls: "setting-item-description" });
    this.foot.style.padding = "0";
    this.keys();
    // The hub, or another app in the group, changed it.
    this.registerEvent(this.app.workspace.on("css-change", () => this.load_()));
    await this.load_();
  }

  keys() {
    this.scope = new Scope(this.app.scope);
    const on = (keys, key, run) => this.scope.register(keys, key, (event) => (event.isComposing ? undefined : run()));
    // In the field, as Tab elsewhere goes from button to button.
    const inField = (run) => () => {
      if (document.activeElement !== this.find.inputEl) return;
      run();
      return false;
    };
    const row = (run) => () => {
      const theme = this.rows[this.at]?.theme;
      if (theme) run(theme);
      return false;
    };
    const step = (by) => inField(() => this.choose((this.at + by + this.rows.length) % this.rows.length));
    on([], "Tab", inField(() => this.go(1)));
    on(["Shift"], "Tab", inField(() => this.go(-1)));
    on([], "ArrowDown", step(1));
    on([], "ArrowUp", step(-1));
    on([], "Enter", inField(() => this.rows[this.at]?.run()));
    on(["Mod"], "F", row((theme) => this.star(theme)));
    on(["Mod"], "L", () => (this.next_(), false));
    on(["Mod"], "O", () => (this.import_(), false));
    on(["Mod"], "X", () => {
      const { selectionStart, selectionEnd } = this.find.inputEl;
      // With words chosen it cuts them.
      if (selectionStart === selectionEnd) return row((theme) => this.remove(theme))();
    });
    on([], "Escape", () => (this.back(), false));
  }

  async load_() {
    try {
      this.every = await this.plugin.every();
    } catch (error) {
      return tell(error);
    }
    this.show();
  }

  /** A step back: the search, the collection, and then the note. */
  back() {
    if (this.find.getValue()) this.find.setValue("");
    else if (this.inside) this.inside = undefined;
    else return this.app.workspace.setActiveLeaf(this.app.workspace.getMostRecentLeaf(), { focus: true });
    this.fresh();
  }

  go(by) {
    const tabs = this.names();
    this.open_(tabs[(tabs.indexOf(this.tab) + by + tabs.length) % tabs.length]);
  }
  open_(tab) {
    this.tab = tab;
    this.inside = undefined;
    this.fresh();
  }
  /** Another list: from its top, and from ThemeSpace for Community. */
  fresh() {
    this.at = 0;
    this.seek();
    this.show();
    this.list.scrollTop = 0;
  }
  next_() {
    const modes = Object.keys(MODES);
    this.mode = modes[(modes.indexOf(this.mode) + 1) % modes.length];
    this.fresh();
  }

  /** The tabs there are. An older hub has less. */
  names() {
    const { favorites, collections, themes } = this.every;
    const has = { Favorites: favorites, [COMMUNITY]: favorites, Official: themes.some((theme) => "official" in theme), Collections: collections };
    return TABS.filter((tab) => !(tab in has) || has[tab]);
  }

  /** Asks ThemeSpace once someone stops typing, or stays in the tab, unless it just said. */
  seek() {
    const words = this.find.getValue().trim();
    if (this.tab !== COMMUNITY) {
      clearTimeout(this.timer);
      // Someone only went past.
      if (!this.found.isSent) this.found = {};
      return;
    }
    if (this.found.words === words && !this.found.wrong) return;
    clearTimeout(this.timer);
    const found = (this.found = { words });
    const run = async () => {
      found.isSent = true;
      try {
        found.themes = await online(words);
      } catch (error) {
        found.wrong = error.message;
      }
      if (this.found === found && this.tab === COMMUNITY) this.show();
    };
    this.timer = setTimeout(run, 400);
  }
  onClose() {
    clearTimeout(this.timer);
  }

  import_() {
    if (!this.every?.favorites) return;
    new Import(this.app, async (ids) => {
      this.every = await this.plugin.every();
      this.find.setValue("");
      this.mode = "both";
      // What comes with ThemeSpace isn't in Mine.
      const isOfficial = this.every.themes.some((theme) => theme.id === ids.at(-1) && theme.official);
      this.open_(isOfficial ? "Official" : "Mine");
      this.choose(Math.max(0, this.rows.findIndex(({ theme }) => theme?.id === ids.at(-1))));
    }).open();
  }

  async star(theme) {
    const { favorites } = this.every;
    if (!favorites || theme.id === undefined) return;
    const isStarred = !favorites.includes(theme.id);
    try {
      if ((await ask("--star", "--", theme.id)) === false) {
        change((all) => (all.favorites = [...(isStarred ? [theme.id] : []), ...without(all.favorites, theme.id)]), ...(theme.table ? [theme] : []));
      }
    } catch (error) {
      return tell(error);
    }
    if (!this.every.themes.some(({ id }) => id === theme.id)) return this.load_();
    // It stays where it is in the list for now.
    this.every.favorites = isStarred ? [theme.id, ...favorites] : without(favorites, theme.id);
    this.show();
  }

  /** Takes one out of Mine. The hub does that itself. */
  async remove(theme) {
    if (!theme.mine || !this.every.alone) return;
    try {
      change((all) => (all.mine = without(all.mine, theme.id)));
    } catch (error) {
      return tell(error);
    }
    await this.load_();
  }

  async put(theme) {
    try {
      await this.plugin.pick(theme, this.mode);
    } catch (error) {
      return tell(error);
    }
    await this.load_();
  }

  /** What the tab has. */
  themes() {
    const { themes, favorites } = this.every;
    if (this.tab === COMMUNITY) return (this.found.themes ?? []).map((theme) => themes.find(({ id }) => id === theme.id) ?? theme);
    if (this.inside) return themes.filter(({ id }) => this.inside.themes.includes(id));
    const is = {
      All: () => true,
      Favorites: ({ id }) => favorites.includes(id),
      Mine: ({ mine }) => mine,
      Official: ({ official }) => official,
    }[this.tab];
    return themes.filter((theme) => is(theme));
  }

  choose(at) {
    this.rows[this.at]?.el.removeClass("has-focus");
    this.at = at;
    this.rows[at]?.el.addClass("has-focus");
    this.rows[at]?.el.scrollIntoView({ block: "nearest" });
  }

  show() {
    if (!this.every) return;
    const { others, favorites, collections } = this.every;
    const names = this.names();
    if (!names.includes(this.tab)) this.tab = "All";
    this.others.setText(others.length ? `Themes here also change ${others.join(", ")}` : "");
    this.others.toggle(others.length > 0);
    this.bring.toggle(Boolean(favorites));
    setIcon(this.turn, MODES[this.mode][0]);
    this.turn.ariaLabel = MODES[this.mode][1];
    this.tabs.empty();
    for (const tab of names) {
      const isOpen = tab === this.tab;
      const button = this.tabs.createEl("button", { cls: isOpen ? "mod-cta" : "clickable-icon", text: tab, attr: { role: "tab", "aria-selected": String(isOpen) } });
      button.style.cssText = "height: auto; padding: 4px 8px; font-size: var(--font-ui-smaller); box-shadow: none";
      button.addEventListener("click", () => {
        this.open_(tab);
        this.find.inputEl.focus();
      });
    }

    const isNames = this.tab === "Collections" && !this.inside;
    const words = this.find.getValue().trim().toLowerCase();
    const isCommunity = this.tab === COMMUNITY;
    const fits = ({ name }) => isCommunity || name.toLowerCase().includes(words);
    const all = isNames ? collections : this.themes();
    const shown = all.filter((theme) => {
      // The way back isn't what someone looks for in a search or a tab.
      if (theme.forget) return !words;
      return fits(theme) && (isNames || this.mode === "both" || theme[this.mode]);
    });

    this.head.empty();
    if (this.inside) {
      const back = this.head.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "All collections" } });
      setIcon(back, "arrow-left");
      back.addEventListener("click", () => this.back());
      this.head.createSpan({ text: this.inside.name });
    }
    const [some, total] = [shown, all].map((list) => list.filter(({ forget }) => !forget).length);
    const kind = isNames ? "collection" : "theme";
    const count = some === total ? `${total} ${kind}${total === 1 ? "" : "s"}` : `${some} of ${total}`;
    this.head.createSpan({ text: count }).style.marginInlineStart = this.inside ? "auto" : "0";

    this.list.empty();
    this.rows = shown.map((one) => (isNames ? this.collection(one) : this.theme(one)));
    this.choose(Math.min(this.at, Math.max(0, this.rows.length - 1)));
    if (!shown.length) this.nothing(words);
    const isRemovable = this.every.alone && this.tab === "Mine";
    const mod = Platform.isMacOS ? "Cmd" : "Ctrl";
    const keys = [
      "Tab next tab",
      `Enter ${isNames ? "open" : "put on"}`,
      favorites && !isNames && `${mod}+F favorite`,
      favorites && `${mod}+O import`,
      isRemovable && `${mod}+X remove`,
      !isNames && `${mod}+L light or dark`,
      "Esc back",
    ];
    // Each stays on one line.
    this.foot.setText(keys.filter(Boolean).map((key) => key.replaceAll(" ", "\u00a0")).join(" · "));
  }

  nothing(words) {
    const say = (text) => this.list.createDiv({ cls: "setting-item-description", text });
    if (this.tab !== COMMUNITY) return say(words ? "No theme by that name" : this.mode === "both" ? (EMPTY[this.tab] ?? "") : `None here are for ${this.mode}`);
    const { themes, wrong } = this.found;
    if (!themes && !wrong) return say("Looking on ThemeSpace…");
    if (!wrong) return say(words ? "Nobody shared a theme by that name" : themes.length ? `None here are for ${this.mode}` : EMPTY[COMMUNITY]);
    say(wrong);
    const again = this.list.createEl("button", { text: "Try again" });
    again.style.marginTop = "8px";
    again.addEventListener("click", () => this.fresh());
  }

  /** A row that can be pressed. */
  row(run) {
    const el = this.list.createDiv({ cls: "tree-item-self is-clickable", attr: { role: "button", tabindex: "0" } });
    el.style.cssText = "align-items: center; gap: 8px; padding-inline-start: 8px; margin-inline-start: 0";
    el.addEventListener("click", run);
    el.addEventListener("keydown", (event) => event.key === "Enter" && event.target === el && run());
    return el;
  }

  collection(one) {
    const run = () => {
      this.inside = one;
      this.find.setValue("");
      this.fresh();
    };
    const el = this.row(run);
    el.createDiv({ cls: "tree-item-inner", text: one.name }).style.flex = "1";
    el.createDiv({ cls: "tree-item-flair", text: String(one.themes.length) });
    return { el, run };
  }

  theme(theme) {
    const run = () => this.put(theme);
    const el = this.row(run);
    const colors = this.mode === "light" ? theme.light : (theme.dark ?? theme.light);
    const swatch = el.createDiv();
    swatch.style.cssText = "display: flex; flex: none; width: 56px; height: 16px; border-radius: 4px; overflow: hidden";
    if (colors) for (const name of SWATCHES) swatch.createDiv().style.cssText = `flex: 1; background: ${colors[name]}`;
    el.createDiv({ cls: "tree-item-inner", text: theme.name }).style.flex = "1";
    if (theme.note) el.createDiv({ cls: "tree-item-flair", text: theme.note });
    if (theme.on) {
      el.addClass("is-active");
      const dot = el.createDiv({ attr: { "aria-label": "On" } });
      dot.style.cssText = "flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--interactive-accent)";
    }
    const button = (icon, label, act) => {
      const made = el.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label, tabindex: "-1" } });
      made.style.padding = "2px";
      setIcon(made, icon);
      made.addEventListener("click", (event) => {
        event.stopPropagation();
        act();
      });
      return made;
    };
    if (theme.mine && theme.id !== undefined && this.every.alone && this.tab === "Mine") button("x", "Remove from Mine", () => this.remove(theme));
    if (theme.id !== undefined && this.every.favorites) {
      const isStarred = this.every.favorites.includes(theme.id);
      const star = button("star", isStarred ? "Remove from favorites" : "Add to favorites", () => this.star(theme));
      star.ariaPressed = String(isStarred);
      if (isStarred) {
        star.style.color = "var(--interactive-accent)";
        star.querySelector("svg").style.fill = "currentColor";
      }
    }
    return { el, run, theme };
  }
}

module.exports = class ThemeSpace extends Plugin {
  async onload() {
    // What was picked here, `own`, a theme the vault had, or `light` and `dark`, two of ours,
    // and the theme of before.
    this.saved = (await this.loadData()) ?? {};
    this.registerView(VIEW, (leaf) => new Themes(leaf, this));
    this.addRibbonIcon("palette", "ThemeSpace", () => this.open());
    this.addCommand({ id: "open", name: "Themes", callback: () => this.open() });
  }

  /** What was picked here, if the vault still wears it. */
  kept() {
    const { pick } = this.saved;
    return pick && this.app.customCss.theme === (pick.own ?? NAME) ? pick : undefined;
  }

  /** Every theme: the one that's on, favorites, those the vault has, ours, and the way back. */
  async every() {
    const said = await ask("--json");
    const pick = this.kept();
    const every = said === false ? this.alone(pick) : JSON.parse(said);
    const { themes: named = {}, oldThemes = [] } = this.app.customCss;
    // Ours, and the hub's.
    const installed = [...Object.keys(named), ...oldThemes]
      .filter((name) => name !== NAME && name !== "ThemeSpace hub")
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ own: name, name, note: "Installed", mine: true }));
    const rest = every.themes.filter(({ mine }) => !mine);
    const themes = [...installed, ...every.themes.filter(({ mine }) => mine), ...rest, { own: "", name: "Obsidian's default", note: "Built in" }];
    for (const theme of themes) {
      theme.on = pick?.own !== undefined ? theme.own === pick.own : theme.own === undefined && [every.light, every.dark].includes(theme.id);
    }
    const first = (theme) => (theme.on ? 2 : every.favorites?.includes(theme.id) ? 1 : 0);
    themes.sort((a, b) => first(b) - first(a));
    if (pick) themes.push({ forget: true, name: "My own settings" });
    return { ...every, themes };
  }

  /** What the hub would say, without it. */
  alone(pick) {
    const all = library();
    const { collections, themes } = carried();
    const isMine = ({ id }) => all.mine.includes(id);
    return {
      alone: true,
      others: [],
      light: pick?.light,
      dark: pick?.dark,
      favorites: all.favorites,
      collections: collections.map((name) => ({ name, themes: themes.filter(({ inside }) => inside.includes(name)).map(({ id }) => id) })),
      themes: [...keptThemes(all).map((theme) => ({ ...theme, mine: isMine(theme) })), ...themes.map((theme) => ({ ...theme, official: true }))],
    };
  }

  async pick(theme, mode = "both") {
    const css_ = this.app.customCss;
    const old = this.kept();
    const theirs = old ? old.theirs : css_.theme;
    if (theme.forget) {
      await this.keep();
      return css_.setTheme(theirs);
    }
    if (theme.own !== undefined) {
      await this.keep({ own: theme.own, theirs });
      return css_.setTheme(theme.own);
    }
    const said = await ask(theme.id, ...(mode === "both" ? [] : ["--mode", mode]));
    // The hub's is on now, and stays.
    if (said !== false) return this.keep();
    const all = [...carried().themes, ...keptThemes(library())];
    const one = all.find(({ id }) => id === theme.id) ?? (theme.table && theme);
    if (!one) throw new Error("Obsidian isn't in the hub any more");
    // One that's only light or dark, or is for one of them, leaves the other as it is.
    const half = (which) => (one[which] && ["both", which].includes(mode) ? one : (all.find(({ id }) => id === old?.[which]) ?? one));
    const [light, dark] = [half("light"), half("dark")];
    const { adapter } = this.app.vault;
    const folder = `${this.app.vault.configDir}/themes/${NAME}`;
    await adapter.mkdir(folder);
    await adapter.write(`${folder}/manifest.json`, JSON.stringify({ name: NAME, version: "1.0.0", minAppVersion: "1.0.0", author: NAME }, undefined, 2));
    await adapter.write(`${folder}/theme.css`, css(light, dark));
    await css_.readThemes();
    await this.keep({ light: light.id, dark: dark.id, theirs }, light, dark);
    // It reads the same one again only after another.
    if (css_.theme === NAME) css_.setTheme("");
    css_.setTheme(NAME);
  }

  async keep(pick, ...themes) {
    if (!pick && !this.saved.pick) return;
    const vault = this.app.vault.adapter.getBasePath();
    if (themes.length || library().worn[vault]) change((all) => (all.worn[vault] = themes.length ? themes.map(({ id }) => id) : undefined), ...themes);
    this.saved = pick ? { pick } : {};
    await this.saveData(this.saved);
  }

  async open() {
    const { workspace } = this.app;
    let [leaf] = workspace.getLeavesOfType(VIEW);
    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await workspace.revealLeaf(leaf);
    leaf.view.find?.inputEl.focus();
  }
};

// Written by scripts/build.sh, from data/.
const CSS = `/* {{name}} · Generated with ThemeSpace 0.1.0 */
.theme-light {
  --background-primary: #{{light.background}};
  --background-primary-alt: #{{light.background}};
  --background-secondary: #{{light.surface}};
  --background-secondary-alt: #{{light.elevated}};
  --background-modifier-border: #{{light.border}};
  --background-modifier-hover: #{{light.hover}};
  --text-normal: #{{light.foreground}};
  --text-muted: #{{light.muted}};
  --text-faint: #{{light.muted}};
  --text-accent: #{{light.accent}};
  --text-on-accent: #{{light.accentForeground}};
  --link-color: #{{light.accent}};
  --tag-background: #{{light.selection}};
  --tag-color: #{{light.accent}};
  --blockquote-border-color: #{{light.accent}};
  --interactive-accent: #{{light.accentFill}};
  --interactive-accent-hover: #{{light.accentFill}};
  --text-selection: #{{light.selection}};
  --text-error: #{{light.error}};
  --text-success: #{{light.success}};
  --code-background: #{{light.surface}};
  --code-normal: #{{light.foreground}};
  --code-comment: #{{light.syntaxComment}};
  --code-keyword: #{{light.syntaxKeyword}};
  --code-string: #{{light.syntaxString}};
  --code-function: #{{light.syntaxFunction}};
  --radius-s: {{radius*0.6}}px;
  --radius-m: {{radius}}px;
  --radius-l: {{radius*1.4}}px;
}

.theme-dark {
  --background-primary: #{{dark.background}};
  --background-primary-alt: #{{dark.background}};
  --background-secondary: #{{dark.surface}};
  --background-secondary-alt: #{{dark.elevated}};
  --background-modifier-border: #{{dark.border}};
  --background-modifier-hover: #{{dark.hover}};
  --text-normal: #{{dark.foreground}};
  --text-muted: #{{dark.muted}};
  --text-faint: #{{dark.muted}};
  --text-accent: #{{dark.accent}};
  --text-on-accent: #{{dark.accentForeground}};
  --link-color: #{{dark.accent}};
  --tag-background: #{{dark.selection}};
  --tag-color: #{{dark.accent}};
  --blockquote-border-color: #{{dark.accent}};
  --interactive-accent: #{{dark.accentFill}};
  --interactive-accent-hover: #{{dark.accentFill}};
  --text-selection: #{{dark.selection}};
  --text-error: #{{dark.error}};
  --text-success: #{{dark.success}};
  --code-background: #{{dark.surface}};
  --code-normal: #{{dark.foreground}};
  --code-comment: #{{dark.syntaxComment}};
  --code-keyword: #{{dark.syntaxKeyword}};
  --code-string: #{{dark.syntaxString}};
  --code-function: #{{dark.syntaxFunction}};
  --radius-s: {{radius*0.6}}px;
  --radius-m: {{radius}}px;
  --radius-l: {{radius*1.4}}px;
}
`;
const TABLE = `background surface hover foreground muted accent syntaxKeyword syntaxString syntaxNumber elevated border accentForeground selection accentFill error success syntaxComment syntaxFunction	Classics|ThemeSpace|Atelier|Black Metal|Catppuccin|Da One|Everforest|GitHub|Gruvbox|Lumina|Material|Nightfox|Rosé Pine|Stranger Theme|Tokyo Night|Windows|Tinted Theming|daisyUI|Bootswatch|Rainglow|Base2Tone|Noctis|Zenbones|Doom Emacs|mini.nvim|Sonokai|Kansō|Vitesse|tweakcn|Neomodern
comfy	Comfy	f4f4fae9eaf3dedee528283b6a6b7d6157af6157af946d249f6032e6e6edd5d5ddffffffcecbe76157afb842512e805f6a6b7d574f9a	23283d1e2233373c4edadada8e92977289da7289daeaca8be3a5791013203e43551013203841667289dad2505043b5818e92978598da	8	
afterglow	Afterglow	fbf4edf0e4dce5ded8372a2b826d6aa25744a25744906827996036ede6dfded6d0ffffffe4cbc1a25744af4e5860734c826d6a8f4f40	292329211c223f383df0e4dcb1a0a2e2a58be2a58becc489e6b189373136474044101320594542e2a58bd88588aebd92b1a0a2e5b09a	8	ThemeSpace
matcha	Matcha	f2f5e9e5ebdadde0d42f382e707b6758704d58704d8e6e3494663be4e8dcd5d9cdffffffcad2c058704da3534b4e7754707b67516647	242b271d232039403ae0e6d898a697a6bf93a6bf93d5bf89d3b087313833404742101320465143a6bf93cd8c8295bf9b98a697b0c69f	8	ThemeSpace
tideline	Tideline	eff7f8e0edf0d9e3e4243d45637f86347787347787886d3394653de1eaebd1dbddffffffbed6db347787b0525439745f637f86316d7b	192c3614252e2e414ad7e9eb88a4ad79b9c579b9c5dcc59addb79826394336485110132032515b79b9c5df969289c5b188a4ad8ac2cc	8	ThemeSpace
papertrail	Papertrail	f9f6efefebe1e4e1da373831827e705c70965c70968c6a2b946435ebe9e2dcdad3ffffffd0d3d85c7096a8574c60754e827e70556684	2b292523211e403d38e8e1d5aaa18fb5c0d8b5c0d8d2b886d1af8938363147453f1013204f5054b5c0d8ce9990a7b896aaa18fbec6d7	8	ThemeSpace
orchid	Orchid	f8f2faeee3f1e3dce63d29478b74949163aa9163aa8b6c32966446ebe4eddcd4dfffffffddcde59163aaaf52754776658b7494825998	282331201b283d3846e9e0f0a59aacc3a0dec3a0dedbc397dcb69e36303e453f4e10132050445ec3a0dedf96ad95bdaca59aaccaace1	8	ThemeSpace
dracula	Dracula	fffbebf5f1e1e6e3d51f1f1f6c664b644ac9a3144d846e15644ac9ebe6d4d6d0bdffffffd7cde2644ac9cb3a2a14710a6c664b14710a	282a3621222c3f414bf8f8f28b95b7bd93f9ff79c6f1fa8cbd93f934374644475a1013204f4569bd93f9ff555550fa7b6272a450fa7b	8	Classics
one-dark	Atom One Dark	fafafaf0f0f1e5e5e6383a42696c774078f2a626a450a14f986801e5e5e6d3d4d8101320cad8f84078f2e4564950a14fa0a1a74078f2	282c3421252b363b43abb2bf7f848e61afefc678dd98c379d19a662c313c3e4451101320374e6561afefe06c7598c3795c637061afef	6	Classics
catppuccin	Catppuccin	eff1f5e6e9efdddfe64c4f696c6f858839ef8839ef40a02bfe640bdce0e8ccd0daffffffd4c1f38839efd20f3940a02b8c8fa11e66f5	1e1e2e181825313244cdd6f4a6adc8cba6f7cba6f7a6e3a1fab38731324445475a1013204b4162cba6f7f38ba8a6e3a16c708689b4fa	10	Classics|Catppuccin
tokyo-night	Tokyo Night	e1e2e7d5d6dbced0d7343b586172b02e7de99854f1587539b15c00c4c8dab4b5b9101320b2c8e82e7de9f52a65587539848cb52e7de9	1a1b2616161e2c2e3dc0caf5787c997aa2f7bb9af79ece6aff9e6424283b292e42101320333e5c7aa2f7f7768e9ece6a565f897aa2f7	8	Classics|Tokyo Night
nord	Nord	eceff4e5e9f0d7dae02e34404c566a5e81ac5e81ac5f7d4b8f6a88d8dee9c8d0e0101320c7d2e15e81acbf616a5f7d4b6a768c4c7299	2e3440272c36434954eceff49aa5ba88c0d081a1c1a3be8cb48ead3b42524c566a10132045586588c0d0bf616aa3be8c616e8888c0d0	6	Classics
gruvbox	Gruvbox	fbf1c7f2e5bce6ddb73c3836665c54af3a039d000679740e8f3f71ebdbb2d5c4a1ffffffe7c194af3a039d000679740e7c6f64b57614	2828281d20213d3c37ebdbb2a89984fe8019fb4934b8bb26d3869b3c3836504945101320603f24fe8019fb4934b8bb26928374fabd2f	4	Classics|Gruvbox
rose-pine	Rosé Pine	faf4edfffaf3e8e2e0575279797593d7827e286983ea9d34d7827ef2e9e1dfdad9101320f1d6d0d7827eb4637a2869839893a5b4637a	1917241f1d2e2f2d3be0def4908caaebbcba31748ff6c177ebbcba26233a403d5210132050424bebbcbaeb6f929ccfd86e6a86eb6f92	10	Classics|Rosé Pine
solarized	Solarized	fdf6e3eee8d5ebe7d7586e75657b83268bd28599002aa198d33682e6dfc9d3ccb8101320c5dadf268bd2dc322f85990093a1a1268bd2	002b3607364210384293a1a1657b83268bd28599002aa198d336820b3d4a1c4e5b1013200a445f268bd2dc322f859900586e75268bd2	4	Classics
kanagawa	Kanagawa	f2ecbce7dba0e1dbb2545464716e614d699b624c836f894eb35b79dcd5acc9c095ffffffc7cab34d699bc840536f894e8a89804d699b	1f1f2816161d343338dcd7ba9a998e7e9cd8957fb898bb6cd27e992a2a373636461013203840567e9cd8ff5d6298bb6c7271697e9cd8	8	Classics
everforest	Everforest	fdf6e3f4f0d9ebe7d75c6a728291818da101f855528da101df69baefebd4d8d3ba101320e0e0a88da101f855528da101939f913a94c5	2d353b232a2e3f4547d3c6aa859289a7c080e67e80a7c080d699b6343f444752581013204d594da7c080e67e80a7c0808592897fbbb3	8	Classics|Everforest
github	GitHub	fffffff6f8fae6e7e71f2328656d760969dacf222e0a30690550aeeaeef2d0d7deffffffbfd8f50969dacf222e1a7f376e77818250df	0d1117161b2225292fe6edf38b949e2f81f7ff7b72a5d6ff79c0ff21262d30363d101320162e512f81f7f851493fb9508b949ed2a8ff	6	Classics|GitHub
monokai	Monokai	fafafaf0f0ece3e3e227282275715ee11d64e11d64a386007c3aede6e6e0d4d4ccfffffff4c1d3e11d64d91b5c5f8c0090908a5f8c00	2728221e1f1c3e3f39f8f8f290908aa6e22ef92672e6db74ae81ff3e3d3249483e101320485825a6e22ef92672a6e22e75715ea6e22e	4	Classics
ayu	Ayu	fafafaf3f4f5e9e9ea5c6166787f87e67e22fa8d3e86b300a37acce7e8e9d8d9db101320f5dac2e67e22f0717186b300abb0b6f2ae49	1f2430191e2a323641cbccc6707a8cffcc66ffa759bae67ed4bfff272d38333b4a10132059503effcc66f28779bae67e5c6773ffd580	8	Classics
vesper	Vesper	fafafaf2f2f2e0e0e0101010666666b85d196666660f7a5cb85d19e8e8e8dcdcdcffffffe9d1c0b85d19cc33330f7a5c888888b85d19	1010101616162a2a2affffffa0a0a0ffc799a0a0a099ffe4ffc7991c1c1c2828281013204e4034ffc799ff808099ffe48b8b8bffc799	6	Classics
synthwave-84	SynthWave '84	fbf8fff2ecfae4e1e92623356b648ac92a9ba37500c76b00d62839e7ddf5d6c8ebffffffeec2e5c92a9bd6283918855c7c759c0a8791	2623351f1c2e3e3b4bffffff989ec9ff7edbfede5dff8b39f97e7234294f493d681013205e3b60ff7edbfe445072f1b8848bbd36f9f6	8	Classics
flexoki	Flexoki	fffcf0f2f0e5e5e2d7100f0f6f6e69205ea666800b24837b5e409de6e4d9cecdc3ffffffc5d3dd205ea6af302966800b878580bc5215	100f0f1c1b1a252423cecdc38785804385be879a393aa99f8b7ec82827263433311013201d2e3d4385bed14d41879a39878580da702c	6	Classics
0x96f	0x96f		2624273b393c3e3c3efcfcfc8f8e9049cae4a093e2bcdf59fc9d6f3533364644471013202f4f5849cae4ff7272bcdf5967656749cae4	8	Tinted Theming
3024	3024		0903003832301a1412a5a2a2807d7c01a0e4a16a9401a252e8bbd0140e0b201b18101320072c3b01a0e4db2d2001a2525c585501a0e4	8	Tinted Theming
3024-day	3024 Day	f7f7f7edecece4e3e34a4543736f6d01a0e4a16a9401a252fded02ebebeadddcdc101320b7e0f201a0e4db2d2001a2526e6a6801a0e4		8	Tinted Theming
3024-night	3024 Night		0903000903001a1412a5a2a2807d7b01a0e4a16a9401a252fded02140e0b201b18101320072c3b01a0e4db2d2001a2526e6a6801a0e4	8	Tinted Theming
abyssal	Abyssal		0000001b2b34191919e0e4e76b798301a0e4ab5ccb39aa62ff9f10101010222223101320002a3b01a0e4ff751839aa624f5b6601a0e4	8	Tinted Theming
adventure-time	Adventure Time		1e1c44050404363152f8dcc0a3abbf0f49c666599249b117e6741d2d294d3f3957ffffff1a28660f49c6bc001349b1177893bf0f49c6	8	Tinted Theming
alien-blood	Alien Blood		0f160f1126151c241d8297917184762f697f47577e2f7e25707f23171f18202923ffffff172c2c2f697f7f2b262f7e2546542a2f697f	8	Tinted Theming
alucard	Alucard	fffbebceccc0e6e3d51f1f1f4c4a3d644ac9a3144d14710aa34d14efecdddddaccffffffd7cde2644ac9cb3a2a14710a6c664b644ac9		8	Tinted Theming
apathy	Apathy		031a160b342d112b2781b5ac5f9c9296883e4c963e883e963e79960c252116312d10132029372096883e3e9688883e962b685e96883e	8	Tinted Theming
apprentice	Apprentice		262626303030373737bcbcbc8c8c8c5f87af5f5f875f875fff87003131313d3d3d101320353f4a5f87afaf5f5f5f875f4444445f87af	8	Tinted Theming
argonaut	Argonaut		0d0f18222222282930fffaf4a1a1a1008df86c43a58ce00affb9001e1f273132391013200a3052008df8ff000f8ce00a727272008df8	8	Tinted Theming
arroz-con-dulce	Arroz con Dulce	fff8e7f7ebd3ebe2d14a2c20765b455940a08c1f68a2380ca3470af2ead9e4d9c9ffffffd4c8d55940a0a11d48a2380cc8a77a5940a0	21140f2c1a13382a22f2dfc0c8a77ab99ac8d58ab4d47a50e68a4a30221b40322a10132049373fb99ac8e07a8ad47a50a98568b99ac8	8	Tinted Theming
arthur	Arthur		1c1c1c3d352a313331ddeedd9183796495eddeb88786af80e8ae5b2a2b2a393c391013202f3b526495edcd5c5c86af806e5d596495ed	8	Tinted Theming
ascendancy	Ascendancy		282828212f3d3b3935d5c7a1bdae93458588fabd2fb8bb26fe801934333042403a101320304041458588d05000b8bb26928374458588	8	Tinted Theming
ashes	Ashes		1c2023393f452f3336c7ccd1adb3baae95c7c795ae95c7aec7c795282c2f363a3d101320423e4eae95c7c7ae9595c7ae747c84ae95c7	8	Tinted Theming
ataerm	Aftertaerm		26282a3032343c3e40f0f0f0a8a8a88bbce5ffb2feb4fb73ffb88a343638444648101320404e5b8bbce5ff8878b4fb736f6f6f8bbce5	8	Tinted Theming
atelier-cave	Atelier Cave	efecf4e2dfe7dedbe4585260655f6d576ddb955ae72a9292aa573ce4e1ead8d5deffffffc7cbee576ddbbe46782a92927e7887576ddb	19171c2421282623298b8792837e8b576ddb955ae72a9292aa573c211f242a282effffff292d4e576ddbbe46782a9292655f6d576ddb	8	Atelier|Tinted Theming
atelier-dune	Atelier Dune	fefbecf0ecd9eeebdc6e6b5e7774646684e1b854d460ac39b65611f4f1e2e8e5d7101320d6dce96684e1d7373760ac399995806684e1	20201d2928242f2e29a6a28c9995806684e1b854d460ac39b6561129292534342e101320323a506684e1d7373760ac397d7a686684e1	8	Atelier|Tinted Theming
atelier-estuary	Atelier Estuary	f4f3ece7e6dfe4e3db5f5e4e6c6b5a36a1665f91827d9726ae7313eae9e1deddd4101320c3dec936a166ba62367d972687857336a166	22221b2b2a232e2e269291818a897736a1665f91827d9726ae73132a2a2233332a10132027432f36a166ba62367d97266c6b5a36a166	8	Atelier|Tinted Theming
atelier-forest	Atelier Forest	f1efeee6e2e0e2dfde68615e736b68407ee76666ea7b9726df5320e7e5e4dcdad8101320c3d2ec407ee7f22c407b97269c9491407ee7	1b19182c24212b2827a8a19f9c9491407ee76666ea7b9726df5320252321302d2c10132025334e407ee7f22c407b9726766e6b407ee7	8	Atelier|Tinted Theming
atelier-heath	Atelier Heath	f7f3f7e3d8e3e7e3e7695d69776977516aec7b59c0918b3ba65926ede8ede2dce2ffffffcccff4516aecca402b918b3b9e8f9e516aec	1b181b2923292b262bab9bab9e8f9e516aec7b59c0918b3ba65926252125312c31ffffff292d51516aecca402b918b3b776977516aec	8	Atelier|Tinted Theming
atelier-lakeside	Atelier Lakeside	ebf8ffd4edfadae9f0516d7b567585257fad6b6bb8568c3b935c25e0eef6d4e3ebffffffb8d9ea257fadd22d72568c3b7195a8257fad	161b1d1f292e212a2e7ea2b47195a8257fad6b6bb8568c3b935c251d2428262f34ffffff1a3542257fadd22d72568c3b5a7b8c257fad	8	Atelier|Tinted Theming
atelier-plateau	Atelier Plateau	f4ecece7dfdfe3dbdb585050655d5d7272ca8464c44b8b8bb45a3ce9e1e1ddd5d5101320d2cce37272caca49494b8b8b7e77777272ca	1b1818221e1e2724248a85858680807272ca8464c44b8b8bb45a3c2320202c2828101320322f467272caca49494b8b8b655d5d7272ca	8	Atelier|Tinted Theming
atelier-savanna	Atelier Savanna	ecf4eedfe7e2dbe4dd5260575f6d64478c9055859b4899639f713ce1eae3d5ded7101320c1d9d6478c90b1613948996378877d478c90	171c19232a2523292587928a78877d478c9055859b4899639f713c1f2421282e2a101320233938478c90b161394899635f6d64478c90	8	Atelier|Tinted Theming
atelier-seaside	Atelier Seaside	f4fbf4dcefdce4ebe45e6e5e6578653d62f5ad2bee29a32987711deaf1eadee6deffffffc4d3f43d62f5e6193c29a3298099803d62f5	1315132429242025208ca68c8099803d62f5ad2bee29a32987711d1b1f1b252b25ffffff1e294e3d62f5e6193c29a329687d683d62f5	8	Atelier|Tinted Theming
atelier-sulphurpool	Atelier Sulphurpool	f5f7ffe3e6f4e4e7f25e66876870913d8fd16679ccac9739c76b29eaedf7dee1ed101320c5dcf33d8fd1c94922ac9739898ea43d8fd1	2027462932562d3452979db48a8fa53d8fd16679ccac9739c76b29282f4e32395710132028426a3d8fd1c94922ac97396b73943d8fd1	8	Atelier|Tinted Theming
atlas	Atlas		00263500384d123440a1a19a86969614747e9a70a47fc06ef08e480b2f3c183844ffffff053a4814747eff5a677fc06e6c8b9114747e	8	Tinted Theming
ayu-mirage	Ayu Mirage		1f2430242936323640cccac2878e9a73d0ffd4bfffd5ff80ffad662b303a393d4610132035516673d0fff28779d5ff804a505973d0ff	8	Tinted Theming
aztec	Aztec		1016001a1e012a2c09ffda51ffd1295b4a9f883e9f63d932ee880021240634330cffffff2424295b4a9fee2e0063d9322e2e055b4a9f	8	Tinted Theming
banana-blueberry	Banana Blueberry		19132216141e2c2735c6c9cd9ca1a922e8dfdc396900bc9be5c62f25202e332e3c1013201b4a5322e8dfff6a7e00bc9b72798522e8df	8	Tinted Theming
base2tone-cave	Base2Tone Cave	fbfaf9f7f5f3ecebea72706d74726fc39622b88914ad1f51ad1f51f1f0efe6e5e4101320ece0c1c39622875e6dad1f51c1beb98b8984	222021151414323031b3adaf8c8788cca133ddaf3cffcc4debbc472c2a2b3835361013204e4226cca133875e6de28dab565254d27998	8	Base2Tone
base2tone-desert	Base2Tone Desert	fbfaf9f8f5f4ecebe9776f6979716be58748dd7c3c5c523d5c523df2f0efe7e5e3101320f5dccbe587486e60455c523dcac3be978d87	2927241b1a18393732bbb4a59f9684ec9255f29d63ffb380f8a87233312d3f3c371013205c4331ec92556e6045c6ad7b615c51ac8e53	8	Base2Tone
base2tone-drawbridge	Base2Tone Drawbridge	f9fbfbf3f6f7e9ecec6b72746d74765cbcd64db0cb4961da4961daeff1f2e4e6e7101320d0ebf15cbcd6516aec4961dab7c0c2818b8d	1b1f321315202a2e41a6aab982879d67c9e475d5f099e9ff86e0f925293b3034461013202f4b6067c9e4516aeca5b3fe444b6f8b9efd	8	Base2Tone
base2tone-earth	Base2Tone Earth	f2efe8ece7dee3e0d86d6859716c5dcda956bfa05a6f58496f5849e9e6dededbd3101320e8ddc2cda9567862546f5849bbb4a588806d	322d2924211e423d39c7beb8a3948ad9b154e6b84dfcc440f1be463c373348433e1013205d4f34d9b154786254a487745b534d967e6e	8	Base2Tone
base2tone-evening	Base2Tone Evening	fbfaf9f6f4f2ecebe9766f6978716bffa142e091426a51e66a51e6f2f0efe7e5e3101320fce3c9ffa1427a63ee6a51e6c3bdb690877f	2a27341f1e253a3744bab8c7908ca5ffad5cffb870ffcc99ffc28534313e403d4a101320614a3effad5c7a63eec4b9fe545167afa0fe	8	Base2Tone
base2tone-field	Base2Tone Field	f9fbfaf4f6f5e9ecea68736d6a756f25d46e15c15d037764037764eff1f0e3e7e5101320c2f1d625d46e089b83037764aebcb478877e	18201e0e111027312fa4b7b478918d3be38155ec9485ffb869f7a4222b292d37351013202153383be381089b8365e6d142524f40ddc3	8	Base2Tone
base2tone-forest	Base2Tone Forest	fbfbf8f8f8f3ecece771745f737661b1c44fa2b34d435643435643f1f2ede6e7e1101320e8edccb1c44f4f634f435643c3c6b390947a	2a2d2a1e1f1e3a3e3ab8c7b8889b88bfd454cbe25ae5fb79daf06a3438343f443f101320515835bfd4544f634fb3d6b34851488fae8f	8	Base2Tone
base2tone-garden	Base2Tone Garden	fbfaf8f7f5f2edebe87c6e627e7064dd843cd977261c82171c8217f2f0eee8e5e1101320f3dbc7dd843c25931f1c8217c7bcb2978678	1e1f1e1112112d2f2daab1aa828782db9257dba070e0cab8d9af8c2829283335331013204f3d2ddb925725931f90d98c5053506bcc66	8	Base2Tone
base2tone-heath	Base2Tone Heath	fbfaf9f7f5f3ecebea72706d74726fc38022b87414a21fada21fadf1f0efe6e5e4101320ecdac1c38022845e87a21fadc1bdb98b8884	222022151415323032b3adb38b878ccc8c33d9b98cffd599e6c6992c2a2c3835381013204e3c26cc8c33845e87db8de2575158cb79d2	8	Base2Tone
base2tone-lake	Base2Tone Lake	fafaf9f9f9f8ebebe974736b74736bc4b031b7a21a2f72892f7289f1f1efe6e6e4101320ece7c5c4b03136829b2f7289c2c1b78d8c81	192d34121d21293e45adc8d16c98a7cbbb4dd6c65cffeb66e9d76323383f2f444c10132047523bcbbb4d36829b7dc2d933596662b1cb	8	Base2Tone
base2tone-lavender	Base2Tone Lavender	faf8fcf4eff7ebe8ee76697e7a6d82ca80ffc16bff7451e67451e6f1eef3e6e3e9101320eed9fdca80ff8363ee7451e6c4b6ce8e8198	201d2a15141a302c3bafa9c18981a4d294ffdba8ffecd1ffe3bdff2a27353532411013204e3c61d294ff8363eec9b9fe4b455fb5a0fe	8	Base2Tone
base2tone-mall	Base2Tone Mall	f8fafceff3f7e8ebed6870786c747c69b5f75aabf2855ee8855ee8eef0f3e2e5e8101320d3e8fb69b5f7936df3855ee8b5bdc47e8891	1e1e1f1111122e2d2facaab187858c75bfff8ac8ffb3dbff9ed2ff28282933333510132035485975bfff936df3d3c2ff515053c5adff	8	Base2Tone
base2tone-meadow	Base2Tone Meadow	fafbf9f9faf8ebece96f75696f756973b23466a3291b64981b6498f0f2efe5e7e3101320d7e8c673b2342172ab1b6498bdc3b7878e80	192834121a212435427b9eb76c91ab80bf408cdd3ca6f65599eb4720303d283a48101320344f3780bf402172ab8dcefc33516647adf5	8	Base2Tone
base2tone-morning	Base2Tone Morning	faf8f5e3dccee8e5e1544d407a705c9a7c42896724063289063289eeece8e1deda101320e1d8c69a7c420b3c9d063289b6ad9a69604f	232834191d24323743a9afbc8790a1b29762c6b28be5ddcdd1c2a32c313e373c48101320484540b297620b3c9d93abdc4f5664728fcb	8	Base2Tone
base2tone-motel	Base2Tone Motel	fbf9f9f5f1f0ece9e9776c697c716ef77c64f6684c674c50674c50f2efefe7e4e3101320fad9d2f77c647d5e63674c50cac0be978a87	242323171717343232b3a8aa94898bf8917cffa28fffc8bdffb3a32e2c2c3937371013205b403af8917c7d5e63ccb3b75a5354b89da2	8	Base2Tone
base2tone-pool	Base2Tone Pool	fbf9f9fbf9f9edeaea7a71717a7171f36f68ed655e8f51e68f51e6f2efefe8e5e5101320f9d5d3f36f689d63ee8f51e6c2b8b78d8281	2a24331e1b22393242afa7b99488a3f87972fc8983ffb6b3ff9e99332d3c3e3847101320603a43f879729d63eed6b9fe574b68c7a0fe	8	Base2Tone
base2tone-porch	Base2Tone Porch	fcf9f8f8f2f0edeae8786d687c716cec8d55e17f47674573674573f3efeee8e4e2101320f8ddceec8d557e548c674573c4bbb591857e	221e24151316322d34b3aab58f8492f39b68f8aa7cffc29efcb58d2c282e38333a101320583f36f39b687e548ccdacd7574e5aba95c6	8	Base2Tone
base2tone-sea	Base2Tone Sea	f9fbfaf5f8f7e9eceb6b74716d76730db57d0aa370004a9e004a9eeff2f0e4e7e5101320bce9da0db57d1757a1004a9eb7c2be818d89	1d262f14191f2e3740b8bfc78a96a30fc78a14e19d47ebb42aeaaa28313a343d461013201950470fc78a1757a17eb6f64053686e9bcf	8	Base2Tone
base2tone-space	Base2Tone Space	fbf9f9f4f1efeceae9756d6979716de66e33dd672c5151e65151e6f2efefe7e4e3101320f6d5c6e66e336363ee5151e6c3bbb78e8580	24242e1a1a1f34343fb8b8c78a8aa3ec7336f37b3ffe8c52f883492e2e393a3a45101320583930ec73366363eeaaaaca5151678a8aad	8	Base2Tone
base2tone-suburb	Base2Tone Suburb	fbf9fafbf9faedeaeb7a71757a7175f764a1f25a995165e65165e6f2eff1e8e5e6101320fad2e3f764a16375ee5165e6c2b7bc8d8186	1e202f15161e2c2e3e9fa2b78286a3fb6fa9fe81b5ffb3d2ff99c327293931344310132057354ffb6fa96375eeb9c2fe444864a0acfe	8	Base2Tone
batman	Batman		1b1d1e1b1d1e282a2b9393938a8c89737074737271c8be46f3fd212325262d2f30ffffff323334737074e6db43c8be466d6f6e737074	8	Tinted Theming
berlin	Berlin		0000000e0e0e161616cccccc757575888888aaaaaabbbbbbbbbbbb0e0e0e1f1f1f101320232323888888999999bbbbbb333333888888	8	Tinted Theming
bespin	Bespin		28211c28211c332c288a89868a89865ea6ea9b859d54be0dcf7d342f282337312c1013203644525ea6eacf6a4c54be0d6666665ea6ea	8	Tinted Theming
birds-of-paradise	Birds Of Paradise		2a1e1d573d253e332ee0dbb7bca2805a86acab80a66ba08ae99c29372b28453a341013203639425a86acbe2d266ba08aab86645a86ac	8	Tinted Theming
black-metal	Black Metal		000000121212151515c1c1c1999999888888999999dd9999aaaaaa0e0e0e1d1d1d1013202323238888885f8787dd9999333333888888	8	Black Metal|Tinted Theming
black-metal-bathory	Black Metal (Bathory)		000000121212151515c1c1c1999999888888999999fbcb97aaaaaa0e0e0e1d1d1d1013202323238888885f8787fbcb97333333888888	8	Black Metal|Tinted Theming
black-metal-burzum	Black Metal (Burzum)		000000121212151515c1c1c1999999888888999999ddeeccaaaaaa0e0e0e1d1d1d1013202323238888885f8787ddeecc333333888888	8	Black Metal|Tinted Theming
black-metal-dark-funeral	Black Metal (Dark Funeral)		000000121212151515c1c1c1999999888888999999d0dfeeaaaaaa0e0e0e1d1d1d1013202323238888885f8787d0dfee333333888888	8	Black Metal|Tinted Theming
black-metal-gorgoroth	Black Metal (Gorgoroth)		000000121212151515c1c1c19999998888889999999b8d7faaaaaa0e0e0e1d1d1d1013202323238888885f87879b8d7f333333888888	8	Black Metal|Tinted Theming
black-metal-immortal	Black Metal (Immortal)		000000121212151515c1c1c19999998888889999997799bbaaaaaa0e0e0e1d1d1d1013202323238888885f87877799bb333333888888	8	Black Metal|Tinted Theming
black-metal-khold	Black Metal (Khold)		000000121212151515c1c1c1999999888888999999eceee3aaaaaa0e0e0e1d1d1d1013202323238888885f8787eceee3333333888888	8	Black Metal|Tinted Theming
black-metal-marduk	Black Metal (Marduk)		000000121212151515c1c1c1999999888888999999a5aaa7aaaaaa0e0e0e1d1d1d1013202323238888885f8787a5aaa7333333888888	8	Black Metal|Tinted Theming
black-metal-mayhem	Black Metal (Mayhem)		000000121212151515c1c1c1999999888888999999f3ecd4aaaaaa0e0e0e1d1d1d1013202323238888885f8787f3ecd4333333888888	8	Black Metal|Tinted Theming
black-metal-nile	Black Metal (Nile)		000000121212151515c1c1c1999999888888999999aa9988aaaaaa0e0e0e1d1d1d1013202323238888885f8787aa9988333333888888	8	Black Metal|Tinted Theming
black-metal-venom	Black Metal (Venom)		000000121212151515c1c1c1999999888888999999f8f7f2aaaaaa0e0e0e1d1d1d1013202323238888885f8787f8f7f2333333888888	8	Black Metal|Tinted Theming
blazer	Blazer		0d192600000023303cd9e6f28484857a7ab8b87ab87ab87ab8b87a1b27342c384510132029324c7a7ab8b87a7a7ab87a5252527a7ab8	8	Tinted Theming
blue-berry-pie	Blue Berry Pie		1c0b280f3b532d1e38babab9877e8690a5bc9d53a75bb0b2e9b8a727173234253e1013203a334e90a5bc99236d5bb0b2534a5e90a5bc	8	Tinted Theming
blue-matrix	Blue Matrix		0f11151011160d212f00a2ff97979700b0fed47bfe00ff9bfefc570e1b250d27381013200b3a5200b0feff567f00ff9b7f7f7f00b0fe	8	Tinted Theming
blueforest	Blue Forest		141f2e1a44242e322fffcc33838e27a2cff50099ff80ff80ff8080242b2e37392f101320394d62a2cff5fffab180ff80a0ffa0a2cff5	8	Tinted Theming
blueish	Blueish		182430243c542b3946c8e1f874afe782aaffff84ddc3e88df6a85c24313e32404e10132034476682aaff4ce587c3e88d616d7882aaff	8	Tinted Theming
bluloco	Bluloco	f7f7f7cbccd4e2e2e238383a6f6f741d44dd6d1bed208839d44d16eaeaeadadadbffffffbec8f01d44ddc80d41208839a6a7ae1d44dd	1e2027454a572e3139b1bac9969faf285afe8c62fd23974afc7e57282b3234373fffffff212f5f285afef7104123974a7b8494285afe	8	Tinted Theming
bogota	Bogota		200b0a2f1b1b382425f7f1ff968a9147e6ffff99997bd88ffea78b2f1b1b402e2f1013202a444a47e6fffc618d7bd88f52505347e6ff	8	Tinted Theming
boo-shnickle	Boo-Shnickle	ffffccdedeb2ededbe5b5b4975755ebfbfd9f2bfd9e7ff99ffdc99f4f4c3e6e6b8101320eeeecfbfbfd9ffbfa5e7ff999c9c7dbfbfd9	1919143a3a2e2b2b22bdbd979c9c7dbfbfd9f2bfd9e7ff99ffdc9924241d323228101320444447bfbfd9ffbfa5e7ff997c7c63bfbfd9	8	Tinted Theming
bootswatch-brite	Brite	fffffff8f9fae7e7e7212529595c5fa2e4365b7b2f856e17996e23eff0f0dededf101320e7f8cba2e436f5656568d391595c5f5b7b2f		8	Bootswatch
bootswatch-cerulean	Cerulean	fffffff8f9faebeced49505770757b2fa4e73c7a9fbf5511cf460ef2f3f3e4e5e6101320c9e7f92fa4e7c71c2273a83970757b3b7da4		8	Bootswatch
bootswatch-cosmo	Cosmo	fffffff8f9fae9e9ea373a3c696b6d2780e32976caaf5d26cd4c29f1f1f1e1e1e2101320c7def82780e3ff00393fb618696b6d2a73c5		8	Bootswatch
bootswatch-cyborg	Cyborg		060606282828181918adafae8385842a9fd62a9fd6ff8800f05f001212121f1f1f1013200f2e3c2a9fd6cc000077b30083858442a2cf	8	Bootswatch
bootswatch-darkly	Darkly		2222223030303a3a3affffffc8c8c8375a7f738ca5f39c12ef841f313131434343ffffff27313a375a7fe74c3c00bc8cc8c8c8748ca6	8	Bootswatch
bootswatch-flatly	Flatly	fffffff8f9fae7e7e7212529595c5f2c3e502c3e509f6c1ba76323eff0f0dededfffffffc8cdd22c3e50e74c3c18bc9c595c5f2a3a49		8	Bootswatch
bootswatch-journal	Journal	fffffff8f9fae7e7e7222222595959eb6864b957547670238c741ef0f0f0dedede101320fad8d7eb6864f57a0022b24c595959b75553		8	Bootswatch
bootswatch-litera	Litera	fffffff8f9fae9e9ea343a40676b704582ec4274ca896e46986a48f1f1f2e1e1e2101320cfdffa4582ecd9534f02b875676b704275cd		8	Bootswatch
bootswatch-lumen	Lumen	fffffff6f6f6e7e7e7222222595959158cba177ca3b2621dbd5923f0f0f0dedede101320c2e1ed158cbaff413628b62c59595917799f		8	Bootswatch
bootswatch-lux	Lux	fffffff8f9faeceded55595c7376791a1a1a1a1a1a847258907056f3f3f4e6e6e7ffffffc3c3c31a1a1ad9534f4bbf73737679252526		8	Bootswatch
bootswatch-materia	Bootswatch Materia	fffffff8f9faeaeaea4444447373732196f32d79b6986a25af6022f2f2f2e3e3e3101320c5e4fc2196f3e51c234caf507373732d7ab7		8	Bootswatch
bootswatch-minty	Minty	fffffffafbfbf0f0f074747476767678c2ad747474747474747474f5f5f5eaeaea101320dcefea78c2adff785156cc9d767676747776		8	Bootswatch
bootswatch-pulse	Pulse	fffffffafafaeaeaea444444737373593196593196916f32a46733f2f2f2e3e3e3ffffffd4c9e4593196fc393913b955737373553487		8	Bootswatch
bootswatch-quartz	Quartz		686dc3696ec4797dcafffffffdfdfee83283ffffffffffffffffff7377c77f83cc101320895eb2e83283fd7e1441d7a7fdfdfeffffff	8	Bootswatch
bootswatch-sandstone	Sandstone	fffffff8f9faeaeae93e3f3a6e6f6b325d88325d88ab643baf5f3ff1f2f1e2e2e1ffffffcad5e0325d88d9534f93c54b6e6f6b34587a		8	Bootswatch
bootswatch-simplex	Simplex	fcfcfcf8f9fae4e4e5212529585b5ed9230fd9230fa26722a5623fedededdbdcdcfffffff3c4bed9230f9b479f469408585b5eb82314		8	Bootswatch
bootswatch-spacelab	Spacelab	fffffff8f9faefefef717171757575446e9b446e9b8a7255bf5817f5f5f5eaeaeaffffffced9e5446e9bcd02003cb5217575754c6f93		8	Bootswatch
bootswatch-superhero	Superhero		0f25374e5d6c273b4bebebebb4babedf6919df6919ffc107f4a01d1e334430435210132045372fdf6919d9534f5cb85cb4babee1803f	8	Bootswatch
bootswatch-united	United	fffffff8f9fae9e9e9333333666666e95420c54d24886e38986736f1f1f1e0e0e0101320f9d3c5e95420df382c38b44a666666c84e23		8	Bootswatch
bootswatch-vapor	Vapor		1a09331b183e1d244632fbe22cbfb66f42c15d7acbffc107f79e1e1c1a3f1e2d4dffffff3018586f42c1e44c553cf2812cbfb65d7acb	8	Bootswatch
bootswatch-versa	Versa	fffffff5f5f5e4e4e40a0a0a474747161616161616936e04b46005eeeeeedadadaffffffc2c2c2161616e7020b04c951474747141414		8	Bootswatch
bootswatch-yeti	Yeti	fffffff8f9fae7e7e7222222595959008cba057ca3a36a0daf5e13f0f0f0dedede101320bde1ed008cbaf0412443ac6a59595906799f		8	Bootswatch
bootswatch-zephyr	Zephyr	fffffff8f9faebeced49505770757b3459e63459e67c715a926d55f2f3f3e4e5e6ffffffcad4f93459e6da292e2fb38070757b3857cc		8	Bootswatch
borland	Borland		0000a44e4e4e1c1c9bffff4eb5b5b596cafdff73fda7ff60ffffb612129e2626971013202735bb96cafdff6b60a7ff6098989896cafd	8	Tinted Theming
bosque	Bosque		0e141016211a232b25cfe5d296aa986dae9eb894d06fc56e7dc97a1c231e2b332d101320273c356dae9ee2706a6fc56e5c6e5e6dae9e	8	Tinted Theming
brasa	Brasa		1a0f0a2b1c1432251ef0d8c0b59d889aa6e0e68aa2b8c24aff7a4d291d173a2d251013203b36429aa6e0f2685ab8c24a7a61509aa6e0	8	Tinted Theming
breeze	Breeze		31363b31363b464a4feff0f1b7bebf1d99f39b59b611d116f674003e43484e52561013202c506b1d99f3ed151511d1169ba5a61d99f3	8	Tinted Theming
brewer	Brewer		0c0d0e2e2f301f2021b7b8b99596973182bd756bb131a354e6550d18191a262728101320162b3c3182bde31a1c31a3547374753182bd	8	Tinted Theming
bright	Bright		000000303030191919e0e0e0d0d0d06fb3d2d381c3a1c659fc6d241010102222221013201d2f376fb3d2fb0120a1c659b0b0b06fb3d2	8	Tinted Theming
broadcast	Broadcast		2b2b2b000000403f3ee6e1dc9898986d9cbed0d0ff519f50ffd24a3838374746461013203c48516d9cbeda4939519f506565656d9cbe	8	Tinted Theming
brogrammer	Brogrammer		1f1f1f2a2a2b333435d6dbe53b8dd45350b90f7ddbf3bd09de352e2c2c2d3a3b3dffffff2d2c475350b9d6dbe5f3bd09ecba0f5350b9	8	Tinted Theming
brushtrees	Brush Trees	e3efefc9dbdcd2dfe04c5b635c6e76868cb3b386b287b386d8bba2d8e5e5ccd9da101320cbd5df868cb3b3868687b38698afb5868cb3	485867546673586775d8e2e4beced1868cb3b386b287b386d8bba25262705e6d7a10132058667b868cb3b3868687b3868299a1868cb3	8	Tinted Theming
builtin	Builtin	fffffff0f0f0e3e3e30000007474740000bbbb00bb00bb00bbbb00edededd9d9d9ffffffbdbded0000bbbb000000bb006e6e6e0000bb	000000000000151515bbbbbb8888880000bbbb00bb00bb00bbbb000d0d0d1c1c1cffffff0000310000bbbb000000bb006e6e6e0000bb	8	Tinted Theming
builtin-pastel-dark	Builtin Pastel Dark		0000004a4a4a151515bbbbbbb5b5b596cafdff73fda7ff60ffffb60d0d0d1c1c1c10132027354296cafdff6b60a7ff6098989896cafd	8	Tinted Theming
builtin-solarized	Builtin Solarized	fdf6e3f3eddbebe5d4595c5768736e268bd2d33682859900b58900f2ebd9e4dfce101320c5dadf268bd2dc322f8599003b5a5d268bd2	002b36073642143b43b2b8ad83928d268bd2d33682859900b589000c353e1b40481013200a445f268bd2dc322f8599003b5a5d268bd2	8	Tinted Theming
builtin-tango-dark	Builtin Tango Dark		0000000000001c1c1cffffff9397913464a474507a4e9a05c4a000121212262626ffffff0e1a2b3464a4cc00004e9a057377723464a4	8	Tinted Theming
cacao	Cacao		160f0c2419132d2520e8d6c4af9b8ba89ad0ce8ab09ac97ac77b4a251d19362d281013203c333fa89ad0e0705c9ac97a766052a89ad0	8	Tinted Theming
carbonfox	Carbonfox		1616162525252e2e2ff2f4f881828478a9ffbe95ff25be6a3ddbd92526263737381013202f3c5378a9ffee539625be6a48484878a9ff	8	Nightfox|Tinted Theming
caroline	Caroline		1c12132216172b1d1ca87569a57367684c59a63650806c61a63650261919312120ffffff302125684c59c24f57806c616d4745684c59	8	Tinted Theming
catppuccin-frappe	Catppuccin Frappe		303446292c3c414559c6d0f5949cbb8caaeeca9ee6a6d189ef9f763b3f52474b601013204853728caaeee78284a6d18951576d8caaee	8	Catppuccin|Tinted Theming
catppuccin-latte	Catppuccin Latte	eff1f5e6e9efdddfe64c4f69696c831e66f58839ef40a02bfe640be4e6ebd7d9e0ffffffb9cdf51e66f5d20f3940a02bbcc0cc1e66f5		8	Catppuccin|Tinted Theming
catppuccin-macchiato	Catppuccin Macchiato		24273a1e2030363a4fcad3f5878eaa8aadf4c6a0f6a6da95f5a97f3033473d41561013203f4a6a8aadf4ed8796a6da95494d648aadf4	8	Catppuccin|Tinted Theming
catppuccin-mocha	Catppuccin Mocha		1e1e2e181825313244cdd6f481869e89b4facba6f7a6e3a1fab3872a2b3c383a4c1013203a456389b4faf38ba8a6e3a145475a89b4fa	8	Catppuccin|Tinted Theming
cerulean-signal	Cerulean Signal	f7f9fceef4fbe0e2e6232b38566579006fa8a0007d17795e9a4f00e8ebeed7dadfffffffb7d5e6006fa8b4233d17795e637287006fa8	101722131c29262e39dce6f2aab8ca7dd3ffff74d470e1b0f5a35c1e25312f36411013202c485b7dd3ffff8a9a70e1b08fa0b57dd3ff	8	Tinted Theming
chalk	Chalk		1515152020202a2a2ad0d0d0b0b0b06fc2efe1a3eeacc267eda9872222223131311013202c424e6fc2effb9fb1acc2675050506fc2ef	8	Tinted Theming
chalkboard	Chalkboard		29262f0000003c3b44d9e6f28d8f907372c3c372c272c373c2c37235333d43434c1013203c3a557372c3c3737272c3735b5b5b7372c3	8	Tinted Theming
challenger-deep	Challenger Deep		1e1c31141127313245cbe1e78289a465b2ff906cff62d196ffb3782a2a3e383a4c10132030436765b2ffff545862d1966a6c8a65b2ff	8	Tinted Theming
charcoal	Charcoal	cabda0bcad8cbaad91382e1b110e06251e0f382e1b110e06110e06c0b397b4a88cffffff9f947a251e0f382e1b110e06645538251e0f	0f0b05231b0e231c13c3a983a88c62c3a983a88c62dec8a7dec8a71c160e2a23181013203e3426c3a983a88c62dec8a757462cc3a983	8	Tinted Theming
chicago-day	Chicago Day	e8f0ead1e0d7d4ded7364c404b5a51522398e27ea6009b3af9461cdce5decdd7d1ffffffc1bbd5522398c60c30009b3a8a9a91522398		8	Tinted Theming
chicago-night	Chicago Night		1e2a242a3b322d3a33a7b8af8a9a91522398e27ea6009b3af9461c28342e333f39ffffff2c2842522398c60c30009b3a5f7368522398	8	Tinted Theming
chinoiserie	Chinoiserie	ffffffe0e0e0ebeae94a4035837366815c94c08eaf428675fb8b05f2f2f1e4e2e1ffffffded5e3815c94c0485142867580766e815c94		8	Tinted Theming
chinoiserie-midnight	Chinoiserie Midnight		1d1d1d2828282f3031c4cbcfbdaead81a2a2cf8997aeb831fc8c2329292936373810132037404081a2a2ed5a56aeb83191807281a2a2	8	Tinted Theming
chinoiserie-morandi	Chinoiserie Morandi		1d1d1d2828282f3031c4cbcfbdaead839ec998a1d88ca07bff937f292929363738101320383f4a839ec9c060618ca07b918072839ec9	8	Tinted Theming
chinoiserie-night	Chinoiserie Night		1d1d1d2828282f3031c4cbcfbdaead8fb2c9be9db9b2cf87f4a83a2929293637381013203b444a8fb2c9f07c82b2cf879180728fb2c9	8	Tinted Theming
ciapre	Ciapre		181c27181818292b30aea47a8a846c566d8c724c7c48513bcc8a3e23262d2f3033ffffff283141566d8c80000948513b6b685f566d8c	8	Tinted Theming
circus	Circus		191919202020292929a7a7a7848484639ee4b888e284b97c4bb1a72323232e2e2e1013202c3c4e639ee4dc657d84b97c5f5a60639ee4	8	Tinted Theming
classic	Classic	f5f5f5e0e0e0dfdfdf3030305050506a9fb5aa759f90a959d28445e7e7e7d7d7d7101320d1dfe46a9fb5ac414290a959b0b0b06a9fb5	1515152020202a2a2ad0d0d0b0b0b06a9fb5aa759f90a959d284452222223131311013202b393f6a9fb5ac414290a9595050506a9fb5	8	Tinted Theming
cobalt-neon	Cobalt Neon		142838142630223f418ff586dd9e9c8ff586781aa03aa5ffe9e75c1d363d264744101320345d4c8ff586ff23203aa5ffeeca928ff586	8	Tinted Theming
cobalt2	Cobalt2		1226370000002c3e4dffffff8e8e8e1460d2ff005d37dd21fee409233545364755ffffff13355f1460d2ff000037dd216e6e6e1460d2	8	Tinted Theming
codeschool	Codeschool		232c311c3657313a3e9ea7a68c9294484d79c5982023798643820d2c3539353e43ffffff2d3544484d792a54912379863f4944484d79	8	Tinted Theming
colors	Colors		111111333333242424bbbbbb9999990074d9b10dc92ecc40ff851b1d1d1d2b2b2bffffff0d2b450074d9ff41362ecc407777770074d9	8	Tinted Theming
corduroy	Corduroy		1d1920261e2a302c33cdc8d08b7f8fd27f91c285b24b8686e99d9029252c37333a1013204c343dd27f91e062784b86866f6373d27f91	8	Tinted Theming
crayon-pony-fish	Crayon Pony Fish		1406072a1a1c22141695868c88787d8b87af682e50579523aa301b1d0f1027191b1013203328338b87af90002a5795234734388b87af	8	Tinted Theming
cupcake	Cupcake	fbf1f2f2f1f4eae0e3615a6a726b7b7297b9bb99b4a3b367ebb790f0e6e8e4dade101320d7dae37297b9d57e85a3b367bfb9c67297b9		8	Tinted Theming
cupertino	Cupertino	ffffffd3d3d3eaeaea4040407676760000ffa90d91007400eb8500f2f2f2e2e2e2ffffffbdbdff0000ffc41a150074008080800000ff		8	Tinted Theming
cyberdyne	Cyberdyne		151144080808132b4d00ff928f8f8f0071cfff8ffd00c172d2a700142249123550ffffff102a680071cfff827200c1725e5e5e0071cf	8	Tinted Theming
cyberpunk	Cyberpunk		0000002b2b2b181816dcdccc8b89894c83ffff149361ce3cffa5000f0f0e21211f1013201422424c83ffff000061ce3c4f4f4f4c83ff	8	Tinted Theming
da-one-black	Da One Black		0000002828281c1c1cffffffc8c8c86bb8ffe799ff98c379ffc3871212122626261013201c30426bb8fffa788398c3798888886bb8ff	8	Da One|Tinted Theming
da-one-gray	Da One Gray		181818282828313131ffffffc8c8c86bb8ffe799ff98c379ffc3872828283b3b3b1013202e42546bb8fffa788398c3798888886bb8ff	8	Da One|Tinted Theming
da-one-ocean	Da One Ocean		17172622273d31313effffffc8c8c86bb8ffe799ff98c379ffc3872727353a3a471013202d415e6bb8fffa788398c379878d966bb8ff	8	Da One|Tinted Theming
da-one-paper	Da One Paper	faf0dcc8c8c8e1d8c61818182828285890f8c173d176a85dff9470eae1ced8d0bf101320d0d7e35890f8de5d6e76a85d5858585890f8		8	Da One|Tinted Theming
da-one-sea	Da One Sea		22273d3740593a3f52ffffffc8c8c86bb8ffe799ff98c379ffc38731364b43475a101320354d6f6bb8fffa788398c379878d966bb8ff	8	Da One|Tinted Theming
da-one-white	Da One White	ffffffc8c8c8e6e6e61818182828285890f8c173d176a85dff9470efefefdcdcdc101320d4e2fd5890f8de5d6e76a85d5858585890f8		8	Da One|Tinted Theming
daisyui	daisyUI	fffffff8f8f8e6e6e618181b747476422ad5422ad5956f0ca16822efefefdcdcddffffffcec8f4422ad5ff627d00d3907474763a27b4	1d232a191e24343b41ecf9ff99a3aa605dff7c7cfffcb700fd9e262b32393c434affffff2e3261605dffff627d00d39099a3aa7979ff	8	daisyUI
daisyui-abyss	Abyss		001e2900111d1c3237ffd6a7998c75bdff00bdff00ffbf00fb9d18122b32263a3c10132031591ebdff00f04e4f01df72998c75c9f81e	8	daisyUI
daisyui-acid	Acid	f8f8f8eeeeeedddddd000000636363ff00ffbf00bf807100995f00e7e7e7d3d3d3101320fab8faff00ffff000000ff8a636363c700c7		8	daisyUI
daisyui-aqua	Aqua		1a368b1624552b4998b8e6fe82abd713ecf313ecf3cca36ad59d7025429332509c1013201865a613ecf3ff726518a34a82abd731ebf5	8	daisyUI
daisyui-autumn	Autumn	f1f1f1dbdbdbd9d9d91414146c6c6c8c03278c03279e5a15ba4b15e2e2e2d0d0d0ffffffd7b3bc8c0327d400144993806c6c6c760624		8	daisyUI
daisyui-black	Black		000000141414181818d6d6d68080803a3a3a787878ffff00ffb3000f0f0f202020ffffff0f0f0f3a3a3aff0301028002808080767676	8	daisyUI
daisyui-bumblebee	Bumblebee	fffffff5f5f5e5e5e5161616737373fdc7008a6f0b956f0aa1681befefefdcdcdc101320fef0bdfdc700ff626600d390737373876d0b		8	daisyUI
daisyui-business	Business		2020201c1c1c333333cdcdcd8888881c4e80748ea7dbae5acd8c4e2c2c2c3a3a3affffff1f2c391c4e80ac3e316bb187888888768fa7	8	daisyUI
daisyui-caramel-latte	Caramel Latte	fff7edfeecd3f1e0d47c2808a06248000000000000a95a05b05711f6e9ddebd8cbffffffbdb7af000000ff6266006044a06248160701		8	daisyUI
daisyui-cmyk	CMYK	ffffffeeeeeee5e5e516161673737345aeee3579a2ad612bb7572defefefdcdcdc101320cfeafb45aeeee93f33823290737373357aa4		8	daisyUI
daisyui-coffee	Coffee		261b251e151d372a2cc59f61a28254db924cdb924cffd260fec06a3124293e2f2e101320553a2fdb924cfc95819db787a28254d79450	8	daisyUI
daisyui-corporate	Corporate	ffffffe8e8e8e6e6e8181a2a74767f0082ce0278be8b7115976924efeff0dcdddf101320bddff20082ceff626600a43b74767f046fb0		8	daisyUI
daisyui-cupcake	daisyUI Cupcake	faf7f5efeae6e3dee029133479697d44ebd335747c956917ac5c23ebe7e7dbd5d8101320cbf4ec44ebd3fe1c5500ba7b79697d35747c		8	daisyUI
daisyui-cyberpunk	daisyUI Cyberpunk	fff248f7e83ae3d74000000066611dff6596a64262805f00995f11ede143d9ce3d101320ffcd5cff6596ff586100a96e66611db24769		8	daisyUI
daisyui-dim	Dim		2a303c24293339414db2ccd6879aa49fe88d9fe88defd057f4c66b343b473e47531013204860519fe88dffae9b62efbd879aa4a2e39a	8	daisyUI
daisyui-emerald	Emerald	ffffffe8e8e8e9eaeb333c4d71778266cc8a4a7d6885702e996e35f1f1f3e0e2e4101320d7f2e166cc8aff586100a96e7177824a7d69		8	daisyUI
daisyui-fantasy	Fantasy	ffffffe8e8e8e6e7e91f293770767f6d00766d0076846c1e9a6a29eff0f1dddfe1ffffffd9bddb6d0076ff586100a96e70767f5f076b		8	daisyUI
daisyui-forest	Forest		1b17171612122e2b2bcac9c98482821fb8541fb854ffbe00ff9f1d2723233532321013201c41271fb854ff586100a96e8482823ebb69	8	daisyUI
daisyui-garden	Garden	e9e7e7d4d2d2d1cfcf100f0f676565fe0075c3045c7c5e08885716dad8d8c8c7c7101320eeabc9fe0075ff586100a96e676565c9045f		8	daisyUI
daisyui-halloween	Halloween		1b18160b09082f2c2acdcdcd868584ff8f00ff8f00d97708e16c1b272523363331101320563710ff8f00f3524818a34a868584f69a25	8	daisyUI
daisyui-lemonade	Lemonade	f8fdefe1e6d9dfe4d715161470726c4194003a81037675627a7365e8ede0d6dace101320c8e2b1419400efc6c2b9dbc670726c397d04		8	daisyUI
daisyui-lo-fi	Lo-Fi	fffffff5f5f5e3e3e30000006666660d0d0d0d0d0d8c713a8c673eedededd9d9d9ffffffc0c0c00d0d0dff918169fec36666660b0b0b		8	daisyUI
daisyui-luxury	Luxury		09090b171618201a12dca54d997338ffffffffffffe2d563ebb66718141029201510132049494affffffff6f6f87d03a997338f9efdf	8	daisyUI
daisyui-night	Night		0f172a0c1425232b3cc9cbd07f838e3abdf73abdf7f4bf51f6a7611c24362b32431013201a425f3abdf7fb70852fd4bf7f838e54c0f0	8	daisyUI
daisyui-pastel	Pastel	fffffff9fafbe5e5e5161616737373e9d4ff756c7f966e43966a4cefefefdcdcdc101320f9f4ffe9d4ffff9fa07af1a7737373756c7f		8	daisyUI
daisyui-retro	Retro	ece3cae4d8b4dfd0b479320590562dff9fa09b4d2cb03b03b23f11e4d7bcdbc8ac101320f1d1bfff9fa0ff626600776f90562d9a4d2b		8	daisyUI
daisyui-silk	daisyUI Silk	f7f5f3f3ede9e4e2e04b4743716e6a1c1c291c1c297c6c52866b55ebe9e7dddbd9ffffffbebdbe1c1c29ff7878afd89e716e6a24242e		8	daisyUI
daisyui-sunset	Sunset		121c220e171e222d359fb9d0728798ff865bff865bf1c892f5c49f1c272e27343c101320503831ff865bffbbbdaddfad728798ee8f70	8	daisyUI
daisyui-synthwave	Synthwave		09002f120b3d1a1346a1b1ff6d75b8f861b4f861b4fede1cf9c538140c3e201b4e101320471952f861b4ec8c7800d3bb6d75b8e86fc2	8	daisyUI
daisyui-valentine	Valentine	fcf2f8f9e4f0f6d7e7c5005ace2773f43098d81373d62940d62044f8e1edf4cee0101320fac0dff43098f828345ce8b3ce2773d71271		8	daisyUI
daisyui-winter	Winter	fffffff2f7fee9ecef394e6a64758b0069ff0069ff7077836f707ef1f3f5e1e4e9ffffffbdd8ff0069ffe58b8b81cfd164758b0a64e4		8	daisyUI
daisyui-wireframe	Wireframe	fffffff5f5f5e5e5e5161616737373d4d4d4757575963b00982b05efefefdcdcdc101320f4f4f4d4d4d49d0410006044737373747474		8	daisyUI
danqing	DanQing	fcfefdecf6f2eaedeb5a605d6e7672b0a4e3cca4e38ab361b38a61f1f3f2e4e6e5101320e8e7f6b0a4e3f9906f8ab361cad8d2b0a4e3	2d302f434846414544e0f0efcad8d2b0a4e3cca4e38ab361b38a613a3d3c484d4c1013204f4e5eb0a4e3f9906f8ab3619da8a3b0a4e3	8	Tinted Theming
darcula	Darcula		2b2b2b323232393a3ca9b7c6a4a3a39876aacc78326a87596897573435363e4042101320473f4c9876aa4eade56a87596063669876aa	8	Tinted Theming
dark-plus	Dark Plus		0e0e0e000000222222c5c5c5a5a5a52472c8bc3fbc0dbc79e5e5101b1b1b292929ffffff14283e2472c8cd31310dbc798585852472c8	8	Tinted Theming
darkmoss	Darkmoss		171e1f252c2d2a312ec7c7a5818f804980919bc0c8499180e6db74232a28313733ffffff24373d498091ff4658499180555e5f498091	8	Tinted Theming
darktooth	Darktooth		1d202132302f2c2d2ca899849384750d66788f467395c085fe8625272828323230ffffff1932380d6678fb543f95c085665c540d6678	8	Tinted Theming
darkviolet	Dark Violet		000000231a40130f19b08ae600ff004136d97e5ce64595e6bb66cc0c0a101a1523ffffff110e384136d9a82ee64595e65933804136d9	8	Tinted Theming
dawnfox	Dawnfox	faf4edebe0dfe8e2e05752796f6a8a286983907aa9618774d7827eefe9e5e2dcdcffffffc3d0d1286983b4637a6187745f5695286983		8	Nightfox|Tinted Theming
dayfox	Dayfox	f6f2eedbd1dde2dcde3d2b5a824d5b2848a96e33ce396847955f61e9e4e4dad4d8ffffffc0c6dc2848a9a5222f396847534c452848a9		8	Nightfox|Tinted Theming
decaf	Decaf		2d2d2d3939393e3e3eccccccb4b7b490bee1efb3f7beda78ffbf7038383845454510132047535c90bee1ff7f7bbeda7877777790bee1	8	Tinted Theming
deep	Deep		0808080000001e1e1ecdcdcd9999995665feaf51d91cd815d9bc25161616262626ffffff1c20485665fed600051cd8157676765665fe	8	Tinted Theming
deep-oceanic-next	Deep Oceanic Next		001c1f002931173235d4e1e80093a3568ccf8b66d663b784e375520f2a2d203a3d10132016394d568ccfd3464d63b784004852568ccf	8	Tinted Theming
default	Default	f8f8f8e8e8e8e3e3e33838385858587cafc2ba8bafa1b56cdc9656ebebebdbdbdb101320d8e5ea7cafc2ab4642a1b56cb8b8b87cafc2	1818182828282d2d2dd8d8d8b8b8b87cafc2ba8bafa1b56cdc9656252525353535101320323f447cafc2ab4642a1b56c5858587cafc2	8	Tinted Theming
desert	Desert		3333334d4d4d494949ffffffa59984cd853fffdead98fb98f0e68c4141415252521013205b4836cd853fff2b2b98fb987d776ccd853f	8	Tinted Theming
digital-rain	Digital Rain		000000000f00001c0000ff009198935482af9472b464c83cc8642800120000260010132016222e5482afc85a4664c83c7c8d7c5482af	8	Tinted Theming
dimmed-monokai	Dimmed Monokai		1e1e1e3a3c432f2f2fb9bcbaa0a2a04e76a1855b8d869a3ac4a535292929353635ffffff2a35404e76a1be3e48869a3a9495934e76a1	8	Tinted Theming
dirtysea	Dirtysea	e0e0e0d0dad0c7c7c7000000202020007300000090730073006565d0d0d0bebebeffffffa6c4a6007300840000730073707070007300		8	Tinted Theming
doom-1337	Doom 1337		1919192525262e2e2ed4d4d4898989ffffffff5e5efbe3bffc9354262626353535101320555555ffffffff5e5e4688006d6d6d8cdaff	8	Doom Emacs
doom-acario	Doom Acario	f5f5f9e9e9f2dcdce00f10196b6c73009b7cd70000005f00d75f00e5e5e9d3d3d7101320b5ded9009b7cd70000005f004e4e4eaf8700	0d0e1604040822252dcedbe5818992d85f00d8344179d836d85f001b1c242a2d35101320422310d85f00d8344179d836767676d8b941	8	Doom Emacs
doom-earl-grey	Doom Earl Grey	fcfbf9f7f3eeebe9e7605a527670697686a983577d747b4d477a7bf1f0ede5e3e0101320d9dde47686a98f5652747b4d9e9a95605a52		8	Doom Emacs
doom-feather	Doom Feather	f0edf4e8e4eeded9e44a3b5e7266829783b1875faf5f8700008070e4e1ead7d2de101320d9d1e39783b1dc322f5f8700b4a5c7007daf	251d2f1a1521362e41c4b8d38e839b9783b19783b198be65da854830283a3d34481013204338519783b1ff6c6b98be65503f6551afef	8	Doom Emacs
doom-homage-black	Doom Homage Black		0000000b0c0c151517bbc2cf7478800170bfbbc2cfb4916db4916d0d0e0e1c1d1fffffff001d320170bfff6c6b98be6598be650170bf	8	Doom Emacs
doom-homage-white	Doom Homage White	fafafaf0f0f0e5e5e6383a426f7076014980383a428a3b3c8a3b3cecededdddddeffffffb9ccda014980e45649556b2f556b2f014980		8	Doom Emacs
doom-laserwave	Doom Laserwave		27212e1b17203f3945ffffffa9a6abeb64b940b4c4b4dce7ffb85b36313d47424d1013205a3252eb64b9964c7b74dfc491889beb64b9	8	Doom Emacs
doom-manegarm	Doom Manegarm		1c140818110724210a638b1e638b1effbf00ff4e00c5ad6bdbc077211c0a27260b101320574006ffbf00ff4e007cb518707a6aff7000	8	Doom Emacs
doom-miramare	Doom Miramare		2a24262420213f3835e6d6ac9b8f76d9bb80e6818387af87d3a0bc37302f463f3a101320584b3dd9bb80e6818387af875b5b5b87c095	8	Doom Emacs
doom-old-hope	Doom Old Hope		1c1d201516192f3033cbccd185868afedd38ea3d544fb3d8ee7b2928292c36373b101320574f26fedd38ea3d5478bd655b6268fedd38	8	Doom Emacs
doom-opera	Doom Opera	fafafaeeeeeee3e3e32a2a2a7171713b6ea83b6ea84f894c97365bebebebdbdbdbffffffc8d6e53b6ea899324b4f894cb1b1b129838d	323334222224464849eceff4a2a4a780a0c280a0c2a2bf8ab58dae3f40414e4f51101320464f5980a0c2c16069a2bf8a7575758ebcbb	8	Doom Emacs
doom-rouge	Doom Rouge		172030101828303946fafff69fa6a7b16e75b18bb1a3b09aeabe9a27303e39414e1013203f3442b16e75c6797ea3b09a64727df9b5ac	8	Doom Emacs
doom-vibrant	Doom Vibrant		2427302a2e38353841bbc2cf8b909c51afef51afef7bc275e690552f323b3b3e48101320304a6251afefff665c7bc27562686e5cefff	8	Doom Emacs
duskfox	Duskfox		2321362d2a4538364be0def48b87a2569fbac4a7e7a3be8cea9a97302e433f3d53101320304258569fbaeb6f92a3be8c47407d569fba	8	Nightfox|Tinted Theming
earthsong	Earthsong		2824201114173d362fe5c7a9a5917e1397b9d0623c84c44bf4ae2e352f2a443c351013202342481397b9c8413484c44b8577691397b9	8	Tinted Theming
edge	Edge	fafafae3e5e8e6e6e84747525e646f6587bfb870ce7c9f4beba31aededeedfdfe1101320d3dceb6587bfdb70707c9f4b9197a16587bf	262729313235353638afb2b595989d73b3e7d390e7a1bf78eba31a3031333b3c3e1013203a4b5a73b3e7e77171a1bf784a4c4f73b3e7	8	Tinted Theming
eighties	Eighties		2d2d2d3939393f3f3ed3d0c8a09f936699cccc99cc99cc99f991573938384645441013203c49566699ccf2777a99cc997473696699cc	8	Tinted Theming
eldritch	Eldritch		212337323449373b4cebfafaa1abe039ddfda48cf237f499f7c67f2f32453f435410132027536a39ddfdf16c7537f4997081d039ddfd	8	Tinted Theming
elemental	Elemental		21211c35352b2f2e2aa09b978d8882497f7d7e4e2e4799427f71102a2a2534332effffff2b3935497f7d97280f4799425f5d50497f7d	8	Tinted Theming
elementary	Elementary		181818242424303030efefef9c9c9c053a8ce4003859a413fdb40b272727383838ffffff132136053a8cd61b1559a413737373053a8c	8	Tinted Theming
embarcadero	Embarcadero		252a2f43474c363a3fbcbdc09ea0a24080d0a070d020c290ffcb3d3034393c40451013202c40594080d0ed5d8620c2907f82854080d0	8	Tinted Theming
embers	Embers	dbd6d1beb6aecac5c0433b325a50476d578282576d57826d828257d0cbc6c4bfb9ffffffbeb5bc6d5782826d5757826d8a80756d5782	16130f2c262026221da39a908a80756d578282576d57826d828257201c182b2722ffffff2d252d6d5782826d5757826d5a50476d5782	8	Tinted Theming
emil	Emil	efefefbebed2dadadc3131455050634713976916b60073a8d22a8be2e2e3d3d3d6ffffffc3b6d8471397f439790073a87c7c98471397		8	Tinted Theming
encom	ENCOM		00000000000000121000a5958888880081ffbc00ca008b00ffcf00000c0a0019161013200022420081ff9f0000008b006e6e6e0081ff	8	Tinted Theming
equilibrium	Equilibrium	f5f0e7e7e2d9e1ddd643474e5a5f660073b54e66b6637200bf3e05e9e4dcdad7d0ffffffb5d0da0073b5d0202363720073777f0073b5	0c1118181c221e2227afaba2949088008dd16a7fd27f8b00df5923171c2224282d101320093148008dd1f043397f8b007b776e008dd1	8	Tinted Theming
equilibrium-gray	Equilibrium Gray	f1f1f1e2e2e2dedede4747475e5e5e0073b54e66b6637200bf3e05e5e5e5d8d8d8ffffffb2d0e10073b5d020236372007777770073b5	1111111b1b1b222222ababab919191008dd16a7fd27f8b00df59231c1c1c2828281013200d3143008dd1f043397f8b00777777008dd1	8	Tinted Theming
eris	Eris		0a092013133a1717318089bd6d76ae258fc4c368f7a2faa8f7896812122b1c1c38101320112c4b258fc4f768a3a2faa8333773258fc4	8	Tinted Theming
espresso	Espresso		2d2d2d3939393e3e3eccccccb4b7b46c99bbd197d9a5c261f9a9593838384545451013203d49526c99bbd25252a5c2617777776c99bb	8	Tinted Theming
espresso-libre	Espresso Libre		2a211c0000003a302ab8a8989397910066ffc5656b1a921cefe43a342a253f352fffffff1f33570066ffcc00001a921c7377720066ff	8	Tinted Theming
eva	Eva		2a3b4d34495e394859b2b5b89ba4af15f4ee9c6cd366ff66ff99663444543e4d5d101320256b7715f4eec4676c66ff6655799c15f4ee	8	Tinted Theming
eva-dim	Eva Dim		2a3b4d34495e394859b2b5b89ba4af1ae1dc9c6cd35de561ff99663444543e4d5d1013202666721ae1dcc4676c5de56155799c1ae1dc	8	Tinted Theming
evenok-dark	Evenok Dark		000000202020171717d0d0d0b0b0b000aff29095ff54bc5cee81220f0f0f1f1f1f101320002e3f00aff2f5708a54bc5c50505000aff2	8	Tinted Theming
everforest-hard	Everforest Hard	fffbeff8f5e4edebe15c6a726776773a94c5df69ba8da101f57d26f4f1e6e7e5dc101320cce0e43a94c5f855528da101939f913a94c5	272e332e383c3a3f40d3c6aa9da9a07fbbb3d699b6a7c080e6987533393b4145451013203e53547fbbb3e67e80a7c0808592897fbbb3	8	Everforest|Tinted Theming
everforest-medium	Everforest Medium	fdf6e3f4f0d9ebe7d75c6a726674763a94c5df69ba8da101f57d26f2ecdbe5e1d2101320cadddb3a94c5f855528da101939f913a94c5	2d353b343f443b4347aab3ac949e957fbbb3d699b6a7c080e69875363e4340484c10132042585a7fbbb3e67e80a7c0804752587fbbb3	8	Everforest|Tinted Theming
everforest-soft	Everforest Soft	f3ead3eee7cee2dcc85c6a725e6c733a94c5df69ba8da101f57d26e8e1ccdcd7c4101320c3d4cf3a94c5f855528da101939f913a94c5	333c433a464c454b4ed3c6aa9da9a07fbbb3d699b6a7c080e698753e464a4b5152101320475d607fbbb3e67e80a7c0808592897fbbb3	8	Everforest|Tinted Theming
fideloper	Fideloper		282f32282f323c4245dbdae09297942e78c1c0226eedb7abb7aa9a353b3e43494cffffff2a42572e78c1ca1d2cedb7ab4150502e78c1	8	Tinted Theming
firefox-dev	Firefox Dev		0e10110027311a1e217c8fa46f7e83359ddfd75cff5eb83ca5770516191b1f2327101320183547359ddfe638535eb83c374d53359ddf	8	Tinted Theming
fish-tank	Fish Tank		22243603063c383a4cecf0feaca496525fb8976f81abf157fdcd5e303244404354ffffff2e3358525fb8c60049abf1578c7f63525fb8	8	Tinted Theming
flat	Flat		2c3e5034495e405060e0e0e0bdc3c73498db9b59b62ecc71e67e2239495a4756661013202e55743498dbe74c3c2ecc7195a5a63498db	8	Tinted Theming
flatland	Flatland		1c1e201c1d192d3337b8dbef8d8e8b4f96be695abb9ed264f3ef6d272b2e333a3f101320293d494f96bef182389ed2645455524f96be	8	Tinted Theming
floraverse	Floraverse		0e0c1508002e252227dbd1b9937f821d6da1b7077e5d731acd751c1c1a202d2a2effffff1225391d6da164002c5d731a634e671d6da1	8	Tinted Theming
forest-blue	Forest Blue		0515193333331d2a2de2d8cd8f8a858ed0ce5e468c92d3a21a8d631423262632341013202946488ed0cef8818e92d3a26663618ed0ce	8	Tinted Theming
framer	Framer		1818181515152c2c2cd0d0d0b9b9b920bcfcba8cfc32ccdcfc47692525253434341013201a435320bcfcfd886b32ccdc74747420bcfc	8	Tinted Theming
front-end-delight	Front End Delight		1b1b1d2424262b2b2dadadad85ac8c2c70b7f02d4e565746f9761d252527313133ffffff1f31452c70b7f8501a56574671ac7c2c70b7	8	Tinted Theming
fruit-soda	Fruit Soda	f1ecf1e0dee0dfdbdf5151516a696a2931df611fce47f74cfe6d08e6e1e6d9d5d9ffffffbdbbec2931dffe3e3147f74cb5b4b62931df		8	Tinted Theming
fun-forrest	Fun Forrest		24120000000038250bdec165ad955c4698a28c4231909b00bd8a13311e07402c0f1013202d352a4698a2d5252b909b00957f584698a2	8	Tinted Theming
galaxy	Galaxy		1c283600000035404cffffff8e8e8e589cf5934d9520af89fdba292c37443e48541013202c4668589cf5f9555f20af896e6e6e589cf5	8	Tinted Theming
gigavolt	Gigavolt		2021262d303d36373be9e7e1cad3ff40bfffae94f9f2e6a919f9882e2f333e3f42101320284a5e40bfffff661af2e6a9a1d2e640bfff	8	Tinted Theming
github-colorblind	Github Colorblind	fffffff6f8fae6e7e71f232859636e0969da8250df0550ae953800eff0f0dddedfffffffbfd8f50969dabc4c000550ae818b980969da	0d1117151b23262a30f0f6fc9198a158a6ffbe8fff58a6ffffa6571d21272f333910132021385358a6fff0883e58a6ff656c7658a6ff	8	GitHub|Tinted Theming
github-dark-dimmed	Github Dark Dimmed		212830262c36343b43d1d7e09198a1539bf5b083f057ab5af69d502d343c3b424a1013202e4663539bf5f4706757ab5a656c76539bf5	8	GitHub|Tinted Theming
github-high-contrast	Github High Contrast	fffffff6f8fae3e3e401040959636e0349b4622cbc024c1a702c00ededeed9d9daffffffbdd0ec0349b4a0111f024c1a818b980349b4	0d1117151b2323272dd1d7e09198a171b7ffcb9eff28d751ffb7571b1f252a2f35101320273c5371b7ffff949228d751656c7671b7ff	8	GitHub|Tinted Theming
google	Google	ffffffe0e0e0e9e9ea373b417577783971eda36ac7198844f96a38f1f1f2e1e2e3ffffffccdafa3971edcc342b198844b4b7b43971ed	1d1f21282a2e2f3233c5c8c6b4b7b43971eda36ac7198844f96a38292b2d36383affffff2434563971edcc342b1988449698963971ed	8	Tinted Theming
gotham	Gotham		0c101411151c141f25599cab498695195466888ca633859ed26937111a1f18252bffffff0f2229195466c2312733859e0a3749195466	8	Tinted Theming
grape	Grape		1614232d283e2523319f9fa1827f8b487cf48c35c81fa91b8ddc1f201e2c2b2936101320232f59487cf4ec21601fa91b696377487cf4	8	Tinted Theming
grayscale	Grayscale	f7f7f7e3e3e3e4e4e44646465252526868687474748e8e8e999999ebebebdcdcdcffffffd2d2d26868687c7c7c8e8e8eababab686868	101010252525232323b9b9b9ababab6868687474748e8e8e9999991c1c1c292929ffffff2727276868687c7c7c8e8e8e525252686868	8	Tinted Theming
greenscreen	Green Screen		00110000330000240000bb0000990000990000bb0000bb00009900001d00002b0010132000340000990000770000bb00007700009900	8	Tinted Theming
gruber	Gruber		181818453d41303031f4f4ffe4e4ef96a6c89e95c773c936c73c3f27272839393b101320393d4696a6c8f4384173c93652494e96a6c8	8	Tinted Theming
gruvbox-dark-medium-forest	Gruvbox Dark Medium (Forest)		2828283c38363b3935d5c4a1bdae93b8bb2696bda2b8bb26fe8019343330423f3a1013204d4e27b8bb26fb4934b8bb26665c50b8bb26	8	Gruvbox|Tinted Theming
gruvbox-dark-pale	Gruvbox dark, pale		2626263a3a3a3a3632dab99794949483adadd485adafaf00ff870033302e413c371013203e494983adadd75f5fafaf008a8a8a83adad	8	Gruvbox|Tinted Theming
gruvbox-hard	Gruvbox, hard	f9f5d7ebdbb2e4e0c53c3836665c540766788f3f7179740eaf3a03ece8ccddd9bfffffffbad0be0766789d000679740ebdae93076678	1d20213c3836343531ebdbb2bdae9383a598d3869bb8bb26fe80192b2d2b3c3c3710132038434083a598fb4934b8bb26665c5483a598	8	Gruvbox|Tinted Theming
gruvbox-material-hard	Gruvbox Material, Hard	f9f5d7fbf1c7e9e2c565473583695345707a945e806c782ec35e0aefe9cce3dbbfffffffcad2bf45707ac14a4a6c782ea8998445707a	2020202a282735322eddc7a1bdae937daea3d3869ba9b665e78a4e2d2c293c39331013203845427daea3ea6962a9b6655a524c7daea3	8	Gruvbox|Tinted Theming
gruvbox-material-medium	Gruvbox Material, Medium	fbf1c7f2e5bcebdeb7654735665c5445707a945e806c782ec35e0af0e5bde5d8b1ffffffcccfb345707ac14a4a6c782ebdae9345707a	29282832302f3d3935ddc7a1bdae937daea3d3869ba9b665e78a4e36333044403a1013203f4b487daea3ea6962a9b665665c547daea3	8	Gruvbox|Tinted Theming
gruvbox-material-soft	Gruvbox Material, Soft	f2e5bcebdbb2e2d4ad654735665c5445707a945e806c782ec35e0ae8dab3ddcda8ffffffc5c7ab45707ac14a4a6c782ea8998445707a	32302f3c383645413cddc7a1bdae937daea3d3869ba9b665e78a4e3e3b374c474010132046514d7daea3ea6962a9b6657c6f647daea3	8	Gruvbox|Tinted Theming
gruvbox-medium	Gruvbox, medium	fbf1c7ebdbb2e8dfb9504945665c540766788f3f7179740eaf3a03efe5bee1d8b4ffffffbccdb20766789d000679740ebdae93076678	2828283c38363b3935d5c4a1bdae9383a598d3869bb8bb26fe8019343330423f3a10132040494583a598fb4934b8bb26665c5483a598	8	Gruvbox|Tinted Theming
gruvbox-soft	Gruvbox, soft	f2e5bcebdbb2e0d4af504945665c540766788f3f7179740eaf3a03e7dab4daceaaffffffb5c4aa0766789d000679740ebdae93076678	32302f3c383644403cd5c4a1bdae9383a598d3869bb8bb26fe80193d3a374a4640101320474e4a83a598fb4934b8bb26665c5483a598	8	Gruvbox|Tinted Theming
hacktober	Hacktober		141414191918282828c9c9c98e8c88206ec5864651587744d089492121212f2f2fffffff172b42206ec5b345385877445d5b59206ec5	8	Tinted Theming
hardcore	Hardcore		212121303030343434cdcdcd8c8c8c66d9ef9e6ffea6e22efd971f2d2d2d3b3b3b10132033515766d9eff92672a6e22e4a4a4a66d9ef	8	Tinted Theming
hardhacker	Hardhacker		211e2a2c273736333fe4dee98f87a295a6f4ff79c6b1f2a7f4b8702f2b373e3b471013203f415f95a6f4e965a5b1f2a76e678095a6f4	8	Tinted Theming
harmonic16	Harmonic16	f7f9fbe5ebf1e3e8ed405c7958748f8b56bfbf568b56bf8bbfbf56eaeef2dce1e8ffffffdbcfeb8b56bfbf8b5656bf8baabcce8b56bf	0b1c2c223b54203040cbd6e2aabcce8b56bfbf568b56bf8bbfbf56182939283847ffffff2c2b528b56bfbf8b5656bf8b627e998b56bf	8	Tinted Theming
heetch	Heetch	feffffdedae2ecebef5a496e7b6d8b5ba2b68f6c975bb66abd0152f3f2f5e5e4e9101320d4e7ec5ba2b6f800595bb66a9c92a85ba2b6	1901343925512b1544bdb6c59c92a8bd015282034cc336785ba2b6240e3e321c4affffff44013cbd015227d9d5c336787b6d8bbd0152	8	Tinted Theming
helios	Helios		1d2021383c3e313435d5d5d5cdcdcd1e8bacbe426488b92deb84132a2d2e393b3c1013201d3c451e8bacd7263888b92d6f75791e8bac	8	Tinted Theming
helsinki	Helsinki	f8fafeedeef1e6e7e9544d40767268b55a0f3e9d21733d9a268da6edeef1dfe0e2ffffffe7d0c0b55a0f1faa9e733d9ab0a999b55a0f		8	Tinted Theming
highway	Highway		21222400000037383aedededa49e9b006ab36a2674128033ffca3d2f3032404042ffffff183549006ab3cf0d17128033807672006ab3	8	Tinted Theming
hipster-green	Hipster Green		0f0a050000001c1e0b84c138929292246db2b200b200a600bebe0017170921250dffffff142432246db2b6204a00a6007c7c7c246db2	8	Tinted Theming
hivacruz	Hivacruz		1325372027462b3a4aede4e4868da73d8fd16679ccac9739c08b302232433442511013201e415f3d8fd1c94922ac9739767d9c3d8fd1	8	Tinted Theming
homebrew	Homebrew		000000000000001c0000ff009292920000b2b200b200a600999900001200002600ffffff00002e0000b299000000a6007c7c7c0000b2	8	Tinted Theming
hopscotch	Hopscotch		322931433b42413840b9b5b89894981290bfc85e7c8fc13efd8b193b333a463e451013202a44561290bfdd464c8fc13e7973791290bf	8	Tinted Theming
horizon	Horizon	fdf0edfadad1e2d6d406060c716b6bda103f1d899194e1b0f6661eece0ddd8cdcbfffffff4b6c0da103ff7939b94e1b0bdb3b1da103f	1c1e2623253030323ad5d8da9da0a2df5273b072d1efaf8ee58d7d292b33383a411013204f2c3adf5273e93c58efaf8e6f6f70df5273	8	Tinted Theming
horizon-terminal	Horizon Terminal	fdf0edfadad1e2d6d406060c716b6b26bbd9ee64ac29d398f9cec3ece0ddd8cdcb101320c5e2e826bbd9e9567829d398bdb3b126bbd9	1c1e2623253030323ad5d8da9da0a226bbd9ee64ac29d398fab795292b33383a411013201f475526bbd9e9567829d3986f6f7026bbd9	8	Tinted Theming
humanoid	Humanoid	f8f8f2efefe9e1e1dc23262960615d0082c9700f98388e3cff3d00e9e9e4d8d8d4101320b8d9e70082c9b0151a388e3cc0c0bd0082c9	232629333b3d3a3d3ff8f8f2c0c0bd00a6fbf15ee302d849ff95053235374346471013201a476000a6fbf1123502d84960615d00a6fb	8	Tinted Theming
hurtado	Hurtado		0000002c2c2c181818dbdbdb787878486387fc5ef0a5df55fbe74a0f0f0f212121ffffff131a23486387ff1b00a5df554e4e4e486387	8	Tinted Theming
hybrid	Hybrid		1617182a2e3328292ab7bcba8083836d90b0a07eabb3be5ae3b55e2123232e30301013202d36406d90b0b74d50b3be5a4344466d90b0	8	Tinted Theming
ia	iA	f6f6f6dededededede18181871717148bac2a9459838781cc43e18e6e6e6d5d5d5101320c9e6e848bac29c5a0238781c89898948bac2	1a1a1a2222222e2e2eccccccb8b8b88eccddb98eb283a471d8686826262635353510132038484d8eccddd8856883a4717676768eccdd	8	Tinted Theming
ic-green-ppl	IC-Green-PPL		2c2c2c01440140423fe0f1dc74ad7a2ec3b950a09641a63876a830393a38474a461013202d53512ec3b9fe263541a6383b843e2ec3b9	8	Tinted Theming
ic-orange-ppl	IC-Orange-PPL		2626260000003e3830ffcb83b48b59bd6c00fb5d00a3a900caae0035322d473f341013204d381cbd6c00c03900a3a9008f6c41bd6c00	8	Tinted Theming
icy	Icy Dark		0210120316190c1f215f949c4d838b00bcd400acc14dd0e1b3ebf209191c102427101320013d4400bcd416c1d94dd0e1052e3400bcd4	8	Tinted Theming
idle-toes	Idle Toes		323232323232494949ffffffa0a09f4098fff57fff7fe173ffc66d404040515151101320364d674098ffd252527fe1737979794098ff	8	Tinted Theming
irblack	IR Black		0000002424221b1b1bf1f1f1918f8896cbfeff73fda8ff60e9c06211111124242410132027354296cbfeff6c60a8ff606c6c6696cbfe	8	Tinted Theming
isotope	Isotope		000000404040171717d0d0d0c0c0c00066ffcc00ff33ff00ff99000f0f0f1f1f1fffffff001b420066ffff000033ff008080800066ff	8	Tinted Theming
jabuti	Jabuti		292a373435453a3c4ac0cbe38e95ad3fc6debe95ff3fdaa4efb9933435434042511013202f53623fc6deec6a883fdaa445475d3fc6de	8	Tinted Theming
jackie-brown	Jackie Brown		2c1c152c1d16432f18ffcc2f929292246db2cf5ec02baf2bbdbe003b28174c3619ffffff2a313e246db2ef57342baf2b7c7c7c246db2	8	Tinted Theming
japanesque	Japanesque		1d1d1d343835353534f7f6eca8aaa74c99d3a57fc47bb75be8b32a2c2c2b3e3e3c101320293d4c4c99d3ce3e607bb75b80827f4c99d3	8	Tinted Theming
jellybeans	Jellybeans		1212121e1e1e282828dededecdcdcdb1d8f6fbdaffbddeabffba7b2020203131311013203b454db1d8f6ffa1a1bddeabc5c5c5b1d8f6	8	Tinted Theming
jet-brains-darcula	Jet Brains Darcula		202020000000303030adadad8888884581ebfa54ff126e00c2c3002a2a2a3535351013202a39554581ebfa5355126e006b6b6b4581eb	8	Tinted Theming
kanagawa-dragon	Kanagawa Dragon		1816162827272b2a29c5c9c57b847b8ba4b0a292a38a9a7bb6927b242322323130101320363b3e8ba4b0c4746e8a9a7b625e5a8ba4b0	8	Tinted Theming
kanso	Kansō	f2f1efe2e1dfdbdbda22262d5454644d699b624c836f894eb35b79e3e3e1d3d3d2ffffffc7ced94d699be824246f894e6d6d694d699b	14171d1f1f26272b30c5c9c7a4a7a48ba4b08992a78a9a7ba292a32023292f3237101320333c438ba4b0c3404398bb6c75797f8ba4b0	8	Kansō
kanso-mist	Kansō Mist		22262d393b4434383ec5c9c7a4a7a48ba4b08992a78a9a7ba292a32d31383a3e441013203d474f8ba4b0c3404398bb6c75797f8ba4b0	8	Kansō
kanso-zen	Kansō Zen		090e131c1e251e2327c5c9c7a4a7a48ba4b08992a78a9a7ba292a3161b20252a2e1013202b353c8ba4b0c3404398bb6c75797f8ba4b0	8	Kansō
katy	Katy		292d3e34354e35394e959dcb8796b082aaffc792ea78c06ef78c6c313548393e53101320404e7082aaff6e98e178c06e676e9582aaff	8	Tinted Theming
kibble	Kibble		0e100a4a4a4a282924f7f7f79e959e3449d18400ff29cf13d8e30e1e201b31332effffff181f3e3449d1c7003129cf137c777c3449d1	8	Tinted Theming
kimber	Kimber		222222313131373738dedee788888b537c9c86cacd99c899476c882f2f303e3e40ffffff2f3942537c9cc88c8c99c899644646537c9c	8	Tinted Theming
kissa-latte	Kissa Latte	f5f4f0e8e7e3dddcd81f1c16746c623468a86438a03870508f5d22e6e5e1d5d4cfffffffc3d0dd3468a89e3e3e38705091887d3468a8		8	Tinted Theming
kissa-macchiato	Kissa Macchiato		1f1c1635322d37332dfaf0e6d4c4a87fa8d4b094cc8cb870da90502e2b25403c351013203840477fa8d4e877778cb870b8a48c7fa8d4	8	Tinted Theming
lab-fox	Lab Fox		2e2e2e2e2e2e454545ffffffa1a2a2db3b21380d753eb383fca1213d3d3d4d4d4dffffff5b312bdb3b21fc6d263eb383737373db3b21	8	Tinted Theming
lahabana	Lahabana		19191a29282a313133f7f1ff939098fd9353948ae37bd88ff0b09529282a3a393c101320543929fd9353fc618d7bd88f76747afd9353	8	Tinted Theming
laser	Laser		030d18161e271d0c2ef106e3bfbfbffed300ff8ffdb4fa7209b4bd140d26270c36101320444012fed300ff8272b4fa72a6a6a6fed300	8	Tinted Theming
later-this-evening	Later This Evening		2121212e2e2e2e2e2e9595958c8c8ca0b9d5bf92d5afba66e5af89292929323232101320424950a0b9d5d35a5fafba666f6f6fa0b9d5	8	Tinted Theming
lavandula	Lavandula		050014230045130f228884917974834f4a7f593f7e337e6f7f6f490e091d191427ffffff1813304f4a7f7c1525337e6f463c534f4a7f	8	Tinted Theming
lavense	Lavense		4c143e5b1f4b58244bbca3b2ab879ea3b7f3d0a4f080d16ef3a286541e465d294f101320633e6da3b7f3f49ab680d16e773764a3b7f3	8	Tinted Theming
lichen-chartreuse	Lichen Chartreuse	f5f7f2ecefe7dfe1dc2d302b4e5149356e8a6e56892f74628b5d27e7e9e4d7d9d4ffffffc3d3d7356e8aa347402f7462687161356e8a	1516131c1e1a2b2d29e0e5daa0a59878adc4bfa6d483bda5d5ad732324213335311013202f3d4178adc4e28b8283bda589928278adc4	8	Tinted Theming
lime	Lime		1a1a2f20203027273994948a87877f2b926f1b825f8cd97cff773a2323352c2c3d1013201e39402b926fff662a8cd97c3131402b926f	8	Tinted Theming
linux-vt	Linux VT		000000333333131313aaaaaa8888885555ffff55ff00aa00ff55550c0c0c1a1a1affffff1616425555ffaa000000aa005555555555ff	8	Tinted Theming
london	London	fffffff1f1f1e9e9e9333333767676666666777777444444444444f1f1f1e0e0e0ffffffd7d7d7666666333333444444333333666666		8	Tinted Theming
lovelace	Lovelace		1d1f28282a3636373ffdfdfd9fa0aa8897f4c574dd5adecdf2a2722d2f373f4048101320393e5d8897f4f37f975adecd7072818897f4	8	Tinted Theming
lumina-aurora	Lumina Aurora	f2faf9e9f4f3dae4e4163236647373425b7a754fa5026d43985022e3ecebd1dcdcffffffc4d1d8425b7a942a28026d43cdd8d7425b7a	0412120617171b2929d6e3e26d7f7fc5d8edbf9ef16cd79dfcb07c13212124313110132036454bc5d8edd86f666cd79d182a2ac5d8ed	8	Lumina|Tinted Theming
lumina-canopy	Lumina Canopy	f1f9efe9f3e6dae3d91e3323687467046aa765599e3375457b3c12e2ebe1d1dbd0ffffffb3d4dc046aa7860c2c337545cdd7cb046aa7	0c1b100f2014223126d8e3d67486779acaf1bfb8f399d0a4f6ae7c1a291e2b392e10132031494b9acaf1d5706899d0a42234279acaf1	8	Lumina|Tinted Theming
lumina-cherenkov	Lumina Cherenkov	f5f8ffedf1fbdde2ec1f2e536970800a4fcc7849c1227a3eb54a04e6eaf3d5dae5ffffffb8ccf20a4fcca32224227a3ed1d5df0a4fcc	02112903153019293fd7e7f56d83a04ca1ffc7aefe9ad8a6fba26f1120372231481013201536614ca1ffdb6c649ad8a61429464ca1ff	8	Lumina|Tinted Theming
lumina-dusk	Lumina Dusk	f6f3fef0ecfae0ddea2e2945716d7e3163ad7b46a43575458c491de8e5f1d8d5e2ffffffc3cee93163ad872423357545d4d0de3163ad	1a18251f1c2b302e3be0dcea8480939bbef2c1bbf0a0d1a9f5b2842826333835431013203c435a9bbef2d0746ca0d1a93230409bbef2	8	Lumina|Tinted Theming
lumina-ember	Lumina Ember	f9f4eaf4eddfe4ded4372b1e776f62256b996559a1437329864315ebe6dcdcd6cbffffffc2d0d5256b99811d1d437329d8d1c4256b99	1715111c1a152e2b26e4ddd083807994bedcbbb5e3a9cc97e59b7c25231e36332e10132038414694bedccb7870a9cc972f2d2894bedc	8	Lumina|Tinted Theming
lumina-espresso	Lumina Espresso	fcf0e3f5eadee7dacd39261b7767592868a37049a115744d89461aeee2d5dfd2c5ffffffc5cdd22868a384212015744dd9cec22868a3	1e150e231911342b24e5dfd68b7f7596bfe9c7ade795d3b1d9bfa62c231c3c332c1013203d414796bfe9cd766e95d3b1382d2496bfe9	8	Lumina|Tinted Theming
lumina-harbor	Lumina Harbor	fbf5ecf6eee1e2dfdb1c2d4f716f6f0468a46758a819784d9f501debe7e1dad7d4ffffffbbd0d90468a48c1c1d19784ddad2c60468a4	0d111d111523242834dde1eb7b819191c5eac1bbef9bd8b4f4b2851c202b2c303c1013202f405291c5ead0756c9bd8b423283791c5ea	8	Lumina|Tinted Theming
lumina-lagoon	Lumina Lagoon	e9fafae1f4f4d1e4e50b323b5b7577185ca97153b52e6147924918d9ecedc8dcddffffffb3d1e5185ca98f21212e6147c5d8d8185ca9	042930042e361b3e44d7e6e76e91998ec3f9c8baf69fd4a9f9b28313363d24454b1013202851648ec3f9d3726a9fd4a91c434b8ec3f9	8	Lumina|Tinted Theming
lumina-nebula	Lumina Nebula	f8f4fff2edfbe2deeb2d2c46716d7e3f57775d40b1007650934916eae6f2dad6e3ffffffc8cbdc3f5777932222007650d6d1df3f5777	1618261a1c2c2c2e3cdde1ec7e8394c6d6e8b0a4f88fdcbafab17e242634343644101320444958c6d6e8d570688fdcba2d3041c6d6e8	8	Lumina|Tinted Theming
lumina-olive	Lumina Olive	f7f6e5f0efe0e1e0ce302e1673715b3264a36355a030624ea24113e9e8d7d9d8c6ffffffc4d0d43264a38a1f1f30624ed4d3c53264a3	1a1b0c1f200f303121e1dfce828570a2c4f0c0baf2b5d5c6ffc39b28291a3838291013203d4747a2c4f0d3726ab5d5c6323422a2c4f0	8	Lumina|Tinted Theming
lumina-oxblood	Lumina Oxblood	fef2f4fbeaede9dbde42222f7d6a6f3166a66556a32377429e511ff1e3e6e2d3d6ffffffc9cee03166a69b2827237742deced13166a6	200f1626131b36252ce8d6dc8f78819ac3f8bfb6f97dc797fbac742e1d243e2d34101320403e519ac3f8db6c637dc7973b262e9ac3f8	8	Lumina|Tinted Theming
lumina-parchment	Lumina Parchment	f9efdaefe9dbe3d9c43525167567502e5fb062559d2d7341654935ebe1ccdcd1bdffffffc4cacf2e5fb09129182d7341d3cdbf2e5fb0	2a211630261940372aefe5d095887897bdf4bcb5ee92d3b9ffbd90382f23483e32101320464a5097bdf4d4716992d3b9443a2d97bdf4	8	Lumina|Tinted Theming
lumina-polaire	Lumina Polaire	f0f9fae7f3f5d8e3e517323f6473773e53726754bb3276458d481ce1ebedcfdbdeffffffc2ced73e5372882322327645cbd7d93e5372	0f1a21121f27253037d7e1e876848eaeccf2bfbaf7a9d6b1f4c59d1d282f2d383f101320384857aeccf2cd776fa9d6b125323baeccf2	8	Lumina|Tinted Theming
lumina-quartz	Lumina Quartz	f5f7faeef0f5dfe2e530353b6f72764468947653a5217550874c2ae7e9edd7daddffffffc7d2df4468947d2b28217550d2d4d9446894	1617191a1c1e2a2b2dccd0d3808487b6ceedcbb4ef9dd7b7f6be9a232426313335101320404750b6ceedc57c749dd7b72e2f31b6ceed	8	Lumina|Tinted Theming
lumina-rayleigh	Lumina Rayleigh	edf8ffe3f2fbd6e2eb1d2f4764727f0160a77244a91e773ba14e14deeaf2cedae3ffffffb0d0e80160a794171b1e773bc8d6df0160a7	091d300b22371f3245d4dfeb6f869d6fc3ffbf9ef196d2a2faac77172b3d273a4c1013202448666fc3ffd96d6596d2a21f364d6fc3ff	8	Lumina|Tinted Theming
lumina-vitrail	Lumina Vitrail	fcfaf4f6f3ebe2e1dc0f141d716f6b1729b249318e00490f4c1f00ebeae5d8d8d4ffffffc0c4e31729b275220000490fdad7cf1729b2	0709120a0d17212229f1eee6797c877299ffb8acff76d983ff9e561719212a2b32101320232e507299ffff763b76d9831c1f2b7299ff	8	Lumina|Tinted Theming
macintosh	Macintosh		000000363636151515c0c0c08080800000d34700a51fb714ff64030d0d0d1d1d1dffffff0000370000d3dd09071fb7148080800000d3	8	Tinted Theming
madrid	Madrid	fafafaeaeaeae1e1e11a1a1a686868007a9e4d2699007a28923217eaeaead8d8d8ffffffb9d9e2007a9e990026007a284d4d4d007a9e		8	Tinted Theming
marrakesh	Marrakesh		2016022a26012d230a948e4888833d477ca18868b318974eb36144281e0731280cffffff2a312b477ca1c3535918974e6c6823477ca1	8	Tinted Theming
materia	Materia		2632382c393f38444acdd3dec9ccd389ddff82aaff8bd649ea9560323d443f4a51101320405e6c89ddffec5f678bd64970788089ddff	8	Tinted Theming
material	Material		2632382e3c433c494eeeffffb2ccd682aaffc792eac3e88df78c6c3440464451561013203e516c82aafff07178c3e88d546e7a82aaff	8	Material|Tinted Theming
material-dark	Material Dark		222221212121373737e5e5e5989898134eb2550087457b23f5971d30302f3f3f3effffff1e2d47134eb2b7141e457b236d6d6d134eb2	8	Tinted Theming
material-darker	Material Darker		212121303030383939eeffffb2ccd682aaffc792eac3e88df78c6c2f31314042421013203a455b82aafff07178c3e88d4a4a4a82aaff	8	Material|Tinted Theming
material-lighter	Material Lighter	fafafae7eaece8e9ea5662686774816182b87c4dff91b859f76d47efeff0e1e3e4101320d2dbe96182b8ff537091b859ccd7da6182b8		8	Material|Tinted Theming
material-palenight	Material Palenight		292d3e3f3e5f373b4ea6accd8796b082aaffc792eac3e88df78c6c3236483c4053101320404e7082aafff07178c3e88d676e9582aaff	8	Material|Tinted Theming
material-vivid	Material Vivid		20212427292c2d2e3193989c84898d2196f3673ab700e676ff980028292c313336101320203f5a2196f3f4433600e67644464d2196f3	8	Material|Tinted Theming
mathias	Mathias		000000000000151515bbbbbba3a3a3c48dfffa2573a6e32dfc951e0d0d0d1c1c1c101320332542c48dffe52222a6e32d7c7c7cc48dff	8	Tinted Theming
measured	Measured	fdf9f5f9f5f1e6e2df2929294040400158ad6645c20c680cad5601eeeae7dddad6ffffffbbcfe20158adac1f350c680c5a5a5a0158ad	00211f003a38183634dcdcdcc3c3c388b0dab39be056c16fdca37c0f2e2c213d3b10132023465088b0dace7e8e56c16fababab88b0da	8	Tinted Theming
medallion	Medallion		1d1808000000302b18cac296938958606baf8b59907c8a16d2bd2529241237321dffffff2e2e33606bafb54c007c8a16786d38606baf	8	Tinted Theming
mellow-purple	Mellow Purple		1e05281a092d371f40ffeeffab6ca85500688991bb05cb0daa00a32e1537402848ffffff2c043955006800d9e905cb0d320f55550068	8	Tinted Theming
mexico-light	Mexico Light	f8f8f8e8e8e8e3e3e33838385858587cafc296609e538947dc9656ebebebdbdbdb101320d8e5ea7cafc2ab4642538947b8b8b87cafc2		8	Tinted Theming
mezcal	Mezcal		13110e221f142a2722e0d8c8a79e8c8aa6c0c28aa8a8b84ad9a441211f1b322f2a10132032383c8aa6c0da6e54a8b84a6e64508aa6c0	8	Tinted Theming
miami	Miami		0000001111121b1b1cf7f1ff88858c00ffa8d36cff7fffd4ff926c11111225242610132000422c00ffa8ff4c8b7fffd469676c00ffa8	8	Tinted Theming
miniautumn	miniautumn	e5e1e7eeeaf0d1cdd22f2e2965635e4312562f2e294b5400351962d8d4dacac6cbffffffbbabc143125652073f4b5400686661006a74	2620291a141d39343bd7d5cd97958ee4caf1d7d5cdd3daadd7cef9322d34413b42101320574c5de4caf1f1c6e2d3daad97958ea7e1e8	8	mini.nvim
miniblue	miniblue	e2e5cabcbfa4c9d0c2002a83324490004b767d0077004500a86400d2d8c5c0c9bfffffffa7bdb4004b765e220000450073765a004b76	1126413a475e283b4ae2e98fd5dc8142f7ffffc4ff9ff895cc7e4620344630434d1013201e5c7242f7ffffcfa09ff8958691a742f7ff	8	mini.nvim
minicyan	minicyan	c0d2d29badadafbfbf262626353535003fb67e0052003d00855f00b5c6c6a9b8b8ffffff8eaccb003fb6402100003d00546767003fb6	0a2a2a324747203c3cd0d0d0bbbbbba9d4ffffb9e582e3ba9f8340183636284343101320335661a9d4ffebcd9182e3ba788a8aa9d4ff	8	mini.nvim
minischeme	minischeme	f3f1e9f8f6eededdd834394a666c7f00669934394a1d7300780d60e6e4ded6d5d1ffffffb4cdd40066998706001d73006c7285006699	081823020f191f2d34d5d7c091937da1ddffd5d7c0b4e3b5f0c3f216252e27353b101320304b5ca1ddffffc0c4b4e3b591937da1ddff	8	mini.nvim
minispring	minispring	e0e4dee9ede7ccd0cb2c2e336163692e5e002c2e33006d3f600051d3d7d2c5c9c4ffffffb2c1a42e5e00700015006d3f64666c005085	1c2617101a0b30392dd2d5db92959bbee2add2d5dbabe5bef7c2ea29322537403410132046573ebee2adffc1bfabe5be92959ba9d8ff	8	mini.nvim
minisummer	minisummer	e9e1ddf2eae6d4cdca2c2e33616369804e002c2e33636900370674dcd4d1cdc6c4ffffffcebba4804e0061004f63690064666c007e87	27211e1b15123a3533d2d4db93949bf6cc9bd2d4dbd1db9fd8caff332e2b413c3a1013205d4d3ff6cc9bfac0e4d1db9f93949b93e4ee	8	mini.nvim
miniwinter	miniwinter	dce4e8e5edf1c9d0d3312e2967635e014772312e2900562e4f0b46d0d7dbc2c9cbffffffa3bbc90147725c011300562e6a6661014772	11262d051a2027393fd8d4cd98948eb3daf9d8d4cdb8e1c1edc7e71f32382f40451013203b5562b3daf9fac5c7b8e1c198948eb3daf9	8	mini.nvim
mission-brogue	Mission Brogue		283139303b44343e4793a5b4869aaba2c5fdccb7db8cd4b0f2db782f394238424b10132048576ca2c5fdefa9a98cd4b060778aa2c5fd	8	Tinted Theming
misterioso	Misterioso		2d3743000000414a54e1e1e09f9f9d338f869413e574af68ffad293a434e48515b1013202f4e54338f86ff424274af68787877338f86	8	Tinted Theming
mocha	Mocha		3b32285346364b4339d0c8c6b8afad8ab3b5a89bb9beb55bd28b71453d3351494010132050544d8ab3b5cb6077beb55b7e705a8ab3b5	8	Tinted Theming
molokai	Molokai		121212121212252525bbbbbb8888880f7fcf8700ff97e123dfd4601e1e1e2b2b2b101320112e430f7fcffa257397e1236e6e6e0f7fcf	8	Tinted Theming
mona-lisa	Mona Lisa		110b0d341a0d2a2117f7d66abe8c41515b5c9b1d29626132c26e2721191434291bffffff222022515b5c9b281b626132a26734515b5c	8	Tinted Theming
monokai-vivid	Monokai Vivid		1212123232322b2b2bf9f9f9c0c0c00442fef800f897e123fec50a222222353535ffffff0e1e4f0442fefa283497e1235252520442fe	8	Tinted Theming
moonlight	Moonlight		212337403c642f324aa3ace1a1abe040ffffb994f12df4c0f67f812a2d43353851101320295c6b40ffffff53702df4c0748cd640ffff	8	Tinted Theming
mountain	Mountain		0f0f0f191919242424cacaca7e7e7e8f8aacac8aac8aac8bceb1881c1c1c2b2b2b101320302f388f8aacac8a8c8aac8b3939398f8aac	8	Tinted Theming
nebula	Nebula		22273b323b4e303547a4a6a98d8e914d6bb6716cae6562a894929e2b3043363a4cffffff2d395b4d6bb6777abc6562a86e6f724d6bb6	8	Tinted Theming
neomodern-gyokuro	Gyokuro		1b1c1d2324252b2c2cafb0a683847d94a991799475a69e6fd6a9b32526273132321013203a413b94a991e3878a698e6f6b6b6761765e	8	Neomodern
neomodern-hojicha	Hojicha		1716141f1e1c282523aea09f8a7f7d717d6e8a7f76b0a582ab836c22201e2e2b29ffffff2e312b717d6ed8787867896d4f4c4c6e665e	8	Neomodern
neomodern-iceclimber	Iceclimber		1717191f1f2126262aa0a0af7f7f8babbdee8a88d190aba0cfa18c2121242c2c301013203d4250abbdeee1848c6e927761616a87a1e6	8	Neomodern
neomodern-moon	Moon		1515151d1d1d252526a2a2ad7e7e85c3c3d07a8aa6777d77b390661f1f202a2a2c101320424246c3c3d0dc827b69896f4c4c57626e85	8	Neomodern
neomodern-roseprime	Roseprime		1415171c1d1f27272ac4b6c5857c869fb6d05f86b0c9aa95a188772020232e2d31101320383f479fb6d0df838670967c666068c4959c	8	Neomodern
neovim	Neovim	e0e2eaeef1f8caccd314161b2c2e33004c734700450055238b4513d2d4dcc1c3cbffffffa6bbcb004c735900080055234f5258004c73	14161b07080d2a2c32e0e2eac4c6cda6dbffffcaffb3f6c0ffa50022242933353a1013203a4956a6dbffffc0b9b3f6c09b9ea4a6dbff	8	Tinted Theming
night-lion-v1	Night Lion V1		0000003d3d3d151515bbbbbb888888266ad7bb00bb5ede8ff2f0670d0d0d1c1c1cffffff0a1c38266ad7bb00005ede8f6e6e6e266ad7	8	Tinted Theming
night-lion-v2	Night Lion V2		1717173c3c3c292929bbbbbb88888863d0f0ce6fda03f622f2f0672222223030301013202b474f63d0f0bb000003f6226e6e6e63d0f0	8	Tinted Theming
night-owlish-light	Night Owlish Light	ffffffe5e6e6eaeaec403f537175754876d6403f532aa298daaa01f2f2f3e2e2e5ffffffcfdbf44876d6d3423e2aa298b1b4b44876d6		8	Tinted Theming
nightfox	Nightfox		192330212e3f2d3641cdcecf7a8ba0719cd69d79d681b29af4a261262f3b343d4810132030425b719cd6c94f6d81b29a575860719cd6	8	Nightfox|Tinted Theming
noche	Noche		0c0e16181c2c21242ecbd4ec939bb27aa0e8b79ae07cc59682a6e0191c25292c3610132029344d7aa0e8e2727e7cc5965a61787aa0e8	8	Tinted Theming
noctis	Noctis		052529041d2018373bb2cacd929ea040d4e7df769b49e9a67060eb1131341f3e4210132014535a40d4e7e34e1c16b6735b858b16a3b6	8	Noctis
noctis-azureus	Noctis Azureus		07273b0621321b394cbecfda61a6d149ace9df769b49e9a67060eb143346224053101320184a6849ace9e34e1c16b6735988a616a3b6	8	Noctis
noctis-bordo	Noctis Bordo		322a2d2c2528433a3dcbbec2bd8297f18eb0df769b49e9a67060eb3d343749404310132064444ff18eb0e34e1c16b6738b747c16a3b6	8	Noctis
noctis-hibernus	Noctis Hibernus	f4f6f6e7f2f3d9e4e600566142767d0099adff579200b3685842ffe3ebeccfdee0101320b5dee30099adff40000094568ca6a60095a8		8	Noctis
noctis-lilac	Noctis Lilac	f2f1f8edecf8d9d6e80c006b6863937060ebff579200b3685842ffe2e0eed0cde3ffffffd0cbf57060ebff40000094569995b70095a8		8	Noctis
noctis-lux	Noctis Lux	fef8ecf9f1e1e2e6dd005661497a810099adff579200b3685842ffecede2d8e0d7101320bcdfdc0099adff40000094568ca6a60095a8		8	Noctis
noctis-minimus	Noctis Minimus		1b293217232b2e3b44c5cdd36496b45998c0c88da272c09f7068b127343d35424a1013202b46575998c0b963463f8d6c5e78873f848d	8	Noctis
noctis-obscuro	Noctis Obscuro		03141702101216282bb2cacd929ea0169fb1df769b49e9a67060eb0f21241d2f3210132008383f169fb1e34e1c16b6735b858b16a3b6	8	Noctis
noctis-sereno	Noctis Sereno		062e32052629193f43b2cacd929ea040d4e7df769b49e9a67060eb12393d20454910132015596140d4e7e34e1c16b6735b858b16a3b6	8	Noctis
noctis-uva	Noctis Uva		2926402321363a3751c5c2d69189c8998ef1df769b49e9a67060eb34314b403d5710132046416e998ef1e34e1c16b673716c9316a3b6	8	Noctis
noctis-viola	Noctis Viola		30243d2b213641354eccbfd9a680ccbf8ef1df769b49e9a67060eb3b2f48473b5410132055406cbf8ef1e34e1c16b6737f659a16a3b6	8	Noctis
nocturnal-winter	Nocturnal Winter		0d0d174c4c4c25252ee6e5e5bdbdbd3081dffe2a6c08cd7df5f0791c1c252e2d36101320162b4b3081dff12d5208cd7d9e9e9e3081df	8	Tinted Theming
nordfox	Nordfox		2e344039404f3f4550cdcecf9a9ca181a1c1b48eada3be8cc9826b393f4a464b5510132044506281a1c1bf616aa3be8c46578081a1c1	8	Nightfox|Tinted Theming
nova	Nova		3c4c554b5d674b5b64c5d4ddadbdc783afe59a93e17fc1ca7fc1ca46565f5160691013204e667a83afe583afe57fc1ca899ba683afe5	8	Tinted Theming
obsidian	Obsidian		273032000000394143cdcdcd969696399bdabb00bb00bb00fecc22333b3d4048491013202c4c5e399bdaa5000100bb006e6e6e399bda	8	Tinted Theming
ocean	Ocean		2b303b343d463b404bc0c5cea7adba8fa1b3b48eada3be8cd08770353a45414651101320454d5a8fa1b3bf616aa3be8c65737e8fa1b3	8	Tinted Theming
oceanic-material	Oceanic Material		1c262b0000002e383ec2c8d78d8d8d1d80ef8800a03fa33ffee92e283137353e451013201c3d5e1d80efee2a293fa33f8181811d80ef	8	Tinted Theming
oceanicnext	OceanicNext		1b2b34343d462d3c45c0c5cea7adba6699ccc594c599c794f9915727363f34424b1013202f485c6699ccec5f6799c79465737e6699cc	8	Tinted Theming
ocote	Ocote		14100c211b132b2620e7dcc6a99f8d82a6e0c58ae07dc97ae8843a231e19342f2810132031374382a6e0e8635a7dc97a6b625382a6e0	8	Tinted Theming
ollie	Ollie		2120240000002d2c338a8dae8686a42c56abaf842731ab60ab420028282e313039ffffff242e472c56abab2e3031ab60664b462c56ab	8	Tinted Theming
one-black	One Black		000000000000131415abb2bf9196a14aa5f0c162de8cc265d18f520c0c0d1a1b1d101320132b3e4aa5f0e055618cc2655458624aa5f0	8	Tinted Theming
one-half-light	One Half Light		2a2b323739423c3d44cfd0d2a4a6ab0084bca625a44fa14fc0840036373d43444a1013201f42560084bce456494fa14f797c840084bc	8	Tinted Theming
onedark	OneDark		282c34353b45363b43abb2bf8d949f61afefc678dd98c379d19a6631353e3c4049101320374e6561afefe06c7598c37954586261afef	8	Tinted Theming
operator-mono-dark	Operator Mono Dark		1919195050502b2c2bc0c4c0b3b6b34387cfb86cb44d7b3ad4d6972525253233321013202436484387cfca372d4d7b3aa6a8a64387cf	8	Tinted Theming
oslo	Oslo		3f44513f44514b505dabb2bfabb2bf4aa5f0c162de8cc265d8725a474c594f5562101320425d7a4aa5f0e055618cc2656c727f4aa5f0	8	Tinted Theming
outrun-dark	Outrun Dark		00002a20204a171741d0d0fab0b0da66b0fff1059659f176fc8d280f0f391f1f491013201b2e6166b0ffff424259f17650507a66b0ff	8	Tinted Theming
oxocarbon	Oxocarbon	f2f4f8dde1e6e0e4e9525f706171840f62febe95ff42be65ee5396e7eaeedadee4ffffffb7cefa0f62feff7eb642be65a1acba0f62fe	1616162626262e2e2ff2f4f8dde1e633b1ffbe95ff42be65ff7eb62526263737381013201e3e5333b1ffee539642be6552525233b1ff	8	Tinted Theming
pandora	Pandora		1312132f18232b1a22f15c99d34b7c008080a240309ddf69ff915323171c341d27ffffff0e2f2f008080b00b699ddf69ffbee3008080	8	Tinted Theming
papel	Papel	f5efe2bcb5a7e0dacd3a2e206a5d4b2c6ca09b4d8e5e7a28c25c1fe8e1d4d9d2c5ffffffc1cdd12c6ca0c0392b5e7a289a8c762c6ca0		8	Tinted Theming
papercolor	PaperColor	eeeeeed7d7d7dedede5e5e5e6b6b6b005f878700af008700d75f00e4e4e4d8d8d8ffffffb0c9d3005f87d70000008700858585005f87	1c1c1c3636362a2a2a9e9e9e8585855fafd7af87d75faf5fd7af5f2525253030301013202d424d5fafd7ff5faf5faf5f5858585fafd7	8	Tinted Theming
paraiso	Paraiso		2f1e2e41323f3c2c3aa39e9b908a8a06b6ef815ba448b685f99b1537273640313e10132024466006b6efef615548b685776e7106b6ef	8	Tinted Theming
paris	Paris		1a0a30291a3e322347f7f1ff9489a2a3f3ffc4bdff7bd88ffca37a291a3e3b2d4f1013203e4766a3f3fffc618d7bd88fc4bdffa3f3ff	8	Tinted Theming
pasque	Pasque		271c3a1003233b314cdedcdfbebcbf8e7dc6953b9dc6914b91888934294642395310132042355e8e7dc6a92258c6914b5d57668e7dc6	8	Tinted Theming
pastelon-de-amarillos	Pastelón de Amarillos	fff4d6f2d083eadec5432c3b6846531e5da88d3f89167451ad570ff2e6cbe3d6bfffffffc5cdca1e5da8bd354816745180616b1e5da8	180d182a1424312427ffe0a3c39a895a9fe6d978cf3ccb83f99a32281c223b2d2d10132029334e5a9fe6ff646a3ccb83a0747c5a9fe6	8	Tinted Theming
paul-millr	Paul Millr		0000002a2a2a1b1b1bf2f2f2909090386bd7b349be79ff0fe7bf00111111242424ffffff0f1c38386bd7ff000079ff0f7b7b7b386bd7	8	Tinted Theming
pencil	Pencil	f1f1f1e7e7e7dedede4242426b6b6b008ec4523c7910a778a89c14e5e5e5d7d7d7101320b2d7e5008ec4c3077110a778676767008ec4	212121212121383838f1f1f18d8d8d008ec4523c7910a778a89c14303030404040101320183d4b008ec4c3077110a778676767008ec4	8	Tinted Theming
penumbra	Penumbra	efe8dddfd9d0dfd8cf5a5a5a6868670082b57177b0509259b4763ee5ded4d9d3c9ffffffb1cdd30082b5bb626b509259b4b1ad0082b5	2c2e31383a3d3a3b3ea8a8a89495950081b47176ae4f9158b3763e3537393f4043ffffff2144530081b4ba616a4f91585e60630081b4	8	Tinted Theming
penumbra-dark-contrast-plus	Penumbra Dark Contrast Plus		1d2024292b302b2d31999999878788008fc67d82c058a061c5814526282c303236101320153d4e008fc6cd6b7658a0615b5d62008fc6	8	Tinted Theming
penumbra-dark-contrast-plus-plus	Penumbra Dark Contrast Plus Plus		1013171b1e23212427a9a9a988898b009edb8a90d462b06cd88f4c1b1e21272a2d1013200c374a009edbe1778262b06c575b62009edb	8	Tinted Theming
phd	PhD		0612292a34481a253ab8bbc29a99a35299bf9989cc99bf52f0a000121e34212b401013201a35505299bfd0734699bf527178855299bf	8	Tinted Theming
piatto-light	Piatto Light	fffffff1f1f1eaeaea4141417171713c5ea8a454b266781ecd6f34f2f2f2e3e3e3ffffffccd5e83c5ea8b2377166781ec1c1c13c5ea8		8	Tinted Theming
pico	Pico		000000172242100f0f8f8984a0685583769cff77a800e756ffa3000a0a09151514101320221f2983769cff004d00e75600875183769c	8	Tinted Theming
pinky	Pinky		1715171b181b2f2e2ff5f5f5e7dbdb00ffff007fffff006600ff6627252738373810132011525300ffffffa600ff006638333800ffff	8	Tinted Theming
pnevma	Pnevma		1c1c1c2f2e2d303030d0d0d08d8c8a7fa5bdc79ec490a57dd7af872929293737371013203640467fa5bda3666690a57d6b6a677fa5bd	8	Tinted Theming
pop	Pop		000000202020171717d0d0d0b0b0b00e5a94b31e8d37b349f293330f0f0f1f1f1fffffff0417260e5a94eb008a37b3495050500e5a94	8	Tinted Theming
porple	Porple		292c363333443c3f48d8d8d8b8b8b88485ceb7498995c76fd28e5d35384143464e10132041435e8485cef8454795c76f65568a8485ce	8	Tinted Theming
praha	Praha		1a1a1a2a2a2a333333ffffff989898bd93f9ff9aa2b8e6a0ff9c7c2a2a2a3c3c3c101320443954bd93f9ff5555b8e6a06272a4bd93f9	8	Tinted Theming
precious-dark-eleven	Precious Dark Eleven		1c1e20292b2d2d2f31b8b7b6a8a8a768b0eeb799fe95b658ea975527292b33353710132030445668b0eeff878295b65885858568b0ee	8	Tinted Theming
precious-dark-fifteen	Precious Dark Fifteen		23262b30333734363abab9b6abaaa866b0efb799ff95b659e998572e30353a3c40101320344a5e66b0efff878295b65989898966b0ef	8	Tinted Theming
precious-light-warm	Precious Light Warm	fff5e5ece4d6ece3d64e53595d6065246da57a50c6557300a25600f3eadbe4ddd0ffffffc6d2d4246da5b147455573007f8080246da5		8	Tinted Theming
precious-light-white	Precious Light White	ffffffedededececec555555636363186daa7b4ecb557301a0570df3f3f3e6e6e6ffffffc3d9e9186daaaf4947557301848484186daa		8	Tinted Theming
primer	Primer	fafbfce1e4e8e4e5e72f363d444d560366d6ea4aaa28a745f66a0aecedefdcdddfffffffbad4f20366d6d73a4928a745959da50366d6	01040921262d14181eb1bac48b949e58a6fff778ba3fb950f0883e0d11161b1f25101320182e4958a6ffff7b723fb950484f5858a6ff	8	Tinted Theming
primer-dark-dimmed	Primer Dark Dimmed		1c21282e343c292f36909dab7d8a97539bf5e275ad57ab5ae0823d242a312d343c1013202a415d539bf5f4706757ab5a545d68539bf5	8	Tinted Theming
pro	Pro	fefffff1f1f1e5e6e61919197575753a75ffec65e750d048c58e40eeefefdcdddd101320cbdbff3a75ffe4492b50d048cccccc3a75ff	0000000000001b1b1bf2f2f29292921f08dbb200b200a600999900111111242424ffffff0802391f08db99000000a6007c7c7c1f08db	8	Tinted Theming
purple-rain	Purple Rain		20084a00000039235dfffbf6a9aaaa00a1f9805bb59ae204ffc400301956412c6410132018307800a1f9ff260d9ae2047f7f7f00a1f9	8	Tinted Theming
purpledream	Purpledream		100510302030271b27ddd0ddbbb0bb00a0f0b000d014cc64ccae141e131e2f232f1013200c2d4a00a0f0ff1d0d14cc6460506000a0f0	8	Tinted Theming
purplepeter	Purplepeter		2a1a4a0a041f3f315dece7faa58a8466d9efe68ecd98b481efdeab3828564739641013203a4c7566d9efff786c98b4814b363966d9ef	8	Tinted Theming
qualia	Qualia		101010353535232323c0c0c080808050cacde0af8580c990a3b8ef1c1c1c2a2a2a10132021404150cacdefa6a280c99045454550cacd	8	Tinted Theming
railscasts	Railscasts		2b2b2b272935403f3ee6e1dcd4cfc96d9cbeb6b3eba5c261cc78333838374746461013203c48516d9cbeda4939a5c2615a647e6d9cbe	8	Tinted Theming
rainglow-absent	Absent	fffffff2f2f2ebecee4653606a7783228a96228a96478e5f61bcc6f2f3f4e3e5e7101320c6e1e4228a96a30e2959a50baeb9c4465360	252c33303942343c43aeb9c48394a5228a96228a96addbbc61bcc62f363d3a414910132024444d228a96e61f44a7da1e44515ee6eaef	8	Rainglow
rainglow-azure	Azure	fffffff2f2f2eaeaea4444447272726ab0a3508aaa64aeb364aeb3f2f2f2e3e3e3101320d8eae76ab0a3a30e2959a50baaaaaa508aaa	181d2622293631363effffff788aaa6ab0a3508aaa64aeb364aeb3282d353b3f471013202d43476ab0a3e61f44a7da1e414d62508aaa	8	Rainglow
rainglow-banner	Banner	fffffff2f2f2e9e8eb37324777708d7cd8277cd8279db5159db515f1f1f2e1e0e3101320ddf5c77cd827a30e2959a50bd2d0db373247	1d1a262924352f2c3ac5bedd8a7faa7cd827a6ef61cded1ccded1c292533363341101320364b267cd827e61f44a7da1e594b87ffffff	8	Rainglow
rainglow-blink	Blink	fffffffdfdfdeef0f16578826578825298c4d4856a84c4ce529ca8f4f6f6e8ebec101320d2e4f05298c4a30e2959a50ba6b4bc43b5b3	283035333d44394147c0ccdb899ba65298c4d4856a84c4ce529ca8333b413f474e101320334b5a5298c4e61f44a7da1e4e5c6643b5b3	8	Rainglow
rainglow-carbonight	Carbonight	fffffff2f2f2e8e8e82e2c2b777371c4c4c4555555888888b0b0b0f0f0f0e0dfdf101320f0f0f0c4c4c4a30e2959a50bcccccc222222	2e2c2b3b39373c3b3ab0b0b0979391c4c4c4eeeeeeffffffb0b0b037353442403f101320555453c4c4c4e61f44a7da1e423f3dffffff	8	Rainglow
rainglow-chocolate	Chocolate	fffffff2f2f2e5e5e4150f089a6e3a5b472c8e744ff7a21bf7a21befeeeedcdbdaffffffd4cfc85b472ca30e2959a50be2cdb0b5a48d	261b0e3928153e3429ffffffbb85458b6e46b99768f7a21bf7a21b352b1f473d32ffffff40311d8b6e46e61f44a7da1e8e6239e2cdb0	8	Rainglow
rainglow-coffee	Rainglow Coffee	f4f2f2e8e4e4dedbdb2821227b686b0a9f9b80b2b0a58163cc8f5de6e3e3d5d3d3101320b7dcdb0a9f9ba30e2959a50ba59d9ee77757	282122362d2e393233c4babb9b85890a9f9b80b2b0a58163cc8f5d332c2d3f38391013202042410a9f9be61f44a7da1e5e4e50e77757	8	Rainglow
rainglow-crackpot	Crackpot	e6e3efd8d3e6d3d0df3a385b626084e4b363e4b363d2c9efd2c9efdad7e5ccc9d9101320e5d7cbe4b363a30e2959a50bb7b4c1908cd8	3a385b44426b4b486bd2c9efa7a4c9e4b363e4b363d2c9efd2c9ef454265514e7110132066585de4b363e61f44a7da1e5a5793908cd8	8	Rainglow
rainglow-crisp	Crisp	fffffff2f2f2e7e6e7221a22896b8999769bfc6a0ffc9a0ffc9a0ff0eff0deddde101320e4dbe599769ba30e2959a50bc6a7c6fc6a0f	221a223025303a333affffff997b99cba0cdfc6a0ffc9a0ffc9a0f312a31433c431013204e3d4ecba0cde61f44a7da1e574457fc6a0f	8	Rainglow
rainglow-darkside	Darkside	e0e0e0d3d3d3cbcbcb2223245e606215a2c1c1721d4b8e307b5bafd3d3d3c4c4c4101320abd0d815a2c1a30e2959a50b494b4d4b8e30	2223242e3031333435bababa898b8e1cc3e8f08d24f2d42c8e69c92d2e2f393a3b101320204d571cc3e8e61f44a7da1e494b4d68c244	8	Rainglow
rainglow-fodder	Fodder	cce0d6bcd6c9bbcfc52d4137496256685b59688e2ff7a21bf7a21bc1d5cbb4c8beffffffb2bdb6685b59a30e2959a50b98aaa12d4137	2d41373750443e5248cce0d68baf9dad989598d046f7a21bf7a21b384c4245594f1013204e584fad9895e61f44a7da1e5f8c75fcfcfa	8	Rainglow
rainglow-frantic	Frantic	fffffff2f2f2eceeef516172677585ef6462ef6462afa9e5968ceaf3f4f5e5e7ea101320fbd7d6ef6462a30e2959a50b44515e516172	252c33303942343c43aeb9c48394a5ef6462ef6462afa9e5968cea2f363d3a41491013205a3b3fef6462e61f44a7da1e44515ee6eaef	8	Rainglow
rainglow-freshcut	Freshcut	fffffff2f2f2e8e8e82f30307173733da09a8e99a57777478fbe00f0f1f1e0e0e0101320cde6e53da09aa30e2959a50bbbbbbb83aa29	2f30303c3d3d454645f8f8f2999c9c4ecdc4c8d7e8e9ee008fbe003d3e3e4d4e4d1013203759564ecdc4e61f44a7da1e737b84aee239	8	Rainglow
rainglow-frontier	Frontier	fffffff2f2f2e9e8e836312c7c736a1a724aba5a27f8bb391a724af1f1f0e1e0dfffffffc3dad01a724aa30e2959a50bccccccaf8323	36312c443e374b4742f8f8f2a69c912ebf7efc803df8bb392ebf7e443f3a534f4a1013203456412ebf7ee61f44a7da1e7a7267f8bb39	8	Rainglow
rainglow-glance	Glance	fffffff2f2f2e8e8ea2d31426f758fef8354ef83545e87597cb8baf0f1f2e0e0e3101320fbdfd3ef8354a30e2959a50baba6bf2d3142	2d3142373c51444857ffffff979db8ef8354ef835483ba7c7cb8ba3c3f4f4d505e1013205f4647ef8354e61f44a7da1e726c87ffffff	8	Rainglow
rainglow-grunge	Grunge	f8f8f2efefe1e2e2dc31332c6f7367abc68791a374abc687f56991eaeae4dadad4101320e4ebd6abc687a30e2959a50b5c634fffc48c	31332c3e4138474942f8f8f2999d8ed1f2a591a374d1f2a5f569913f413a4f514a1013205b654bd1f2a5e61f44a7da1e5c634fffc48c	8	Rainglow
rainglow-hawaii	Hawaii	fffffff2f2f2efeeee6d676477716eedbd44e2922fa2d66b88c448f5f4f4e9e8e8101320faeeceedbd44a30e2959a50bc4b5ae52b4d8	333130403e3c474443e8e1de9f9a98edbd44e2922fa2d66b88c448403d3c4e4b4a101320635535edbd44e61f44a7da1e70686452b4d8	8	Rainglow
rainglow-iceberg	Iceberg	bdd6dbadccd2aec5ca323b3d4f5b5d499fbc7ea3af2d8da12d8da1b3cbd0a8bfc31013209fc8d3499fbca30e2959a50b7e9296323b3d	323b3d3d494b414c4ebdd6db96a6aa59c0e3b1e2f2ffffffffffff3c46484752551013203c5e6859c0e3e61f44a7da1e537178ffffff	8	Rainglow
rainglow-jewel	Jewel	fffffff2f2f2edeeef5c64706c737f6299c46299c4cec86fcea36ff4f4f5e7e8ea101320d6e4f06299c4a30e2959a50ba7b0bc62c47c	32373d3d444b42474ec0ccdb98a2ac6299c46299c4cec86fcea36f3c4148474d551013203e50606299c4e61f44a7da1e76818e62c47c	8	Rainglow
rainglow-juicy	Juicy	f0f0f0e3e3e3dbdbdb3333336b6b6bff4e50edb92e3bc7b8ce1836e3e3e3d4d4d4101320f4c6c6ff4e50a30e2959a50b777777c3cb4c	2222222f2f2f373737e3e2e08d8d8cff4e50edb92e3bc7b8ce1836302f2f3f3f3f1013205b2d2eff4e50e61f44a7da1e777777c3cb4c	8	Rainglow
rainglow-kiwi	Kiwi	fffffff2f2f2ececec55555574747422998622998679b59579b595f3f3f3e6e6e6101320c6e4e0229986a30e2959a50bcccccc0b6d5c	2a333036413d3f4744edebe68a9f98229986229986a1e6c1a1e6c138403d474f4b101320284e46229986e61f44a7da1e576d6a0b6d5c	8	Rainglow
rainglow-lavender	Lavender	fffffff2f2f2e7e7e829222e816f8ea29dfa8e6da6f5b0eff25ae6f0f0f0dfdee0101320e7e6fea29dfaa30e2959a50b9177a3f5b0ef	29222e362d3d3d3543e0ceed9985a7a29dfa8e6da6f5b0eff25ae6362e3b443c4b101320484263a29dfae61f44a7da1e614e6ef5b0ef	8	Rainglow
rainglow-lichen	Lichen	e6e9edd7dce2d4d7db41454964696d249388246c82858e43858e43dadee2cdd0d4101320b4d3d3249388a30e2959a50b405b751a9d6b	1a252f23323f28343f9cadbc6c8ead249388246c82c5d671e4f279232f392e39441013201d4246249388e61f44a7da1e405b751a9d6b	8	Rainglow
rainglow-mellow	Mellow	fffffff2f2f2ececec555555747474f2bc79f2bc79f8bb39f8bb39f3f3f3e6e6e6101320fceedcf2bc79a30e2959a50baaaaaaf28972	36312c443e374b4742f8f8f2a69c91f2bc79f2bc79f8bb39f8bb39443f3a534f4a101320675540f2bc79e61f44a7da1e7a7267f28972	8	Rainglow
rainglow-mintchoc	Mintchoc	fffffff2f2f2eaeaea4444447272729d82629d826200e08c00e08cf2f2f2e3e3e3101320e6dfd69d8262a30e2959a50bb29b8d00e08c	2b221c3a2e263b332dbababaa285719d82629d826200e08c00e08c352d27403934101320493b2e9d8262e61f44a7da1e56443900e08c	8	Rainglow
rainglow-morass	Morass	fffffff2f2f2eaeaea444444727272cec04080a396f8bb39f8bb39f2f2f2e3e3e3101320f2efcdcec040a30e2959a50b8fa89bafb54c	313a363d4843454d49e4e3e197a79ffdec5aafd0c4f8bb39f8bb393e46424c535010132066683ffdec5ae61f44a7da1e63776dafb54c	8	Rainglow
rainglow-newton	Newton	fffffff2f2f2eaeaea444444727272fa824cfa824c9fd3569fd356f2f2f2e3e3e3101320fedfd0fa824ca30e2959a50baaaaaa3c91e6	342e37413a4548434deaebffa094a7fa824cfa824c9fd3569fd356413b454f4a5510132067443cfa824ce61f44a7da1e5a50603c91e6	8	Rainglow
rainglow-pastel	Rainglow Pastel	fffffff2f2f2e7e7e72222227474749474a9c5906cc56c6cc56c6cf0f0f0dedede101320e3dbe99474a9a30e2959a50baaaaaac56c6c	2222222f2f2f383838eeeeee8d8d8d9474a9c5906cc56c6cc56c6c3030304141411013204037459474a9e61f44a7da1e444444c56c6c	8	Rainglow
rainglow-peacock	Peacock	fffffff2f2f2e9e9e933333375757526a6a626a6a6bcd42abcd42af1f1f1e0e0e0101320c7e8e826a6a6a30e2959a50bbbbbbbbcd42a	2b2a27383733403e39ede0ce94928a26a6a626a6a6bcd42abcd42a3937334845401013202a4a4826a6a6e61f44a7da1e7a7267bcd42a	8	Rainglow
rainglow-peel	Peel	fffffff2f2f2e9e9e933333375757594c7b694c7b6f4d370f4d370f1f1f1e0e0e0101320e3f0ec94c7b6a30e2959a50baaaaaab2bca4	23201c312d27393632edebe693877894c7b694c7b6f4d370f4d370312e2a413e3a101320404b4494c7b6e61f44a7da1e585146d6e1c7	8	Rainglow
rainglow-penitent	Penitent	fffffff2f2f2e9eceb33564b557b6fe54334e54334eac03aea663af1f3f2e0e6e4101320f8cecae54334a30e2959a50b49776911a361	1f352e28453c30463fb9cec773ad9be54334e54334eac03aea663a2a4039364c45101320523930e54334e61f44a7da1e49776911a361	8	Rainglow
rainglow-piggy	Piggy	fffffff2f2f2eaeaea444444727272f52e62fd6a5dff453eff453ef2f2f2e3e3e3101320fcc9d6f52e62a30e2959a50baaaaaaff5d80	3d2f344b3a40504448edebe6ac949cf52e62fd6a5dff453eff453e493c40574b4f1013206d2f40f52e62e61f44a7da1e685259ff5d80	8	Rainglow
rainglow-potpourri	Potpourri	fffffff2f2f2e9e9e9333333757575c491c4ed1153b866fac84ff0f1f1f1e0e0e0101320f0e2f0c491c4a30e2959a50bbbbbbbb866fa	2e2b2c3b3739444242f8f8f29b9496c491c4ed1153b866fac84ff03c393a4c4a4a101320554654c491c4e61f44a7da1e696363b866fa	8	Rainglow
rainglow-prime	Prime	fffffff2f2f2eaeaed3d3d5b70708e9d50ba727c6fa2d66b88c448f1f1f4e2e2e6ffffffe6d2ed9d50baa30e2959a50ba7a7e2ffd23f	2020302a2a3f2c2c3e9090b28585ac9d50baf3fcf0a2d66b88c448282839313144ffffff412c549d50bae61f44a7da1e4c4c70ffd23f	8	Rainglow
rainglow-rainbow	Rainbow	fffffff2f2f2eaeaea444444727272b3cc573fb4c5c78febc78febf2f2f2e3e3e3101320ebf2d3b3cc57a30e2959a50baaaaaaffbe40	373c42434950474c53c7d0d99fa7b0b3cc573fb4c5c78febc78feb41464d4d5259101320576147b3cc57e61f44a7da1e657482ffbe40	8	Rainglow
rainglow-scorch	Scorch	f2edede7dedee0dada514242756565d39452c6bb57a58163cc8f5de7e1e1dad3d3101320ead6c5d39452a30e2959a50b63383ccf9e51	392123492a2d472f31baa0a2b38185d39452f6ea82a58163cc8f5d422a2c4c3436101320613f2fd39452e61f44a7da1e63383ccf9e51	8	Rainglow
rainglow-solarflare	Rainglow Solarflare	fffffff2f2f2e7e7e7222222747474d87627ff4e50c6bb15ff4e50f0f0f0dedede101320f5dbc7d87627a30e2959a50b999999c6bb15	2222222f2f2f373737e3e2e08d8d8cfc913aff4e50ede574ff4e50302f2f3f3f3f1013205b3f28fc913ae61f44a7da1e777777ede574	8	Rainglow
rainglow-sourlick	Sourlick	fffffff2f2f2e9e9e9333333757575bfc431afc425b7ce25fc580cf1f1f1e0e0e0101320eef0c9bfc431a30e2959a50b88888894c117	2e2c2b3b393741403fdedede9a9593edf252d2eb31e4ff33fc580c3a3838484746101320605f35edf252e61f44a7da1e615953bdf522	8	Rainglow
rainglow-spearmint	Spearmint		4156544a6260506563c9dbd9b6cac869adb569adb54cd7e0199fa84b5f5d556a681013204b6d6d69adb5e61f44a7da1e7499954cd7e0	8	Rainglow
rainglow-spitfire	Spitfire	fffffff2f2f2e7eeed24665e3c8179f7543130985bf78d30f78d30f0f4f4dee8e7101320fdd3c9f75431a30e2959a50ba5b9ba8ec065	1845401f58522a5550bad3d061c8bdf7543130985bf78d30f78d30234f4a305a5610132052493cf75431e61f44a7da1e2d7a7f8ec065	8	Rainglow
rainglow-storm	Storm	dee4e5d0d8dac7cfd00923271c6e7a126d6b126d6bfdb825fd9825cfd6d8bec7c9ffffffa9c5c5126d6ba30e2959a50b1450594e8098	0923270e363c1c363bbacedd2fb8cd126d6b126d6bfdb825fd9825152f34243d42ffffff0b3639126d6be61f44a7da1e1450594e8098	8	Rainglow
rainglow-tetra	Tetra	fffffff2f2f2e6edee205a68417f8f148b97e2585d7fc1817fc181eff3f4dee6e8101320c2e1e4148b97a30e2959a50bb1d6e0e8744a	13363f194753274850c9d7db53b2cb148b97e2585d7fc1817fc18120414a2e4e56101320134c56148b97e61f44a7da1e3b5f68e8744a	8	Rainglow
rainglow-turnip	Turnip	fffffff2f2f2eaeaea44444472727292b55f92b55fe8da5ee8da5ef2f2f2e3e3e3101320e3ecd592b55fa30e2959a50baaaaaae8da5e	1a1b1d26282a313130ede0ce81848c92b55f92b55fe8da5ee8da5e2929293a393810132039432e92b55fe61f44a7da1e7a7267e8da5e	8	Rainglow
rainglow-tweed	Tweed	fffffff2f2f2ededef585e6d6d7380585e6de2975fe7a84be7a84bf3f4f5e6e7e9ffffffd4d5d9585e6da30e2959a50bc7cee0cab696	3b3f4c464b5a515460ffffffa9adbc777f93e2975fe7a84be7a84b494c59585c671013204b505e777f93e61f44a7da1e4d5363cab696	8	Rainglow
rainglow-vegetable	Vegetable	e2dcddd6cecfd2cbcd5145476a5e60f0a56cf0a56cbc6b79bcae6bd8d1d2ccc5c7101320e6cec0f0a56ca30e2959a50bb2a2a5c6a52d	2d26273b3233413a3be2dcdd9d8a8df0a56cf0a56cbc6b79bcae6b3a3334484142101320604739f0a56ce61f44a7da1e635456d8ca96	8	Rainglow
rainglow-violaceous	Violaceous	e5e3efd6d3e6d3d1dd444349636168725ac1725ac1b58ad1944fc1dad8e3cdcbd6ffffffc7bfe3725ac1a30e2959a50b594b878d8593	2420382e294835304dbdb2f78e84c2725ac1725ac1b58ad1944fc12f2a453b3655ffffff382f5c725ac1e61f44a7da1e594b87cac4ce	8	Rainglow
rainglow-vision-colorblind	Vision Colorblind	fffffff2f2f2e3e3e300000066666681209ef878560b6aa50b6aa5edededd9d9d9ffffffdec5e681209ef878561ba2f7555555f87856	0000000d0d0d1c1c1cffffff757575fc4d1f136efb21c0fcfdba2c121212262626101320421408fc4d1ff878561ba2f755555521c0fc	8	Rainglow
rainglow-warlock	Warlock	fffffff2f2f2ebeaee4b4060796e8df46036b67ae8f78362f7a261f2f2f4e4e2e7101320fcd6cbf46036a30e2959a50baaaaaa7c86d6	4b4060574a6f5f5571ffffffb9b0cbf46036b67ae8f78362f7a261584d6b665d78101320774855f46036e61f44a7da1e7c6d967c86d6	8	Rainglow
rainglow-waste	Waste	fffffff2f2f2eaeaea44444472727243bdb2f7a8a5c5d671a9b553f2f2f2e3e3e3101320ceeeeb43bdb2a30e2959a50baaaaaad3b298	1b353a23454b2c454ab1c7cc68acb943bdb2f7a8a5c5d671e4f279263f44324b5010132025585943bdb2e61f44a7da1e3b6361f9d6bc	8	Rainglow
rebecca	Rebecca		292a446633993f4058f1eff8a0a0c52de0a77aa5ff6dfedfefe4a137385147485f1013202a595e2de0a7a0a0c56dfedf6666992de0a7	8	Tinted Theming
red-alert	Red Alert		762423000000853c3bffffffb2b2b2479bede878d671be6bbeb86b8033328b45441013206a4358479bedd52e4d71be6b525252479bed	8	Tinted Theming
red-planet	Red Planet		222222201f1f34322ec2b79090888069809e896492728271e8bf6a2d2c2a3a3833101320343a4269809e8c34327282717b777369809e	8	Tinted Theming
red-sands	Red Sands		79241e00000083362dd7c9a7b7af9b0071ffbb00bb00bb00e7b000803028873d33ffffff5a38590071ffff3f0000bb006e6e6e0071ff	8	Tinted Theming
rippedcasts	Rippedcasts		2b2b2b000000424242ffffff92929275a5b0ff73fda7ff60bfbb1f3a3a3a4b4b4b1013203e4b4e75a5b0cdaf95a7ff607c7c7c75a5b0	8	Tinted Theming
rose-pine-dawn	Rosé Pine Dawn	faf4edfffaf3e8e2e0575279716c8d907aa9ea9d34286983ea9d34efe9e5e2dcdc101320ded4db907aa9b4637a2869839893a5907aa9		8	Rosé Pine|Tinted Theming
rose-pine-moon	Rosé Pine Moon		2321362a273f38364be0def4908caac4a7e7f6c1773e8fb0f6c177302e433f3d531013204d4464c4a7e7eb6f923e8fb06e6a86c4a7e7	8	Rosé Pine|Tinted Theming
royal	Royal		100814241f2a1e16238e899d7f798e6480af664d9623801cb49d2719111e231b2910132026273c6480af90274b23801c3934466480af	8	Tinted Theming
saga	SAGA		05080a0a10141d2024dce2f7717b8ac9fff7dcc3f9f7ddfffbcbae14171b25292e101320384848c9fff7ffd4e9f7ddff141f27c9fff7	8	Tinted Theming
sagelight	Sagelight	f8f8f8e8e8e8e3e3e3383838585858a0a7d2c8a0d2a0d2c8ffaa61ebebebdbdbdb101320e1e3eea0a7d2fa8480a0d2c8b8b8b8a0a7d2		8	Tinted Theming
sakura	Sakura	feedf3f8e2e7ecdae0564448665055006e935e21802e916df6661ef2e1e7e5d4d9ffffffbcccda006e93df2d522e916d755f64006e93		8	Tinted Theming
sandcastle	Sandcastle		282c342c323b36383da899849f907e83a598d75f5f528b8ba07e3b31343a3b3c40101320404b4e83a59883a598528b8b665c5483a598	8	Tinted Theming
scarlet-protocol	Scarlet Protocol		1b153c101116321e45ed6a8e9797970271b6c930c700dc84faf9452a1b423b2248ffffff152d5c0271b6ff005100dc847f7f7f0271b6	8	Tinted Theming
sea-shells	Sea Shells		08131a17384c202527deb88d90816f1e495068d3f1027c9bfca02f171f22282c2bffffff0e21281e4950d15023027c9b6966601e4950	8	Tinted Theming
seafoam-pastel	Seafoam Pastel		2434345d6161374846d4e7d4b5b5b54d7b828a7167718c61ada16d30413f3e4f4cffffff2f46484d7b82825d4d718c619f9f9f4d7b82	8	Tinted Theming
selenized	Selenized	fbf3dbece3cce9e4cf53676d5f7175006dce825dc0428b00bc5819efe9d3e2decbffffffbad0d8006dcecc1729428b00909995006dce	103c48184956214a55adbcbc90a3a64695f7af88eb75b938ed86491b4550284f591013201e53764695f7fa575075b93872898f4695f7	8	Tinted Theming
selenized-black	Selenized-Black		1818182525252a2a2ab9b9b9818181368aeba580e270b433e67f4323232330303010132020364f368aebed4a4670b433777777368aeb	8	Tinted Theming
selenized-white	Selenized-White	ffffffebebebebebeb4747477474740054cf6b40c3008400ba3700f2f2f2e3e3e3ffffffbdd3f30054cfbf00000084008787870054cf		8	Tinted Theming
sequoia-monochrome	Sequoia Monochrome	edeef2e2e3e8d7d8dd28293042434e5f637050535e2e3038525666dfe0e4cfd0d5ffffffc8cad05f63705256662e30389da2ad5f6370	0f10141112161c1d228686907a7b847c829dd3d5de626983999eb217181d2122271013202b2e387c829d999eb262698343444d7c829d	8	Tinted Theming
sequoia-moonlight	Sequoia Moonlight	edeef2e2e3e8d7d8dd28293042434e9a5fd96a6a784a85d4c94da8dfe0e4cfd0d5101320d7c9ec9a5fd9c94da84a85d45657609a5fd9	0f10141112161c1d228686907a7b84c58fff9898a68eb6f5f58ee017181d2122271013203e3151c58ffff58ee08eb6f543444dc58fff	8	Tinted Theming
sequoia-retro	Sequoia Retro	edeef2e2e3e8d7d8dd28293042434e456a82bf52384a704e5f7982dfe0e4cfd0d5ffffffc1ccd5456a825f79824a704e565760456a82	0f10141112161c1d228686907a7b845c87a4da674b648f68829fa717181d212227101320232f395c87a4829fa7648f6843444d5c87a4	8	Tinted Theming
serendipity-midnight	Serendipity Midnight		1517261c1e2d2b2d3cdee0ef8d8f9e94b8ffa78bfa5ba2d0ee867923253433354410132036415e94b8ffee86795ba2d06b6d7c94b8ff	8	Tinted Theming
serendipity-morning	Serendipity Morning	f6f7fbeaebeee2e3ea3f43635055756288d8785fd02f7aabc25a4de9eaf0dbdce4101320d0daf26288d8c25a4d2f7aab6d72966288d8		8	Tinted Theming
serendipity-sunset	Serendipity Sunset		202231272938353746dee0ef888a99a0b6e8a392dc709bbdd1918f2d2f3e3d3f4e101320414861a0b6e8d1918f709bbd8d8f9ea0b6e8	8	Tinted Theming
seti	Seti UI		151718282a2b2a2c2dd6d6d643a5d555b5dba074c49fca56db7b5523242532343510132026404b55b5dbcd3f459fca5641535b55b5db	8	Tinted Theming
shades-of-purple	Shades of Purple		1e1e3f2c2c4b373754ffffff777fff6943ffff2c703ad900f92a1c2e2e4c40405cffffff3228716943ffd904293ad9008080806943ff	8	Tinted Theming
shadesmear	ShadeSmear	dbdbdbe4e4e4c7c7c72323231c1c1c376388d7ab5471983ba64270cececebfbfbfffffffb0bcc5376388cc545071983b4e4e4e376388	2323231c1c1c373737dbdbdbe4e4e4376388d7ab5471983ba642703030303f3f3fffffff28343d376388cc545071983bc0c0c0376388	8	Tinted Theming
shaman	Shaman		0010140120260e1e22818d8f707d8044998500599c00a9405d8aa909191d132326101320123431449985b12f2c00a940394751449985	8	Tinted Theming
shapeshifter	Shapeshifter	f9f9f9e0e0e0dfe1e01020153434343b48e3f996e20ed839e09448e9eae9d6d8d7ffffffc8cbf33b48e3e92f2f0ed8395555553b48e3		8	Tinted Theming
silk	Silk	e9f1efccd4d3d6dfde3851564b5b5f39aac96e65826ca38cd27f46dde6e4ced9d8101320bbdfe539aac9cf432e6ca38c5c787b39aac9	0e3c461d494e224d57c7dbdd9dc8cd46bddd756b8a73d8adfcab741b47512a545d1013201d5e6d46bdddfb695373d8ad58707346bddd	8	Tinted Theming
slate	Slate		21212121212123313435b1d281e2f0254a49a380d380d778c4c9bf222b2d24373cffffff222c2b254a49e1a7bf80d778c0f1f8254a49	8	Tinted Theming
sleepy-hollow	Sleepy Hollow		121213572000232121af9a91887a7d5e62b4a07c7b90773eb456001d1c1c2a2626ffffff26273d5e62b4b9393490773e665e6c5e62b4	8	Tinted Theming
smyck	Smyck		1b1b1b000000333333f7f7f78d8d8d62a3c4b98acc7da900c4a4002a2a2a3c3c3c1013202d3e4762a3c4b741317da90083838362a3c4	8	Tinted Theming
snazzy	Snazzy		282a3634353e3c3e49e2e4e5a5a5a957c7ffff6ac15af78eff9f4335374244465010132034536a57c7ffff5c575af78e78787e57c7ff	8	Tinted Theming
soft-server	Soft Server		211e2a2c273736333fe4dee98f87a295a6f4ff79c6b1f2a7f4b8702f2b373e3b471013203f415f95a6f4e965a5b1f2a76e678095a6f4	8	Tinted Theming
solarflare	Solar Flare	f5f7fae8e9ede4e7eb58687564737f33b5e1a363d57cc844e66b2beaedf1dde2e6101320c3e6f433b5e1ef52537cc84485939e33b5e1	18262f222e3828353ea6afb885939e33b5e1a363d57cc844e66b2b2230392d3b441013201f4b5d33b5e1ef52537cc84466758133b5e1	8	Tinted Theming
solarized-dark-higher-contrast	Solarized Dark Higher Contrast		001e260027311130379cc2c374a2a92075c7c61b6e6bbe6ca577050b293117373effffff0835502075c7d01b246bbe6c3a82982075c7	8	Tinted Theming
solarized-dark-patched	Solarized Dark Patched		001e260027310f2b32859596979e962075c7c61b6e728905a5770509262e143037ffffff0835502075c7d01b247289056e7c7b2075c7	8	Tinted Theming
sonokai	Sonokai		2c2e3433353f404247e2e2e39397a176cce0fc5d7ce7c664b39df3393b4047494e1013203f576176cce0fc5d7c9ed0727f84909ed072	8	Sonokai
sonokai-andromeda	Sonokai Andromeda		2b2d3a3336483f414de1e3e49295a46dcae8fb617eedc763bb97ee383a464648541013203c56676dcae8fb617e9ed06c7e82949ed06c	8	Sonokai
sonokai-atlantis	Sonokai Atlantis		2a2f383338463e434be1e3e49097a572cce8ff6578eacb64ba9cf3373c44454a521013203d586672cce8ff65789dd274828a9a9dd274	8	Sonokai
sonokai-espresso	Sonokai Espresso		312c2b39323045403fe4e3e1a1958f81d0c9f86882f0c66f9fa0e13e39384c474610132046575481d0c9f86882a6cd7790817ba6cd77	8	Sonokai
space-gray-eighties	Space Gray Eighties		21212115171c323231bdbaaea1a09e5485c0bf83c080a763fdc2532c2c2b3838361013202e3b4a5485c0ec5f6780a7637b7a795485c0	8	Tinted Theming
space-gray-eighties-dull	Space Gray Eighties Dull		21212115171c333332c9c6bc87898d7b8fa4a5779e91b377c6725a2d2d2c3a3a38101320383e437b8fa4b1495691b3776c6d707b8fa4	8	Tinted Theming
spaceduck	Spaceduck		16172d1b1c362e2f3decf0c18185967a5cccb3a1e65ccc96e39400252637363843ffffff3029567a5ccce334005ccc96686f9a7a5ccc	8	Tinted Theming
spacedust	Spacedust		0a1e245f4a41233535ecf0c1ab9e7f0e548be35a005cab96e3cd7b1a2d2f2c3e3cffffff0b2c3f0e548be35a005cab968975580e548b	8	Tinted Theming
spacemacs	Spacemacs		1f20222828282e2e30a3a3a3b8b8b84f97d7a31db167b11dffa50028292b3334351013202b3f514f97d7f2241f67b11d5858584f97d7	8	Tinted Theming
sparky	Sparky		072b3100313c214146f4f5f0499da94698cbd59ed778d64bff8f1c18393e2b494e1013201747594698cbff585d78d64b003b494698cb	8	Tinted Theming
spiderman	Spiderman		1b1d1e1b1d1e313334e3e3e3a7a8a52b3fff2435dbe22828e24655292b2c393b3cffffff1f26592b3fffe60712e228287b7d7c2b3fff	8	Tinted Theming
square	Square		1a1a1a0505052a2a2aacacab838383a9cdeb75507bb6377decebbe2424243030301013203f4950a9cdebe9897cb6377d4b4b4ba9cdeb	8	Tinted Theming
standardized	Standardized	ffffffeeeeeeeaeaea4444447676763173c59e57c231861fd7691df2f2f2e3e3e3ffffffc9dbf03173c5d03e3e31861f7676763173c5	222222303030333333c0c0c089898900a3f2b46ee05db129fc804e2d2d2d3a3a3a10132019445800a3f2e15d675db12989898900a3f2	8	Tinted Theming
stella	Stella		2b213c2f2541372d48998bad9587a9a5aad4c594ffacc79b8865c63328443c314d1013204b4564a5aad4c79987acc79b655978a5aad4	8	Tinted Theming
still-alive	Still Alive	f0f0f0d6d6d6dedcdc4c383b605758365eff9036ff30a860f0d848e5e3e3d7d4d5ffffffc0caf4365effd8000030a860a3a3a3365eff		8	Tinted Theming
stranger-theme-dimension-x	Stranger Theme Dimension X		1e1a1a322e2e342f2fe8d5d5b8a5a5c678ddff55aa8fae7eff6b6b2c27273c36361013204a324dc678ddff6b6b8fae7e9a7c7cc678dd	8	Stranger Theme|Tinted Theming
stranger-theme-hawkins	Stranger Theme Hawkins		2c221840362c41362be8dcc8b8ac9881a1c1b48eada3be8cd08770392f24483e3210132042434481a1c1bf616aa3be8c9e876681a1c1	8	Stranger Theme|Tinted Theming
stranger-theme-starcourt	Stranger Theme Starcourt		1a1a2e2e2e42313143eaeaeababababa55d3ff149300fa9affb34729293b39394a101320442959ba55d3ff6b6b00fa9a8c77c3ba55d3	8	Stranger Theme|Tinted Theming
stranger-theme-the-lab	Stranger Theme The Lab		1a1d262e313a30333ce0e5ecb0b5bc7fdbffb10dc92ecc40ff851b282b34383b44101320344e5e7fdbffff41362ecc4073879c7fdbff	8	Stranger Theme|Tinted Theming
stranger-theme-tigers	Stranger Theme Tigers		181e182c322c303630f5f5f5c5c5c581a2beb294bbb5bd68de935f272d27393e3910132033404381a2becc6666b5bd6875897581a2be	8	Stranger Theme|Tinted Theming
stranger-theme-upside-down	Stranger Theme Upside Down		0d111721252b272a2ff8f8f2c8c8c261afefc678dd98c379d19a661d2126303438101320233a4f61afefe06c7598c3797a849561afef	8	Stranger Theme|Tinted Theming
summercamp	Summercamp		1c18102a261c29251c96928086826e489bf0ff80805ceb5afba11b2521182e2a21101320273a4a489bf0e351425ceb5a504b38489bf0	8	Tinted Theming
summerfruit	Summerfruit	ffffffe0e0e0e5e5e51010100000003777e6ad00a100c918fd8900eeeeeedbdbdb101320cbdcf93777e6ff008600c918b0b0b03777e6	1515152020202a2a2ad0d0d0b0b0b03777e6ad00a100c918fd89002222223131311013201e2e4b3777e6ff008600c9185050503777e6	8	Tinted Theming
sundried	Sundried		1a1818302b2a2d2b2bc9c9c98a8a87485a988545515776449c5f2a262424343333ffffff262939485a98a6463d5776446b6b67485a98	8	Tinted Theming
swamp	Swamp	f1e3d1ddcebce1d3c164513e73614ebf79799e5581908d6a64513ee7d9c7dccdbb101320e4c7babf7979d09700908d6ab5a492bf7979	2420153a3124373225d2c3a4b8a58cc1666b91506c7a7653ebe0bb302b1f3e382a1013204d322bc1666bdb930d7a76535f4e41c1666b	8	Tinted Theming
synth-midnight	Synth Midnight Terminal	dddfe0cfd1d2c9cbcc28292a47484903aeffea5ce206ea61ea770dd0d2d3c2c4c5101320a4d2e803aeffb53b5006ea61a3a5a603aeff	0506081a1b1c1a1b1dc1c3c4a3a5a603aeffea5ce206ea61ea770d12131521222410132004324803aeffb53b5006ea6147484903aeff	8	Tinted Theming
tango	Tango		2e3436383e3f404647d3d7cf729fcf3465a475507b4e9a06ef29293a3f41474c4dffffff3041533465a4cc00004e9a065557533465a4	8	Tinted Theming
tango-adapted	Tango Adapted	fefffff1f1f1e2e3e300000075757500a1ffc17ecb59d500ef9b00ecededd8d9d9101320bce7ff00a1ffff000059d500cccccc00a1ff		8	Tinted Theming
tango-half-adapted	Tango Half Adapted	fefffff1f1f1e2e3e3000000757575008df5a86bb24cc300e28400ecededd8d9d9101320bce1fc008df5ff00004cc300cccccc008df5		8	Tinted Theming
tarot	Tarot		0e091d2a153c211529bb778cab64826e6080a45782a68e5aea4d601a112528192effffff2720376e6080c53253a68e5a74316b6e6080	8	Tinted Theming
tender	Tender		2828283838383e3e3eeeeeeeb8b8b8b3deefd3b987c9d05cdc96563636364646461013204c575cb3deeff43753c9d05c4c4c4cb3deef	8	Tinted Theming
terafox	Terafox		1525281d33372c3b3de6eaea7491915a93aaad5c7c7aa4a1ff834924333634434510132027424a5a93aae85c517aa4a14e51575a93aa	8	Nightfox|Tinted Theming
terracotta	Terracotta	efeae8dfd6d1ddd6d447373159453d6255748d59687a894abd6942e3dddbd6cfcdffffffcac3ca625574a750457a894ac0aca4625574	241d1a362b27342c28b8a59da78e84b0a4c3d8a2b0b6c68affa8882e27233a312e101320484046b0a4c3f6998fb6c68a594740b0a4c3	8	Tinted Theming
thayer-bright	Thayer Bright		1b1d1e1b1d1e333536f8f8f88e8f8d2656d68c54fe4df740f3fd212a2c2d3c3e3fffffff1e2c4e2656d6f926724df7406f71702656d6	8	Tinted Theming
the-hulk	The Hulk		1b1d1e1b1d1e2c2e2eb6b6b19495922424f4641e7313ce2f62e456262828323434ffffff1d1f562424f4259d1a13ce2f7274732424f4	8	Tinted Theming
tinta	Tinta		101012202023262627d8d6d09d9c9d8a9ab0b0a0b89aa890e8843a1e1e1f2e2e2f10132030343b8a9ab0d0726a9aa89062626a8a9ab0	8	Tinted Theming
tokio	Tokio		1c1c1d2b2b2d343336f7f1ff949199fd9353948ae37bd88ffca37a2b2b2d3d3c3f101320573b2bfd9353fc618d7bd88f78757cfd9353	8	Tinted Theming
tokyo-city	Tokyo City	fbfbfdf6f6f8e5e6eb343b594c505e34548a5a4a78485e30965027edeef2dddee4ffffffc7d0df34548a8c4351485e309699a334548a	171d231d252c2c3339d8e2ecb7c5d37aa2f7bb9af79ece6aff9e64252b31343b4110132031405a7aa2f7f7768e9ece6a5262707aa2f7	8	Tinted Theming
tokyo-city-terminal	Tokyo City Terminal	fbfbfdf6f6f8e4e5e828323a52627034548a5a4a7833635c965027ecedefdbdde0ffffffc7d0df34548a8c435133635cb7c5d334548a	171d231d252c2c3339d8e2ecb7c5d3539afcb62d658bd49cff9e64252b31343b41101320273e5b539afcd954688bd49c526270539afc	8	Tinted Theming
tokyo-night-moon	Tokyo Night Moon		2224361e203034374bc8d3f5818cbe82aafffca7eac3e88dffc7772e30433b3e531013203b476a82aaffff757fc3e88d3b426182aaff	8	Tokyo Night|Tinted Theming
tokyo-night-storm	Tokyo Night Storm		24283b16161e33374ca9b1d6898fae2ac3debb9af79ece6aa9b1d62d3246383d521013202650652ac3dec0caf59ece6a444b6a2ac3de	8	Tokyo Night|Tinted Theming
tokyo-night-terminal	Tokyo Night Terminal	d5d6dbcbccd1c6c7cd4c505e4c505e34548a5a4a7833635c965027cbcdd2c0c2c8ffffffabb4c634548a8c435133635c9699a334548a	16161e1a1b2623232d8c90a87a7e9b7aa2f7bb9af741a6b5ff9e641e1f28282833101320303a567aa2f7f7768e41a6b5444b6a7aa2f7	8	Tokyo Night|Tinted Theming
tokyo-night-terminal-storm	Tokyo Night Terminal Storm		24283b1a1b26323649a1a3b88a8ea77aa2f7bb9af741a6b5ff9e642d3144373a4e1013203a486c7aa2f7f7768e41a6b5444b6a7aa2f7	8	Tokyo Night|Tinted Theming
tokyodark	Tokyodark		11121d212234212330a0a8cd7980987199eea485dd95c561f6955b1b1d292629371013202a35537199eeee6d8595c5613539457199ee	8	Tinted Theming
tokyodark-terminal	Tokyodark Terminal		11121d1a1b2a212330a0a8cd7980987199eea485dd95c561f6955b1b1d292629371013202a35537199eeee6d8595c561282c347199ee	8	Tinted Theming
tomorrow	Tomorrow	ffffffe0e0e0ebebeb4d4d4c7576754271ae8959a8718c00f5871ff3f3f2e4e4e4ffffffcedaea4271aec82829718c00b4b7b44271ae		8	Tinted Theming
tomorrow-night	Tomorrow Night		1d1f21282a2e2f3233c5c8c6b4b7b481a2beb294bbb5bd68de935f292b2d36383a10132037414a81a2becc6666b5bd6896989681a2be	8	Tinted Theming
tomorrow-night-eighties	Tomorrow Night Eighties		2d2d2d3939393e3e3eccccccb4b7b46699cccc99cc99cc99f991573838384545451013203c49566699ccf2777a99cc999999996699cc	8	Tinted Theming
toy-chest	Toy Chest		23364a2c3f5725474f31d07b2db182325d968a5ddb199171da8e2624414d254d51ffffff27405e325d96be2d261991712f8288325d96	8	Tinted Theming
treehouse	Treehouse		1919193212002726249a907e8b806e57849996363c44a900a9810b2221202c2b2810132029353a578499b1270e44a9004f4330578499	8	Tinted Theming
tube	London Tube		231f201c3f95373334d9d8d8959ca1009ddc98005d00853ef386a1302c2d3e3b3c1013201a4051009ddcee2e2400853e737171009ddc	8	Tinted Theming
tweakcn-amber-minimal	Amber Minimal	fffffff9fafbe7e7e72626266b7280f59e0b986817ac630eb8571ef0f0f0dedede101320fce6c0f59e0bef44441a84416b72809d6b17	1717170f0f0f2e2e2ee5e5e5a3a3a3f59e0bf59e0bfbbf24f79a2e252525363636101320513a14f59e0bef44444ade80a3a3a3f2ab32	8	tweakcn
tweakcn-amethyst-haze	Amethyst Haze	f8f7faf1eff5e3e2e73d3c4f6b68808a79ab776a94a26220a75c35ebeaeedcdbe0101320dbd6e58a79abd95c5c247f4c6b6880766993	1a182316141e302e39e0ddefa09aada995c9a995c9fbbf24f4a83c2826313836421013203f394ea995c9e573734ade80a09aadb3a2d0	8	tweakcn
tweakcn-bold-tech	Bold Tech	fffffff5f3ffe8e8f1312e817c3aed8b5cf68257eaa7612bbd5833f1f0f6e0e0ec101320e1d5fd8b5cf6ef44441d86587c3aed7b54e1	0f172a1e1b4b262e41e0e7ffc4b5fd8b5cf6946af7fbbf24f79a2e1e26392e364a1013202f295f8b5cf6ef44444ade80c4b5fd9a75f8	8	tweakcn
tweakcn-bubblegum	Bubblegum	f6e6eef8d8eae5d7de5b5b5b696969d04f9996557a816342846255ebdce4dfd1d8101320ecbfd8d04f99f96f7043745569696995557a	12242e101f282b3943f3e3eae4a2b1fbe2a7fbe2a7fbbf24f4a24a22313b34414a1013204f554dfbe2a7e35ea44ade80e4a2b1fae2b3	8	tweakcn
tweakcn-caffeine	Caffeine	f9f9f9fbfbfbe1e1e1202020646464644a40644a40a15d0eb55818eaeaead8d8d8ffffffd2ccc9644a40e54d2e19824064646458423a	11111118181b292929eeeeeeb4b4b4ffe0c2ffe0c2fbbf24f49d272020203232321013204f473fffe0c2e54d2e4ade80b4b4b4fce3ca	8	tweakcn
tweakcn-candyland	Candyland	f7f9faffffffe1e3e43333336e6e6effc0cb856b709f5f16b75724e9ebecdadbdc101320f9eaeeffc0cbef44441f81436e6e6e7e676b	1a1d232f3436303338e5e5e5a3a3a3ff99ccff99ccfbbf24f79a2e282b31383b40101320563d4fff99ccef44444ade80a3a3a3faa7d1	8	tweakcn
tweakcn-claymorphism	Claymorphism	e7e5e4d6d3d1d1d0d11e293b5f67766366f15257c48e581b9d4e29d9d8d8c9c9cbffffffc5c4e76366f1ef44441972445f67765459c9	1e1b183a3633343230e2e8f09ca3af818cf8818cf8fbbf24f79a2e2c29273b3a38101320383852818cf8ef44444ade809ca3af929df7	8	tweakcn
tweakcn-clean-slate	Clean Slate	f8fafcf3f4f6e0e3e71e293b6b72806366f16063e8a16016b85824e9ebeed7dbdfffffffd1d4f96366f1ef4444187e466b7280575bd0	0f172a1e293b262e40e2e8f09ca3af818cf8818cf8fbbf24f79a2e1e26382f36481013202d3560818cf8ef44444ade809ca3af929df7	8	tweakcn
tweakcn-cosmic-night	Cosmic Night	f5f5fff0f0fadfdfeb2a2a4a6c6c8a6e56cf6e56cfa4601ab05736e7e7f2d7d7e4ffffffd2ccf36e56cfff54701c7f4a6c6c8a624eb7	0f0f1a1a1a2e262632e2e2f5a0a0c0a48fffa48ffffbbf24fc9f3b1e1e292f2f3b101320363056a48fffff54704ade80a0a0c0af9efd	8	tweakcn
tweakcn-cyberpunk	tweakcn Cyberpunk	f8f9faf0f0ffdedfe20c0c1d0c0c1dff00c8ce02a6a65c0cb84f09e7e8ebd5d5d9101320fab8edff00c8ff3d00147d3f0c0c1dd302a9	0c0c1d1e1e3f252535eceff48085a6ff00c8ff00c8fbbf24fc98191c1c2c2e2e3d1013204b0949ff00c8ff3d004ade808085a6fc2bd0	8	tweakcn
tweakcn-darkmatter	Darkmatter	fffffff3f4f6e5e6e71118276b7280d87943a6613ca75f0ebd571eeeeff0dbdcdf101320f5dcced87943ef44441587436b7280ac643d	121113121212252426c1c1c1888888e78a53e78a53fbbf24ccae421e1d1f2c2b2d101320493024e78a535f87874ade80888888e09467	8	tweakcn
tweakcn-elegant-luxury	Elegant Luxury	faf7f5f0ebe8e1dfdd1a1a1a57534e9b2c2c9b2c2ca9600ba44b10eae8e6d8d6d4ffffffe1c2c19b2c2c991b1b17813e57534e842929	1c191729252434312ff5f5f4d6d3d1b91c1cce6868fbbf24f79a2e2b28263d3a38ffffff451a18b91c1cef44444ade80d6d3d1ce6766	8	tweakcn
tweakcn-graphite	Graphite	f0f0f0eaeaeadbdbdb333333666666606060606060975c18a75020e3e3e3d4d4d4ffffffcbcbcb606060cc3333207c42666666585858	1a1a1a1f1f1f2f2f2fd9d9d9848484a0a0a0a0a0a0fbbf24f3a4382727273737371013203d3d3da0a0a0e066664ade80848484aaaaaa	8	tweakcn
tweakcn-kodama-grove	Kodama Grove	e4d7b0e2d1a2d5c8a35c4b3e6a5a4d8d9d4f665b417b5630775742dacda8d0c29f101320cdc8978d9d4fd98b7e4765426a5a4d665c42	3a3529413c334e483cede4d4a8a0968a9f7b94a684fbbf24e6a939474135554f431013204f513e8a9f7bb5766a4ade80a8a0969cab8b	8	tweakcn
tweakcn-midnight-bloom	Midnight Bloom	f9f9f9ffffffe3e3e33333336e6e6e6c5ce76c5ce79f5f16b75724ebebebdbdbdbffffffd4d0f46c5ce7ef44441f81436e6e6e6255c7	1a1d232f3436303338e5e5e5a3a3a36c5ce78477e7fbbf24f79a2e282b31383b40ffffff2f2d566c5ce7ef44444ade80a3a3a38275e7	8	tweakcn
tweakcn-modern-minimal	Modern Minimal	fffffff9fafbe9e9e93333336b72803b82f63972cfa76314bd5a22f1f1f1e0e0e0101320ccdffd3b82f6ef44441d87446b72803a74d3	1717172626262e2e2ee5e5e5a3a3a33b82f63b82f6fbbf24f79a2e2525253636361013202033513b82f6ef44444ade80a3a3a35a94f3	8	tweakcn
tweakcn-mono	Mono	fffffffafafae4e4e40a0a0a717171737373737373b06107c14408eeeeeedadadaffffffdbdbdb737373e7000b14843d717171606060	0a0a0a171717242424fafafaa1a1a17373737a7a7afbbf24fca4381b1b1b2e2e2effffff252525737373ff64674ade80a1a1a18b8b8b	8	tweakcn
tweakcn-nature	Nature	f8f5f0f0e9e0e4ded93e27236d4c412e7d322e7d32a35b10ae4c17ebe7e2dcd6d1ffffffc3d6bf2e7d32c62828227e3e6d4c41316e2f	1c2a1f2d3a2e333f35f0ebe5d7cfc44caf504caf50fbbf24eb92252b382d3c473d101320284d2c4caf50c628284ade80d7cfc46aba6b	8	tweakcn
tweakcn-neo-brutalism	Neo Brutalism	fffffff0f0f0e3e3e3000000333333ff3333d92b2bae5f057a4304edededd9d9d9101320ffcacaff333300000012823b333333d12a2a	0000003333331c1c1cffffffccccccff6666ff6666fbbf24fcd266121212262626101320421b1bff6666ffffff4ade80ccccccff8282	8	tweakcn
tweakcn-northern-lights	Northern Lights	f9f9faffffffe3e3e43333336e6e6e34a85a347f4c9f5f16b75724ebebecdbdbdc101320c6e4d034a85aef44441f81436e6e6e34804d	1a1d232f3436303338e5e5e5a3a3a334a85a34a85afbbf24f79a2e282b31383b4010132021413134a85aef44444ade80a3a3a354b373	8	tweakcn
tweakcn-notebook	Notebook	f9f9f9f0f0f0e4e4e43a3a3a505050606060606060a16218a26436ecececdcdcdcffffffd1d1d1606060c87a7a237e44505050595959	2b2b2b2121213e3e3edcdcdca0a0a0b0b0b0b0b0b0fbbf24f1ba4e3737374646461013204e4e4eb0b0b0d9afaf4ade80a0a0a0b8b8b8	8	tweakcn
tweakcn-ocean-breeze	Ocean Breeze	f0f8ffe0f2fedce4ec3741516b728022c55e2e7c57a06420ab582fe3ebf3d4dde5101320baebd522c55eef444422814c6b72802e7c57	0f172a1e293b242c3dd1d5db7a818e34d39934d399fbbf24f79a2e1d24362c344510132019484734d399ef44444ade807a818e50d3a5	8	tweakcn
tweakcn-pastel-dreams	Pastel Dreams	f7f3f9e9d8fde2dfe737415168707ea78bfa6f66a698612490654deae7eddad8e0101320e2d8f9a78bfafca5a5237c4d68707e6e66a4	1c19173f324a323031e0e7ff9ca3afc0aafdc0aafdfbbf24fbb74b2a272739383a101320473f53c0aafdfca5a54ade809ca3afc6b5fd	8	tweakcn
tweakcn-perpetuity	Perpetuity	e8f0f0daebedd0dedf0a4a553c757a06858e0776808665269d572bd8e4e5c7d7d9ffffffadd4d706858ed13838117b4f3c757a077882	0a1a200c20251131364de8e836a5a54de8e84de8e8fbbf24f5982b0f282e14393e1013201b50544de8e8e83c3c4ade8036a5a54de8e8	8	tweakcn
tweakcn-quantum-rose	Quantum Rose	fff0f8ffedf6f3d8e791185cbb3e7fe6067ad50a74b94c2dc0463ff7e1edefd0e1fffffff9b3d7e6067ad138693b794fbb3e7fd70975	1a09221c0d25331c3affb3ffd67ad6ff6befff6beffbbf24fc923d2a15313c2343101320562257ff6befff28764ade80d67ad6ff78f2	8	tweakcn
tweakcn-retro-arcade	Retro Arcade	fdf6e3eee8d5e2e1d1073642073642d33682c9367f9a6418ae551fece9d8d8d9cbfffffff2c4cad33682dc322f128248073642ae3676	002b3607364210384293a1a193a1a1d33682a38699fbbf24f295270a333d163d46ffffff372e4ad33682dc322f4ade8093a1a1a3879a	8	tweakcn
tweakcn-sage-garden	Sage Garden	f8f7f4fafaf8e0dfde1a1f2e6b72807c908264746da05d12ac541ee8e8e6d7d7d6101320d8dcd67c9082c73e3a1782436b728062736c	0a0a0a0f0f0f242424f5f5f5a0a0a07c90827c9082fbbf24f79a2e1a1a1a2d2d2d101320282d297c9082ef44444ade80a0a0a092a297	8	tweakcn
tweakcn-soft-pop	Soft Pop	f7f9f3ffffffdcded80000003333334f46e54f46e5a35905ba5318e6e8e2d2d4cfffffffcbcaef4f46e5ef444412823b3333334139bc	0000001a212b1c1c1cffffffcccccc818cf8818cf8fbbf24faa83b121212262626101320222440818cf8f871714ade80cccccc98a1f9	8	tweakcn
tweakcn-solar-dusk	Solar Dusk	fdfbf7f1e9dae9e6e14a3b3378716cb45309b45309a76216a34d18f0eee9e2dedaffffffeacfb9b45309991b1b26844378716ca14f11	1c191729252434312ff5f5f4a8a29ef97316f97316fbbf24f291252b28263d3a38101320553017f97316dc26264ade80a8a29ef88a3e	8	tweakcn
tweakcn-starry-night	Starry Night	f5f7fae3eaf2dde0e51a22383a5ba03a5ba03a5ba0a05e157e4b1de6e8ecd4d7ddffffffc4cee33a5ba02d1e2f177c453a5ba034518d	181a2423243a2f313be6eaf37a88a13a5ba06e86b9fbbf24e09c3a262932373943ffffff212b443a5ba0a04a6c4ade807a88a16e87b9	8	tweakcn
tweakcn-sunset-horizon	Sunset Horizon	fff9f5fff0ebeae3e03d343678716cff7e5fa85d4da26017b65425f1ebe8e2dbd8101320ffd9ceff7e5fe6394622824478716ca45c4c	2a2024392f35403639f2e9e4d7c6bcff7e5fff7e5ffbbf24f5972e382e31483e41101320613833ff7e5fe639464ade80d7c6bcfd9177	8	tweakcn
tweakcn-tangerine	Tangerine	e8ebeddddfe2d4d7d9333333636974e05d38a34e36975c18a45226dbdee0cdcfd1101320e6c6bee05d38ef4444227641636974a54e36	1c24332a303f323947e5e5e5a3a3a3e05d38e16b49fbbf24f79a2e2a323f3a414e1013204f3334e05d38ef44444ade80a3a3a3e17557	8	tweakcn
tweakcn-vintage-paper	Vintage Paper	f5f1e6ece5d8e2ddd34a3f357d6b56a67c52866748995e1ba15823e9e5dadbd6cb101320e0d3c0a67c52b54a352b7b427d6b56866748	2d26213a322c423b35ece5d8c5bcacc0a080c0a080fbbf24e69c293a332e4a433c10132053463ac0a080b54a354ade80c5bcacc8ac90	8	tweakcn
tweakcn-violet-bloom	Violet Bloom	fdfdfdf5f8fbe1e1e10000005252527033ff7033ffae5f05b5551aebebebd7d7d7ffffffd8c8fe7033ffe54b4f12823b5252525c2ad1	1a1b1e161618323235f0f0f0a0a0a08c5cff966bfefbbf24faa83b292a2d3a3b3e101320382c598c5cfff871714ade80a0a0a09e77fc	8	tweakcn
twilight	Twilight		1e1e1e3235372d2d2da7a7a78785887587a69b859d8f9d6acda8692828283333331013203539417587a6cf6a4c8f9d6a5f5a607587a6	8	Tinted Theming
ubuntu	Ubuntu		300a242e343645233aeeeeec9497913465a475507b4e9a06c4a0003d1a324d2c42ffffff3122453465a4cc00004e9a067477723465a4	8	Tinted Theming
ultra-violet	Ultra Violet		242728232628353839c1c2c2a1a3a347dffbd630ffb5ff00fff7272f32333c3e3f1013202d575f47dffbff0090b5ff0081848447dffb	8	Tinted Theming
under-the-sea	Under The Sea		0010150220261c2a2fffffff76828644998500599c00a94058809c122125263438101320123432449985b12f2c00a940394751449985	8	Tinted Theming
unikitty-reversible	Unikitty Reversible		2e2a314b484e3e3b41c3c2c4a5a3a67864fab33ce817ad98d6540738353b4441471013204139657864fad8137f17ad988785897864fa	8	Tinted Theming
uwunicorn	UwUnicorn		241b262f2a3f3a2f3aeed5d99a7d996a9eb578a38fc965bfde5b44322833423741101320363d4b6a9eb5877bb6c965bf6c3cb26a9eb5	8	Tinted Theming
valua	Valua		131f1f21313222312e98c1a36d98774ed2d2a874e059d678e6b4661c2a28273733101320224e4e4ed2d2d7586e59d6783e5c534ed2d2	8	Tinted Theming
vibrant-ink	Vibrant Ink		0000000f0f0f1c1c1cffffffa5a5a544b3cc9933ccccff04ffcc00121212262626101320122f3544b3ccff6600ccff047d7d7d44b3cc	8	Tinted Theming
vice	Vice		17191e22262d2427308b9cbe75839f00eaff00f6d90badff85ffe01f2229282d36101320114f5900eaffff29a80badff383a4700eaff	8	Tinted Theming
violet-dark	Violet Dark		1b1d1f2d2f31282b2d8d9b9d8686832e8bced13a8285981cb4881d2326282c3032101320203a4d2e8bcec94c2285981c6567672e8bce	8	Tinted Theming
vitesse	Vitesse	fffffff7f7f7e9e9e9393a347576721c6b481e754fb569592f798af1f1f1e1e1e1ffffffc4d9cf1c6b48ab59591e754fa0ada059873a	121212181818272625cecabe8584804d93754d9375c98a7d4c9a911f1f1e2e2e2c10132021342c4d9375cb76764d937568766880a665	8	Vitesse
vitesse-black	Vitesse Black		000000121212131312afaca27d7c784d93754d9375c98a7d4c9a910c0c0b1a1a1810132014261e4d9375cb76764d937565736580a665	8	Vitesse
vitesse-soft	Vitesse Soft	f1f0e9e7e5dbdddcd5393a346d6d671c6b481e754fb569592f798ae4e3dcd5d5ceffffffbacdbf1c6b48ab59591e754fa0ada059873a	222222292929353533cfcbbf8c8b874d93754d9375c98a7d4c9a912e2e2d3c3b3a1013202d3f384d9375cb76764d93756a786a80a665	8	Vitesse
warm-neon	Warm Neon		3f3f3f0000004b504cafdab6e7dad04260c5f81ffb38b139dae145474a47505651ffffff4048624260c5e2434538b139f2ebe64260c5	8	Tinted Theming
wez	Wez		000000000000131313aeaeae9090905455cbcc55cc55cc55cdcd550c0c0c1a1a1affffff1616355455cbcc555555cc557272725455cb	8	Tinted Theming
wild-cherry	Wild Cherry		1f1626000506342f3edafaff7fcad3883cdcececec2ab250ffd16f2c26353b3847ffffff3a2055883cdcd940852ab2503fb3ce883cdc	8	Tinted Theming
windows-10	Windows 10	f2f2f2e5e5e5e2e2e25e5e5e6d6d6d0037da88179813a10ef9f1a5e8e8e8dcdcdcffffffb3c1ec0037dac50f1f13a10ecccccc0037da	0c0c0c2f2f2f212121ccccccb9b9b93b78ffb4009e16c60cc19c0019191929292910132018284b3b78ffe7485616c60c7676763b78ff	8	Windows|Tinted Theming
windows-95	Windows 95	fcfcfce0e0e0eaeaea5454547474740000a8a800a800a800fcfc54f0f0f0e3e3e3ffffffbabae60000a8a8000000a800a8a8a80000a8	0000001c1c1c121212a8a8a87e7e7e5454fcfc54fc54fc54a854000c0c0c191919ffffff1616425454fcfc545454fc545454545454fc	8	Windows|Tinted Theming
windows-highcontrast	Windows High Contrast	fcfcfce8e8e8eaeaea545454747474000080800080008000fcfc54f0f0f0e3e3e3ffffffbabadc000080800000008000c0c0c0000080	0000001c1c1c151515c0c0c0a2a2a25454fcfc54fc54fc548080000d0d0d1d1d1dffffff1616425454fcfc545454fc545454545454fc	8	Windows|Tinted Theming
windows-nt	Windows NT	ffffffeaeaeaeeeeee666666757575000080800080008000ffff00f4f4f4e8e8e8ffffffbdbdde000080800000008000c0c0c0000080	0000002a2a2a151515c0c0c0a1a1a10000ffff00ff00ff008080000d0d0d1d1d1dffffff0000420000ffff000000ff008080800000ff	8	Windows|Tinted Theming
wombat	Wombat		1717170000002d2c2bdedacf87857f5da9f6e86affb1e869ead89c252524353433101320293d515da9f6ff605ab1e8695c5b585da9f6	8	Tinted Theming
woodland	Woodland		231e18302b25352f29cabcb1b4a49088a4d3bb90e2b7ba53ca7f322f29233c362f1013203d414988a4d3d35c5cb7ba539d8b7088a4d3	8	Tinted Theming
wryan	Wryan		1010103131311f1f1e999993797e7d3955735e468c2873737c7c991a1a19252524ffffff1b222a3955738c4665287373505456395573	8	Tinted Theming
x	X		050505161616201f21f7f1ff8a878efd9353948ae37bd88ffca37a16161729282b101320452a19fd9353fc618d7bd88f6b686efd9353	8	Tinted Theming
xcode-dusk	XCode Dusk		282b352b2e38343740939599909296790eadb21889df0002786dc52f323c383b44ffffff3d2354790eadb21889df0002686a71790ead	8	Tinted Theming
yesterday	Yesterday		1d1f21282a2e313335d6d6d68e908c4271ae8959a8718c00f5871f2a2c2e393a3cffffff2734464271aec82829718c009698964271ae	8	Tinted Theming
yesterday-bright	Yesterday Bright		343d464f5b66474f58dfe1e8c0c5ce7aa6dac397d8b9ca4ae78c454048514e565e10132046586c7aa6dad54e53b9ca4aa7adba7aa6da	8	Tinted Theming
yesterday-night	Yesterday Night		343d464f5b66474f58dfe1e8c0c5ce81a2beb294bbb5bd68de935f4048514e565e10132048576581a2becc6666b5bd68a7adba81a2be	8	Tinted Theming
zenbones	Zenbones		1919192223232a2b2cb4bdc36099c0cf86c165b8c1d68c67e8838f242425303233101320483545cf86c13d3839d68c67b77e64cf86c1	8	Tinted Theming
zenbones-duckbones	Duckbones		0e101a22253626292cebefc0b3b69200a3cb795cccaeb18daeb18d1d20262f31331013200a364800a3cbe036005dcd975a5f7bebefc0	8	Zenbones
zenbones-forestbones	Forestbones	faf3e1f0dc99e7e2d34f5b626271793a94c48da20073848d73848deee8d8e0dcce101320c8dad93a94c4f855508da2009a90714f5b62	2c343a3b464e414649e7dcc4b2a7907fbcb4a9c181ada28bada28b394044484d4f10132042575a7fbcb4e67c7fa9c1816e7b85e7dcc4	8	Zenbones
zenbones-kanagawabones	Kanagawabones		1f1f2831313f343338ddd8bba8a48d7eb3c9ddd8bba29e89a29e892c2c323c3b3e1013203845527eb3c9e46a7898bc6d696977ddd8bb	8	Zenbones
zenbones-neobones	Neobones	e5ede6cddbcfcfd8cf202e18415934286486202e18476038476038d7e0d8c7d0c7ffffffb4c9cd286486a8334c567a30878d88202e18	0f191f1d2c35232e32c6d5cf98a39e8190d4c6d5cf939e99939e991c262b2a35391013202d384e8190d4de6e7c90ff6b536977c6d5cf	8	Zenbones
zenbones-nordbones	Nordbones		2f35413f4756444955ebeef3a5b4cd8fbcba81a1c19eafc98fbcba3c424d4b515c1013204858608fbcbac1616aa4be8d737c9087bfce	8	Zenbones
zenbones-rosebones	Rosebones	fbf6f0f1ddc3ece2dd7243419f605c5795a0286a84ab6763ab6763f1e9e4e6dbd6101320d0dddb5795a0b5637a286a84a18e72724341	1a18252d2a3d302d38e1d4d4bf9b999ccfd8317490bc9493bc949328253138343f1013203c48549ccfd8eb719331749069657ee1d4d4	8	Zenbones
zenbones-seoulbones	Seoulbones	e2e2e2cfcfcfd2d2d25555556464640084a30084a34a7587896500d8d8d8cdcdcdffffffa7cad20084a3dc52846285626285626c6b20	4b4b4b5c5c5c5b5b5bddddddbbbbbb97bdde97bddeabc4dbf7e0b35555556161611013205f697197bddee388a398bd99719871dfdfc1	8	Zenbones
zenbones-tokyobones	Tokyobones	d6d7dcc2c3cbc4c6cd333a57515b8534548c5a4a795b6694176775cbccd3bebfc8ffffffacb5c734548c8b435134645d7c7e89333a57	1a1b262c2d3d2c2e3dc0caf57e98eb7ba2f7bb9bf77592ea2bc4de262734333545101320333e5c7ba2f7f7789074dbcb65677dc0caf5	8	Zenbones
zenbones-vimbones	Vimbones	f0f0cad9d9b7dbdbba3535355c5c5c286486156a296363632a6535e3e3c0d4d4b4ffffffbcccb8286486a8334c4f6c318c8c7c353535		8	Zenbones
zenbones-zenwritten	Zenwritten	eeeeeed7d7d7dadada3535355c5c5c286486353535636363636363e1e1e1d2d2d2ffffffbbcad3286486a8334c4f6c318b8b8b353535	1919192c2c2c2b2b2bbbbbbb8e8e8e6099c0bbbbbb8b8b8b8b8b8b2424243131311013202b3a446099c0de6e7c819b69686868bbbbbb	8	Zenbones
zenburn	Zenburn		3838384040404a4a48dcdccca5a59e7cb8bbdc8cc35f7f5fdfaf8f43434251514e1013204a595a7cb8bbdca3a35f7f5f6f6f6f7cb8bb	8	Tinted Theming
`;
