// ThemeSpace in Obsidian. Its side bar lists the themes. If the ThemeSpace hub has Obsidian, a
// pick is for every app in its group. If not, it's for this vault, and nothing else is needed.
const { ItemView, Notice, Platform, Plugin, SearchComponent, setIcon } = require("obsidian");

const VIEW = "themespace";
const NAME = "ThemeSpace";
const SWATCHES = ["background", "surface", "muted", "accent", "syntaxString", "syntaxKeyword", "syntaxNumber"];

/** The hub's program, if it left its name. */
function program() {
  if (!Platform.isDesktopApp) return;
  const { env } = process;
  try {
    const data = env.XDG_DATA_HOME || `${env.HOME}/.local/share`;
    return require("fs").readFileSync(`${data}/themespace/program`, "utf8").trim();
  } catch {}
}

/** What the hub says. Nothing once it said what's wrong, and false if there's none or it doesn't have Obsidian. */
const ask = (...args) =>
  new Promise((done) => {
    const path = program();
    if (!path) return done(false);
    require("child_process").execFile(path, ["pick", "--app", "obsidian", ...args], { maxBuffer: 1 << 26 }, (error, out, wrong) => {
      if (!error) return done(out);
      if (error.code === 3 || error.code === "ENOENT" || error.code === "EACCES") return done(false);
      new Notice(`ThemeSpace: ${wrong.trim()}`);
      done();
    });
  });

/** The themes it carries, as the hub would say them. The first nine colors are those the list shows. */
function carried() {
  const [names, ...lines] = TABLE.split("\n").filter(Boolean);
  const all = names.split(" ");
  const colors = (text, most = all.length) =>
    text ? Object.fromEntries(all.slice(0, most).map((name, i) => [name, `#${text.slice(i * 6, i * 6 + 6)}`])) : null;
  return lines.map((line) => {
    const [id, name, light, dark, radius] = line.split("\t");
    return { id, name, light: colors(light, 9), dark: colors(dark, 9), radius: Number(radius), every: (mode) => colors(mode === "light" ? light || dark : dark || light) };
  });
}

/** Its style sheet: one theme for light mode, one for dark. */
function css(light, dark) {
  const halves = { light: light.every("light"), dark: dark.every("dark") };
  return CSS.replace(/\{\{([^}]+)\}\}/g, (_, place) => {
    if (place === "name") return [...new Set([light.name, dark.name])].join(" and ");
    const [, part] = place.split("radius");
    if (part !== undefined) return String(dark.radius * Number(part.slice(1) || 1));
    const [mode, name] = place.split(".");
    return halves[mode][name].slice(1);
  });
}

class Themes extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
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
    this.find = new SearchComponent(this.contentEl).setPlaceholder("Find a theme").onChange(() => this.show());
    this.find.containerEl.style.margin = "0 0 8px";
    this.find.inputEl.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.isComposing) this.list.querySelector("[role=button]")?.click();
    });
    this.others = this.contentEl.createDiv({ cls: "setting-item-description" });
    this.others.style.margin = "0 0 8px";
    this.list = this.contentEl.createDiv();
    // The hub, or another app in the group, changed it.
    this.registerEvent(this.app.workspace.on("css-change", () => this.load_()));
    await this.load_();
  }

  async load_() {
    this.every = await this.plugin.every();
    this.show();
  }

  show() {
    if (!this.every) return;
    const { themes, others } = this.every;
    this.others.setText(others.length ? `Themes here also change ${others.join(", ")}` : "");
    this.others.toggle(others.length > 0);
    this.list.empty();
    const words = this.find.getValue().toLowerCase();
    const found = themes.filter((theme) => theme.name.toLowerCase().includes(words));
    for (const theme of found) {
      const row = this.list.createDiv({ cls: "tree-item-self is-clickable", attr: { role: "button", tabindex: "0" } });
      row.style.cssText = "align-items: center; gap: 8px; padding-inline-start: 8px; margin-inline-start: 0";
      const colors = theme.dark ?? theme.light;
      const swatch = row.createDiv();
      swatch.style.cssText = "display: flex; flex: none; width: 56px; height: 16px; border-radius: 4px; overflow: hidden";
      if (colors) for (const name of SWATCHES) swatch.createDiv().style.cssText = `flex: 1; background: ${colors[name]}`;
      row.createDiv({ cls: "tree-item-inner", text: theme.name }).style.flex = "1";
      if (theme.note) row.createDiv({ cls: "tree-item-flair", text: theme.note });
      if (theme.on) {
        row.toggleClass("is-active", true);
        setIcon(row.createDiv({ attr: { "aria-label": "On" } }), "check");
      }
      const pick = async () => {
        await this.plugin.pick(theme);
        await this.load_();
      };
      row.addEventListener("click", pick);
      row.addEventListener("keydown", (event) => event.key === "Enter" && pick());
    }
    if (!found.length) this.list.createDiv({ cls: "setting-item-description", text: "No theme by that name" });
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

  /** Every theme: the one that's on, those the vault has, ours, and the way back. */
  async every() {
    const said = await ask("--json");
    if (said === undefined) return;
    const pick = this.kept();
    const every = said ? JSON.parse(said) : { others: [], light: pick?.light, dark: pick?.dark, themes: carried() };
    const { themes: named = {}, oldThemes = [] } = this.app.customCss;
    // Ours, and the hub's.
    const mine = [...Object.keys(named), ...oldThemes]
      .filter((name) => name !== NAME && name !== "ThemeSpace hub")
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ own: name, name, note: "Installed" }));
    const themes = [...mine, ...every.themes, { own: "", name: "Obsidian's default", note: "Built in" }];
    for (const theme of themes) {
      theme.on = pick?.own !== undefined ? theme.own === pick.own : theme.own === undefined && [every.light, every.dark].includes(theme.id);
    }
    themes.sort((a, b) => Number(b.on) - Number(a.on));
    if (pick) themes.push({ forget: true, name: "My own settings" });
    return { ...every, themes };
  }

  async pick(theme) {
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
    const said = await ask(theme.id);
    // The hub's is on now, and stays.
    if (said === undefined) return;
    if (said !== false) return this.keep();
    const all = carried();
    const one = all.find(({ id }) => id === theme.id);
    if (!one) return void new Notice("ThemeSpace: Obsidian isn't in the hub any more.");
    // One that's only light or dark leaves the other as it is.
    const kept = (mode) => all.find(({ id }) => id === old?.[mode]) ?? one;
    const [light, dark] = [one.light ? one : kept("light"), one.dark ? one : kept("dark")];
    const { adapter } = this.app.vault;
    const folder = `${this.app.vault.configDir}/themes/${NAME}`;
    await adapter.mkdir(folder);
    await adapter.write(`${folder}/manifest.json`, JSON.stringify({ name: NAME, version: "1.0.0", minAppVersion: "1.0.0", author: NAME }, undefined, 2));
    await adapter.write(`${folder}/theme.css`, css(light, dark));
    await css_.readThemes();
    await this.keep({ light: light.id, dark: dark.id, theirs });
    // It reads the same one again only after another.
    if (css_.theme === NAME) css_.setTheme("");
    css_.setTheme(NAME);
  }

  async keep(pick) {
    if (!pick && !this.saved.pick) return;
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
const TABLE = `background surface hover foreground muted accent syntaxKeyword syntaxString syntaxNumber elevated border accentForeground selection accentFill error success syntaxComment syntaxFunction
comfy	Comfy	f4f4fae9eaf3dedee528283b6a6b7d6157af6157af946d249f6032e6e6edd5d5ddffffffcecbe76157afb842512e805f6a6b7d574f9a	23283d1e2233373c4edadada8e92977289da7289daeaca8be3a5791013203e43551013203841667289dad2505043b5818e92978598da	8
afterglow	Afterglow	fbf4edf0e4dce5ded8372a2b826d6aa25744a25744906827996036ede6dfded6d0ffffffe4cbc1a25744af4e5860734c826d6a8f4f40	292329211c223f383df0e4dcb1a0a2e2a58be2a58becc489e6b189373136474044101320594542e2a58bd88588aebd92b1a0a2e5b09a	8
matcha	Matcha	f2f5e9e5ebdadde0d42f382e707b6758704d58704d8e6e3494663be4e8dcd5d9cdffffffcad2c058704da3534b4e7754707b67516647	242b271d232039403ae0e6d898a697a6bf93a6bf93d5bf89d3b087313833404742101320465143a6bf93cd8c8295bf9b98a697b0c69f	8
tideline	Tideline	eff7f8e0edf0d9e3e4243d45637f86347787347787886d3394653de1eaebd1dbddffffffbed6db347787b0525439745f637f86316d7b	192c3614252e2e414ad7e9eb88a4ad79b9c579b9c5dcc59addb79826394336485110132032515b79b9c5df969289c5b188a4ad8ac2cc	8
papertrail	Papertrail	f9f6efefebe1e4e1da373831827e705c70965c70968c6a2b946435ebe9e2dcdad3ffffffd0d3d85c7096a8574c60754e827e70556684	2b292523211e403d38e8e1d5aaa18fb5c0d8b5c0d8d2b886d1af8938363147453f1013204f5054b5c0d8ce9990a7b896aaa18fbec6d7	8
orchid	Orchid	f8f2faeee3f1e3dce63d29478b74949163aa9163aa8b6c32966446ebe4eddcd4dfffffffddcde59163aaaf52754776658b7494825998	282331201b283d3846e9e0f0a59aacc3a0dec3a0dedbc397dcb69e36303e453f4e10132050445ec3a0dedf96ad95bdaca59aaccaace1	8
dracula	Dracula	fffbebf5f1e1e6e3d51f1f1f6c664b644ac9a3144d846e15644ac9ebe6d4d6d0bdffffffd7cde2644ac9cb3a2a14710a6c664b14710a	282a3621222c3f414bf8f8f28b95b7bd93f9ff79c6f1fa8cbd93f934374644475a1013204f4569bd93f9ff555550fa7b6272a450fa7b	8
one-dark	Atom One Dark	fafafaf0f0f1e5e5e6383a42696c774078f2a626a450a14f986801e5e5e6d3d4d8101320cad8f84078f2e4564950a14fa0a1a74078f2	282c3421252b363b43abb2bf7f848e61afefc678dd98c379d19a662c313c3e4451101320374e6561afefe06c7598c3795c637061afef	6
catppuccin	Catppuccin	eff1f5e6e9efdddfe64c4f696c6f858839ef8839ef40a02bfe640bdce0e8ccd0daffffffd4c1f38839efd20f3940a02b8c8fa11e66f5	1e1e2e181825313244cdd6f4a6adc8cba6f7cba6f7a6e3a1fab38731324445475a1013204b4162cba6f7f38ba8a6e3a16c708689b4fa	10
tokyo-night	Tokyo Night	e1e2e7d5d6dbced0d7343b586172b02e7de99854f1587539b15c00c4c8dab4b5b9101320b2c8e82e7de9f52a65587539848cb52e7de9	1a1b2616161e2c2e3dc0caf5787c997aa2f7bb9af79ece6aff9e6424283b292e42101320333e5c7aa2f7f7768e9ece6a565f897aa2f7	8
nord	Nord	eceff4e5e9f0d7dae02e34404c566a5e81ac5e81ac5f7d4b8f6a88d8dee9c8d0e0101320c7d2e15e81acbf616a5f7d4b6a768c4c7299	2e3440272c36434954eceff49aa5ba88c0d081a1c1a3be8cb48ead3b42524c566a10132045586588c0d0bf616aa3be8c616e8888c0d0	6
gruvbox	Gruvbox	fbf1c7f2e5bce6ddb73c3836665c54af3a039d000679740e8f3f71ebdbb2d5c4a1ffffffe7c194af3a039d000679740e7c6f64b57614	2828281d20213d3c37ebdbb2a89984fe8019fb4934b8bb26d3869b3c3836504945101320603f24fe8019fb4934b8bb26928374fabd2f	4
rose-pine	Rosé Pine	faf4edfffaf3e8e2e0575279797593d7827e286983ea9d34d7827ef2e9e1dfdad9101320f1d6d0d7827eb4637a2869839893a5b4637a	1917241f1d2e2f2d3be0def4908caaebbcba31748ff6c177ebbcba26233a403d5210132050424bebbcbaeb6f929ccfd86e6a86eb6f92	10
solarized	Solarized	fdf6e3eee8d5ebe7d7586e75657b83268bd28599002aa198d33682e6dfc9d3ccb8101320c5dadf268bd2dc322f85990093a1a1268bd2	002b3607364210384293a1a1657b83268bd28599002aa198d336820b3d4a1c4e5b1013200a445f268bd2dc322f859900586e75268bd2	4
kanagawa	Kanagawa	f2ecbce7dba0e1dbb2545464716e614d699b624c836f894eb35b79dcd5acc9c095ffffffc7cab34d699bc840536f894e8a89804d699b	1f1f2816161d343338dcd7ba9a998e7e9cd8957fb898bb6cd27e992a2a373636461013203840567e9cd8ff5d6298bb6c7271697e9cd8	8
everforest	Everforest	fdf6e3f4f0d9ebe7d75c6a728291818da101f855528da101df69baefebd4d8d3ba101320e0e0a88da101f855528da101939f913a94c5	2d353b232a2e3f4547d3c6aa859289a7c080e67e80a7c080d699b6343f444752581013204d594da7c080e67e80a7c0808592897fbbb3	8
github	GitHub	fffffff6f8fae6e7e71f2328656d760969dacf222e0a30690550aeeaeef2d0d7deffffffbfd8f50969dacf222e1a7f376e77818250df	0d1117161b2225292fe6edf38b949e2f81f7ff7b72a5d6ff79c0ff21262d30363d101320162e512f81f7f851493fb9508b949ed2a8ff	6
monokai	Monokai	fafafaf0f0ece3e3e227282275715ee11d64e11d64a386007c3aede6e6e0d4d4ccfffffff4c1d3e11d64d91b5c5f8c0090908a5f8c00	2728221e1f1c3e3f39f8f8f290908aa6e22ef92672e6db74ae81ff3e3d3249483e101320485825a6e22ef92672a6e22e75715ea6e22e	4
ayu	Ayu	fafafaf3f4f5e9e9ea5c6166787f87e67e22fa8d3e86b300a37acce7e8e9d8d9db101320f5dac2e67e22f0717186b300abb0b6f2ae49	1f2430191e2a323641cbccc6707a8cffcc66ffa759bae67ed4bfff272d38333b4a10132059503effcc66f28779bae67e5c6773ffd580	8
vesper	Vesper	fafafaf2f2f2e0e0e0101010666666b85d196666660f7a5cb85d19e8e8e8dcdcdcffffffe9d1c0b85d19cc33330f7a5c888888b85d19	1010101616162a2a2affffffa0a0a0ffc799a0a0a099ffe4ffc7991c1c1c2828281013204e4034ffc799ff808099ffe48b8b8bffc799	6
synthwave-84	SynthWave '84	fbf8fff2ecfae4e1e92623356b648ac92a9ba37500c76b00d62839e7ddf5d6c8ebffffffeec2e5c92a9bd6283918855c7c759c0a8791	2623351f1c2e3e3b4bffffff989ec9ff7edbfede5dff8b39f97e7234294f493d681013205e3b60ff7edbfe445072f1b8848bbd36f9f6	8
flexoki	Flexoki	fffcf0f2f0e5e5e2d7100f0f6f6e69205ea666800b24837b5e409de6e4d9cecdc3ffffffc5d3dd205ea6af302966800b878580bc5215	100f0f1c1b1a252423cecdc38785804385be879a393aa99f8b7ec82827263433311013201d2e3d4385bed14d41879a39878580da702c	6
0x96f	0x96f		2624273b393c3e3c3efcfcfc8f8e9049cae4a093e2bcdf59fc9d6f3533364644471013202f4f5849cae4ff7272bcdf5967656749cae4	8
3024	3024		0903003832301a1412a5a2a2807d7c01a0e4a16a9401a252e8bbd0140e0b201b18101320072c3b01a0e4db2d2001a2525c585501a0e4	8
3024-day	3024 Day	f7f7f7d3d2d2dddcdc09030074716f01a0e4a16a9401a252fded02e6e6e6d3d2d2101320b7e0f201a0e4db2d2001a2526e6a6801a0e4		8
3024-night	3024 Night		090300090300181210928f8e807d7b01a0e4a16a9401a252fded02130d0a1e1815101320072c3b01a0e4db2d2001a2526e6a6801a0e4	8
abyssal	Abyssal		0000001b2b34191919e0e4e76b798301a0e4ab5ccb39aa62ff9f10101010222223101320002a3b01a0e4ff751839aa624f5b6601a0e4	8
adventure-time	Adventure Time		1e1c44050404312e52cdc3bfa3abbf0f49c666599249b117e6741d2a284d383556ffffff1a28660f49c6bc001349b1177893bf0f49c6	8
alien-blood	Alien Blood		0f160f1126151a2f1d73f9905b8f5a2f697f47577e2f7e25707f231626181e3822ffffff172c2c2f697f7f2b262f7e2546542a2f697f	8
alucard	Alucard	fffbebceccc0e6e3d51f1f1f4c4a3d644ac9a3144d14710aa34d14efecdddddaccffffffd7cde2644ac9cb3a2a14710a6c664b644ac9		8
apathy	Apathy		031a160b342d112b2781b5ac5f9c9296883e4c963e883e963e79960c252116312d10132029372096883e3e9688883e962b685e96883e	8
apprentice	Apprentice		262626303030373737bcbcbc8c8c8c5f87af5f5f875f875fff87003131313d3d3d101320353f4a5f87afaf5f5f5f875f4444445f87af	8
argonaut	Argonaut		0d0f1822222222242cd0d0d0a1a1a1008df86c43a58ce00affb9001b1d252a2c341013200a3052008df8ff000f8ce00a727272008df8	8
arroz-con-dulce	Arroz con Dulce	fff8e7f7ebd3ebe2d14a2c20765b455940a08c1f68a2380ca3470af2ead9e4d9c9ffffffd4c8d55940a0a11d48a2380cc8a77a5940a0	21140f2c1a13382a22f2dfc0c8a77ab99ac8d58ab4d47a50e68a4a30221b40322a10132049373fb99ac8e07a8ad47a50a98568b99ac8	8
arthur	Arthur		1c1c1c312c252b2927a190839180756495eddeb88786af80e8ae5b252423302d2b1013202f3b526495edcd5c5c86af806e5d596495ed	8
ascendancy	Ascendancy		282828212f3d3b3935d5c7a1bdae93458588fabd2fb8bb26fe801934333042403a101320304041458588d05000b8bb26928374458588	8
ashes	Ashes		1c2023393f452f3336c7ccd1adb3baae95c7c795ae95c7aec7c795282c2f363a3d101320423e4eae95c7c7ae9595c7ae747c84ae95c7	8
ataerm	Aftertaerm		26282a3032343c3e40f0f0f0a8a8a88bbce5ffb2feb4fb73ffb88a343638444648101320404e5b8bbce5ff8878b4fb736f6f6f8bbce5	8
atelier-cave	Atelier Cave	efecf4e2dfe7dedbe4585260655f6d576ddb955ae72a9292aa573ce4e1ead8d5deffffffc7cbee576ddbbe46782a92927e7887576ddb	19171c2421282623298b8792837e8b576ddb955ae72a9292aa573c211f242a282effffff292d4e576ddbbe46782a9292655f6d576ddb	8
atelier-dune	Atelier Dune	fefbecf0ecd9eeebdc6e6b5e7774646684e1b854d460ac39b65611f4f1e2e8e5d7101320d6dce96684e1d7373760ac399995806684e1	20201d2928242f2e29a6a28c9995806684e1b854d460ac39b6561129292534342e101320323a506684e1d7373760ac397d7a686684e1	8
atelier-estuary	Atelier Estuary	f4f3ece7e6dfe4e3db5f5e4e6c6b5a36a1665f91827d9726ae7313eae9e1deddd4101320c3dec936a166ba62367d972687857336a166	22221b2b2a232e2e269291818a897736a1665f91827d9726ae73132a2a2233332a10132027432f36a166ba62367d97266c6b5a36a166	8
atelier-forest	Atelier Forest	f1efeee6e2e0e2dfde68615e736b68407ee76666ea7b9726df5320e7e5e4dcdad8101320c3d2ec407ee7f22c407b97269c9491407ee7	1b19182c24212b2827a8a19f9c9491407ee76666ea7b9726df5320252321302d2c10132025334e407ee7f22c407b9726766e6b407ee7	8
atelier-heath	Atelier Heath	f7f3f7e3d8e3e7e3e7695d69776977516aec7b59c0918b3ba65926ede8ede2dce2ffffffcccff4516aecca402b918b3b9e8f9e516aec	1b181b2923292b262bab9bab9e8f9e516aec7b59c0918b3ba65926252125312c31ffffff292d51516aecca402b918b3b776977516aec	8
atelier-lakeside	Atelier Lakeside	ebf8ffd4edfadae9f0516d7b567585257fad6b6bb8568c3b935c25e0eef6d4e3ebffffffb8d9ea257fadd22d72568c3b7195a8257fad	161b1d1f292e212a2e7ea2b47195a8257fad6b6bb8568c3b935c251d2428262f34ffffff1a3542257fadd22d72568c3b5a7b8c257fad	8
atelier-plateau	Atelier Plateau	f4ecece7dfdfe3dbdb585050655d5d7272ca8464c44b8b8bb45a3ce9e1e1ddd5d5101320d2cce37272caca49494b8b8b7e77777272ca	1b1818221e1e2724248a85858680807272ca8464c44b8b8bb45a3c2320202c2828101320322f467272caca49494b8b8b655d5d7272ca	8
atelier-savanna	Atelier Savanna	ecf4eedfe7e2dbe4dd5260575f6d64478c9055859b4899639f713ce1eae3d5ded7101320c1d9d6478c90b1613948996378877d478c90	171c19232a2523292587928a78877d478c9055859b4899639f713c1f2421282e2a101320233938478c90b161394899635f6d64478c90	8
atelier-seaside	Atelier Seaside	f4fbf4dcefdce4ebe45e6e5e6578653d62f5ad2bee29a32987711deaf1eadee6deffffffc4d3f43d62f5e6193c29a3298099803d62f5	1315132429242025208ca68c8099803d62f5ad2bee29a32987711d1b1f1b252b25ffffff1e294e3d62f5e6193c29a329687d683d62f5	8
atelier-sulphurpool	Atelier Sulphurpool	f5f7ffe3e6f4e4e7f25e66876870913d8fd16679ccac9739c76b29eaedf7dee1ed101320c5dcf33d8fd1c94922ac9739898ea43d8fd1	2027462932562d3452979db48a8fa53d8fd16679ccac9739c76b29282f4e32395710132028426a3d8fd1c94922ac97396b73943d8fd1	8
atlas	Atlas		00263500384d123440a1a19a86969614747e9a70a47fc06ef08e480b2f3c183844ffffff053a4814747eff5a677fc06e6c8b9114747e	8
ayu-mirage	Ayu Mirage		1f2430242936323640cccac2878e9a73d0ffd4bfffd5ff80ffad662b303a393d4610132035516673d0fff28779d5ff804a505973d0ff	8
aztec	Aztec		1016001a1e012a2c09ffda51ffd1295b4a9f883e9f63d932ee880021240634330cffffff2424295b4a9fee2e0063d9322e2e055b4a9f	8
banana-blueberry	Banana Blueberry		19132216141e2c2735c6c9cd9ca1a922e8dfdc396900bc9be5c62f25202e332e3c1013201b4a5322e8dfff6a7e00bc9b72798522e8df	8
batman	Batman		1b1d1e1b1d1e2a2c2da7a8a38a8c89737074737271c8be46f3fd21252727303232ffffff323334737074e6db43c8be466d6f6e737074	8
berlin	Berlin		0000000e0e0e161616cccccc757575888888aaaaaabbbbbbbbbbbb0e0e0e1f1f1f101320232323888888999999bbbbbb333333888888	8
bespin	Bespin		28211c28211c332c288a89868a89865ea6ea9b859d54be0dcf7d342f282337312c1013203644525ea6eacf6a4c54be0d6666665ea6ea	8
birds-of-paradise	Birds Of Paradise		2a1e1d573d253c302bcdbe9bbca2805a86acab80a66ba08ae99c293529264236301013203639425a86acbe2d266ba08aab86645a86ac	8
black-metal	Black Metal		000000121212151515c1c1c1999999888888999999dd9999aaaaaa0e0e0e1d1d1d1013202323238888885f8787dd9999333333888888	8
black-metal-bathory	Black Metal (Bathory)		000000121212151515c1c1c1999999888888999999fbcb97aaaaaa0e0e0e1d1d1d1013202323238888885f8787fbcb97333333888888	8
black-metal-burzum	Black Metal (Burzum)		000000121212151515c1c1c1999999888888999999ddeeccaaaaaa0e0e0e1d1d1d1013202323238888885f8787ddeecc333333888888	8
black-metal-dark-funeral	Black Metal (Dark Funeral)		000000121212151515c1c1c1999999888888999999d0dfeeaaaaaa0e0e0e1d1d1d1013202323238888885f8787d0dfee333333888888	8
black-metal-gorgoroth	Black Metal (Gorgoroth)		000000121212151515c1c1c19999998888889999999b8d7faaaaaa0e0e0e1d1d1d1013202323238888885f87879b8d7f333333888888	8
black-metal-immortal	Black Metal (Immortal)		000000121212151515c1c1c19999998888889999997799bbaaaaaa0e0e0e1d1d1d1013202323238888885f87877799bb333333888888	8
black-metal-khold	Black Metal (Khold)		000000121212151515c1c1c1999999888888999999eceee3aaaaaa0e0e0e1d1d1d1013202323238888885f8787eceee3333333888888	8
black-metal-marduk	Black Metal (Marduk)		000000121212151515c1c1c1999999888888999999a5aaa7aaaaaa0e0e0e1d1d1d1013202323238888885f8787a5aaa7333333888888	8
black-metal-mayhem	Black Metal (Mayhem)		000000121212151515c1c1c1999999888888999999f3ecd4aaaaaa0e0e0e1d1d1d1013202323238888885f8787f3ecd4333333888888	8
black-metal-nile	Black Metal (Nile)		000000121212151515c1c1c1999999888888999999aa9988aaaaaa0e0e0e1d1d1d1013202323238888885f8787aa9988333333888888	8
black-metal-venom	Black Metal (Venom)		000000121212151515c1c1c1999999888888999999f8f7f2aaaaaa0e0e0e1d1d1d1013202323238888885f8787f8f7f2333333888888	8
blazer	Blazer		0d19260000001e2935acacac8181817a7ab8b87ab87ab87ab8b87a18232f252f3a10132029324c7a7ab8b87a7a7ab87a5252527a7ab8	8
blue-berry-pie	Blue Berry Pie		1c0b280f3b532d1d37bbb2ad877e8690a5bc9d53a75bb0b2e9b8a727173134243c1013203a334e90a5bc99236d5bb0b2534a5e90a5bc	8
blue-matrix	Blue Matrix		0f1115101116212226afafaf97979700b0fed47bfe00ff9bfefc571a1c2027292c1013200b3a5200b0feff567f00ff9b7f7f7f00b0fe	8
blueforest	Blue Forest		141f2e1a44242e322fffcc33838e27a2cff50099ff80ff80ff8080242b2e37392f101320394d62a2cff5fffab180ff80a0ffa0a2cff5	8
blueish	Blueish		182430243c542b3946c8e1f874afe782aaffff84ddc3e88df6a85c24313e32404e10132034476682aaff4ce587c3e88d616d7882aaff	8
bluloco	Bluloco	f7f7f7cbccd4e2e2e238383a6f6f741d44dd6d1bed208839d44d16eaeaeadadadbffffffbec8f01d44ddc80d41208839a6a7ae1d44dd	1e2027454a572e3139b1bac9969faf285afe8c62fd23974afc7e57282b3234373fffffff212f5f285afef7104123974a7b8494285afe	8
bogota	Bogota		200b0a2f1b1b382425f7f1ff968a9147e6ffff99997bd88ffea78b2f1b1b402e2f1013202a444a47e6fffc618d7bd88f52505347e6ff	8
boo-shnickle	Boo-Shnickle	ffffccdedeb2ededbe5b5b4975755ebfbfd9f2bfd9e7ff99ffdc99f4f4c3e6e6b8101320eeeecfbfbfd9ffbfa5e7ff999c9c7dbfbfd9	1919143a3a2e2b2b22bdbd979c9c7dbfbfd9f2bfd9e7ff99ffdc9924241d323228101320444447bfbfd9ffbfa5e7ff997c7c63bfbfd9	8
borland	Borland		0000a44e4e4e1717a9d1d1d1b5b5b596cafdff73fda7ff60ffffb60f0fa71f1fab1013202735bb96cafdff6b60a7ff6098989896cafd	8
bosque	Bosque		0e141016211a232b25cfe5d296aa986dae9eb894d06fc56e7dc97a1c231e2b332d101320273c356dae9ee2706a6fc56e5c6e5e6dae9e	8
brasa	Brasa		1a0f0a2b1c1432251ef0d8c0b59d889aa6e0e68aa2b8c24aff7a4d291d173a2d251013203b36429aa6e0f2685ab8c24a7a61509aa6e0	8
breeze	Breeze		31363b31363b43484cd3d7d8b7bebf1d99f39b59b611d116f674003c4146494e531013202c506b1d99f3ed151511d1169ba5a61d99f3	8
brewer	Brewer		0c0d0e2e2f301f2021b7b8b99596973182bd756bb131a354e6550d18191a262728101320162b3c3182bde31a1c31a3547374753182bd	8
bright	Bright		000000303030191919e0e0e0d0d0d06fb3d2d381c3a1c659fc6d241010102222221013201d2f376fb3d2fb0120a1c659b0b0b06fb3d2	8
broadcast	Broadcast		2b2b2b0000003d3d3dcbcbcb9898986d9cbed0d0ff519f50ffd24a3636364343431013203c48516d9cbeda4939519f506565656d9cbe	8
brogrammer	Brogrammer		1f1f1f76191c333435d6dbe53b8dd45350b90f7ddbf3bd09de352e2c2c2d3a3b3dffffff2d2c475350b9d6dbe5f3bd09ecba0f5350b9	8
brushtrees	Brush Trees	e3efefe2eeeed4e1e25a6d7a5a6d7a868cb3b386b287b386d8bba2d9e6e7cedcdd101320cbd5df868cb3b3868687b38698afb5868cb3	4858674f606f566674c9dbdcbdd0d2868cb3b386b287b386d8bba251616f5b6c7910132058667b868cb3b3868687b3868299a1868cb3	8
builtin	Builtin	ffffffd9d9d9e3e3e30000007474740000bbbb00bb00bb00bbbb00edededd9d9d9ffffffbdbded0000bbbb000000bb006e6e6e0000bb	000000000000121212a1a1a18888880000bbbb00bb00bb00bbbb000b0b0b181818ffffff0000310000bbbb000000bb006e6e6e0000bb	8
builtin-pastel-dark	Builtin Pastel Dark		0000004e4e4e171717d1d1d1b5b5b596cafdff73fda7ff60ffffb60f0f0f1f1f1f10132027354296cafdff6b60a7ff6098989896cafd	8
builtin-solarized	Builtin Solarized	fdf6e3ccd0c3e1e0d0002b36597271268bd2d33682859900b58900ebe8d7d7d8c9101320c5dadf268bd2dc322f8599003b5a5d268bd2	002b36073642143b43b2b8ad83928d268bd2d33682859900b589000c353e1b40481013200a445f268bd2dc322f8599003b5a5d268bd2	8
builtin-tango-dark	Builtin Tango Dark		000000000000141413b3b7b09397913464a474507a4e9a05c4a0000d0d0c1b1b1affffff0e1a2b3464a4cc00004e9a057377723464a4	8
cacao	Cacao		160f0c2419132d2520e8d6c4af9b8ba89ad0ce8ab09ac97ac77b4a251d19362d281013203c333fa89ad0e0705c9ac97a766052a89ad0	8
carbonfox	Carbonfox		1616162525252e2e2ff2f4f881828478a9ffbe95ff25be6a3ddbd92526263737381013202f3c5378a9ffee539625be6a48484878a9ff	8
caroline	Caroline		1c12132216172b1d1ca87569a57367684c59a63650806c61a63650261919312120ffffff302125684c59c24f57806c616d4745684c59	8
catppuccin-frappe	Catppuccin Frappe		303446292c3c414559c6d0f5949cbb8caaeeca9ee6a6d189ef9f763b3f52474b601013204853728caaeee78284a6d18951576d8caaee	8
catppuccin-latte	Catppuccin Latte	eff1f5e6e9efdddfe64c4f69696c831e66f58839ef40a02bfe640be4e6ebd7d9e0ffffffb9cdf51e66f5d20f3940a02bbcc0cc1e66f5		8
catppuccin-macchiato	Catppuccin Macchiato		24273a1e2030363a4fcad3f5878eaa8aadf4c6a0f6a6da95f5a97f3033473d41561013203f4a6a8aadf4ed8796a6da95494d648aadf4	8
catppuccin-mocha	Catppuccin Mocha		1e1e2e181825313244cdd6f481869e89b4facba6f7a6e3a1fab3872a2b3c383a4c1013203a456389b4faf38ba8a6e3a145475a89b4fa	8
cerulean-signal	Cerulean Signal	f7f9fceef4fbe0e2e6232b38566579006fa8a0007d17795e9a4f00e8ebeed7dadfffffffb7d5e6006fa8b4233d17795e637287006fa8	101722131c29262e39dce6f2aab8ca7dd3ffff74d470e1b0f5a35c1e25312f36411013202c485b7dd3ffff8a9a70e1b08fa0b57dd3ff	8
chalk	Chalk		1515152020202a2a2ad0d0d0b0b0b06fc2efe1a3eeacc267eda9872222223131311013202c424e6fc2effb9fb1acc2675050506fc2ef	8
chalkboard	Chalkboard		29262f00000038353dafafaf9090907372c3c372c272c373c2c3723230383d3b421013203c3a557372c3c3737272c3735b5b5b7372c3	8
challenger-deep	Challenger Deep		1e1c311411272b2a40929bb67f85a165b2ff906cff62d196ffb37826253a2f2f4510132030436765b2ffff545862d1966a6c8a65b2ff	8
charcoal	Charcoal	cabda0bcad8cbaad91382e1b110e06251e0f382e1b110e06110e06c0b397b4a88cffffff9f947a251e0f382e1b110e06645538251e0f	0f0b05231b0e231c13c3a983a88c62c3a983a88c62dec8a7dec8a71c160e2a23181013203e3426c3a983a88c62dec8a757462cc3a983	8
chicago-day	Chicago Day	e8f0ead1e0d7d4ded7364c404b5a51522398e27ea6009b3af9461cdce5decdd7d1ffffffc1bbd5522398c60c30009b3a8a9a91522398		8
chicago-night	Chicago Night		1e2a242a3b322d3a33a7b8af8a9a91522398e27ea6009b3af9461c28342e333f39ffffff2c2842522398c60c30009b3a5f7368522398	8
chinoiserie	Chinoiserie	ffffffe0e0e0ebeae94a4035837366815c94c08eaf428675fb8b05f2f2f1e4e2e1ffffffded5e3815c94c0485142867580766e815c94		8
chinoiserie-midnight	Chinoiserie Midnight		1d1d1d2828282f3031c4cbcfbdaead81a2a2cf8997aeb831fc8c2329292936373810132037404081a2a2ed5a56aeb83191807281a2a2	8
chinoiserie-morandi	Chinoiserie Morandi		1d1d1d2828282f3031c4cbcfbdaead839ec998a1d88ca07bff937f292929363738101320383f4a839ec9c060618ca07b918072839ec9	8
chinoiserie-night	Chinoiserie Night		1d1d1d2828282f3031c4cbcfbdaead8fb2c9be9db9b2cf87f4a83a2929293637381013203b444a8fb2c9f07c82b2cf879180728fb2c9	8
ciapre	Ciapre		181c2718181826292f978f738a846d566d8c724c7c48513bcc8a3e21242c2b2d32ffffff283141566d8c80000948513b6b685f566d8c	8
circus	Circus		191919202020292929a7a7a7848484639ee4b888e284b97c4bb1a72323232e2e2e1013202c3c4e639ee4dc657d84b97c5f5a60639ee4	8
classic	Classic	f5f5f5e0e0e0dfdfdf3030305050506a9fb5aa759f90a959d28445e7e7e7d7d7d7101320d1dfe46a9fb5ac414290a959b0b0b06a9fb5	1515152020202a2a2ad0d0d0b0b0b06a9fb5aa759f90a959d284452222223131311013202b393f6a9fb5ac414290a9595050506a9fb5	8
cobalt-neon	Cobalt Neon		142838142630283044cc72a6dd9e9c8ff586781aa03aa5ffe9e75c212d40303349101320345d4c8ff586ff23203aa5ffeeca928ff586	8
cobalt2	Cobalt2		122637000000223443a1a1a18b8b8b1460d2ff005d37dd21fee4091c2f3e273847ffffff13355f1460d2ff000037dd216e6e6e1460d2	8
codeschool	Codeschool		232c311c3657313a3e9ea7a68c9294484d79c5982023798643820d2c3539353e43ffffff2d3544484d792a54912379863f4944484d79	8
colors	Colors		111111333333242424bbbbbb9999990074d9b10dc92ecc40ff851b1d1d1d2b2b2bffffff0d2b450074d9ff41362ecc407777770074d9	8
corduroy	Corduroy		1d1920261e2a302c33cdc8d08b7f8fd27f91c285b24b8686e99d9029252c37333a1013204c343dd27f91e062784b86866f6373d27f91	8
crayon-pony-fish	Crayon Pony Fish		1406072a1a1c251618af949d8e767e8b87af682e50579523aa301b1f10122b1b1e1013203328338b87af90002a5795234734388b87af	8
cupcake	Cupcake	fbf1f2f2f1f4ece2e572677e756a807297b9bb99b4a3b367ebb790f1e7eae6dce1101320d7dae37297b9d57e85a3b367bfb9c67297b9		8
cupertino	Cupertino	ffffffd3d3d3eaeaea4040407676760000ffa90d91007400eb8500f2f2f2e2e2e2ffffffbdbdff0000ffc41a150074008080800000ff		8
cyberdyne	Cyberdyne		151144080808282452c0c0c08f8f8f0071cfff8ffd00c172d2a700211d4d2f2b57ffffff102a680071cfff827200c1725e5e5e0071cf	8
cyberpunk	Cyberpunk		0000002b2b2b181816dcdccc8b89894c83ffff149361ce3cffa5000f0f0e21211f1013201422424c83ffff000061ce3c4f4f4f4c83ff	8
da-one-black	Da One Black		0000002828281c1c1cffffffc8c8c86bb8ffe799ff98c379ffc3871212122626261013201c30426bb8fffa788398c3798888886bb8ff	8
da-one-gray	Da One Gray		181818282828313131ffffffc8c8c86bb8ffe799ff98c379ffc3872828283b3b3b1013202e42546bb8fffa788398c3798888886bb8ff	8
da-one-ocean	Da One Ocean		17172622273d31313effffffc8c8c86bb8ffe799ff98c379ffc3872727353a3a471013202d415e6bb8fffa788398c379878d966bb8ff	8
da-one-paper	Da One Paper	faf0dcc8c8c8e1d8c61818182828285890f8c173d176a85dff9470eae1ced8d0bf101320d0d7e35890f8de5d6e76a85d5858585890f8		8
da-one-sea	Da One Sea		22273d3740593a3f52ffffffc8c8c86bb8ffe799ff98c379ffc38731364b43475a101320354d6f6bb8fffa788398c379878d966bb8ff	8
da-one-white	Da One White	ffffffc8c8c8e6e6e61818182828285890f8c173d176a85dff9470efefefdcdcdc101320d4e2fd5890f8de5d6e76a85d5858585890f8		8
danqing	DanQing	fcfefdecf6f2eaedeb5a605d6e7672b0a4e3cca4e38ab361b38a61f1f3f2e4e6e5101320e8e7f6b0a4e3f9906f8ab361cad8d2b0a4e3	2d302f434846414544e0f0efcad8d2b0a4e3cca4e38ab361b38a613a3d3c484d4c1013204f4e5eb0a4e3f9906f8ab3619da8a3b0a4e3	8
darcula	Darcula		2b2b2b323232393a3ca9b7c6a4a3a39876aacc78326a87596897573435363e4042101320473f4c9876aa4eade56a87596063669876aa	8
dark-plus	Dark Plus		0e0e0e000000222222c5c5c5a5a5a52472c8bc3fbc0dbc79e5e5101b1b1b292929ffffff14283e2472c8cd31310dbc798585852472c8	8
darkmoss	Darkmoss		171e1f252c2d2a312ec7c7a5818f804980919bc0c8499180e6db74232a28313733ffffff24373d498091ff4658499180555e5f498091	8
darktooth	Darktooth		1d202132302f2c2d2ca899849384750d66788f467395c085fe8625272828323230ffffff1932380d6678fb543f95c085665c540d6678	8
darkviolet	Dark Violet		000000231a40130f19b08ae600ff004136d97e5ce64595e6bb66cc0c0a101a1523ffffff110e384136d9a82ee64595e65933804136d9	8
dawnfox	Dawnfox	faf4edebe0dfe8e2e05752796f6a8a286983907aa9618774d7827eefe9e5e2dcdcffffffc3d0d1286983b4637a6187745f5695286983		8
dayfox	Dayfox	f6f2eedbd1dde2dcde3d2b5a824d5b2848a96e33ce396847955f61e9e4e4dad4d8ffffffc0c6dc2848a9a5222f396847534c452848a9		8
decaf	Decaf		2d2d2d3939393e3e3eccccccb4b7b490bee1efb3f7beda78ffbf7038383845454510132047535c90bee1ff7f7bbeda7877777790bee1	8
deep	Deep		0808080000001c1c1cbcbcbc9999995665feaf51d91cd815d9bc25151515232323ffffff1c20485665fed600051cd8157676765665fe	8
deep-oceanic-next	Deep Oceanic Next		001c1f002931173235d4e1e80093a3568ccf8b66d663b784e375520f2a2d203a3d10132016394d568ccfd3464d63b784004852568ccf	8
default	Default	f8f8f8e8e8e8e3e3e33838385858587cafc2ba8bafa1b56cdc9656ebebebdbdbdb101320d8e5ea7cafc2ab4642a1b56cb8b8b87cafc2	1818182828282d2d2dd8d8d8b8b8b87cafc2ba8bafa1b56cdc9656252525353535101320323f447cafc2ab4642a1b56c5858587cafc2	8
desert	Desert		3333334c4c4c44423ecdbb9ba59984cd853fffdead98fb98f0e68c3e3d3a4a47431013205b4836cd853fff2b2b98fb987d776ccd853f	8
digital-rain	Digital Rain		0000002c4d41001c0000ff009198935482af9472b464c83cc8642800120000260010132016222e5482afc85a4664c83c7c8d7c5482af	8
dimmed-monokai	Dimmed Monokai		1e1e1e3a3c432e2e2eacafaca0a2a04e76a1855b8d869a3ac4a535282828333433ffffff2a35404e76a1be3e48869a3a9495934e76a1	8
dirtysea	Dirtysea	e0e0e0d0dad0c7c7c7000000202020007300000090730073006565d0d0d0bebebeffffffa6c4a6007300840000730073707070007300		8
duskfox	Duskfox		2321362d2a4538364be0def48b87a2569fbac4a7e7a3be8cea9a97302e433f3d53101320304258569fbaeb6f92a3be8c47407d569fba	8
earthsong	Earthsong		28242011141739332dc5ab93a5917e1397b9d0623c84c44bf4ae2e332d284038311013202342481397b9c8413484c44b8577691397b9	8
edge	Edge	fafafae3e5e8e6e6e84747525e646f6587bfb870ce7c9f4beba31aededeedfdfe1101320d3dceb6587bfdb70707c9f4b9197a16587bf	262729313235353638afb2b595989d73b3e7d390e7a1bf78eba31a3031333b3c3e1013203a4b5a73b3e7e77171a1bf784a4c4f73b3e7	8
eighties	Eighties		2d2d2d3939393f3f3ed3d0c8a09f936699cccc99cc99cc99f991573938384645441013203c49566699ccf2777a99cc997473696699cc	8
eldritch	Eldritch		212337323449373b4cebfafaa1abe039ddfda48cf237f499f7c67f2f32453f435410132027536a39ddfdf16c7537f4997081d039ddfd	8
elemental	Elemental		21211c3c3b30393832fff1e88f897f497f7d7e4e2e4799427f711031302a42403bffffff2b3935497f7d97280f4799425f5d50497f7d	8
elementary	Elementary		1818182424242b2b2bc5c5c59c9c9c053a8ce4003859a413fdb40b242424323232ffffff132136053a8cd61b1559a413737373053a8c	8
embarcadero	Embarcadero		252a2f43474c363a3fbcbdc09ea0a24080d0a070d020c290ffcb3d3034393c40451013202c40594080d0ed5d8620c2907f82854080d0	8
embers	Embers	dbd6d1beb6aecac5c0433b325a50476d578282576d57826d828257d0cbc6c4bfb9ffffffbeb5bc6d5782826d5757826d8a80756d5782	16130f2c262026221da39a908a80756d578282576d57826d828257201c182b2722ffffff2d252d6d5782826d5757826d5a50476d5782	8
emil	Emil	efefefbebed2dadadc3131455050634713976916b60073a8d22a8be2e2e3d3d3d6ffffffc3b6d8471397f439790073a87c7c98471397		8
encom	ENCOM		000000000000121212a1a1a18888880081ffbc00ca008b00ffcf000b0b0b1818181013200022420081ff9f0000008b006e6e6e0081ff	8
equilibrium	Equilibrium	f5f0e7e7e2d9e1ddd643474e5a5f660073b54e66b6637200bf3e05e9e4dcdad7d0ffffffb5d0da0073b5d0202363720073777f0073b5	0c1118181c221e2227afaba2949088008dd16a7fd27f8b00df5923171c2224282d101320093148008dd1f043397f8b007b776e008dd1	8
equilibrium-gray	Equilibrium Gray	f1f1f1e2e2e2dedede4747475e5e5e0073b54e66b6637200bf3e05e5e5e5d8d8d8ffffffb2d0e10073b5d020236372007777770073b5	1111111b1b1b222222ababab919191008dd16a7fd27f8b00df59231c1c1c2828281013200d3143008dd1f043397f8b00777777008dd1	8
eris	Eris		0a092013133a1617327986c56b76b6258fc4c368f7a2faa8f7896812122c1b1c39101320112c4b258fc4f768a3a2faa8333773258fc4	8
espresso	Espresso		2d2d2d3939393e3e3eccccccb4b7b46c99bbd197d9a5c261f9a9593838384545451013203d49526c99bbd25252a5c2617777776c99bb	8
espresso-libre	Espresso Libre		2a211c00000039322cb3b7b09397910066ffc5656b1a921cefe43a342c263f3832ffffff1f33570066ffcc00001a921c7377720066ff	8
eva	Eva		2a3b4d3d566f3d4c5cd6d7d998a5b315f4ee9c6cd366ff66ff9966364657445262101320256b7715f4eec4676c66ff6655799c15f4ee	8
eva-dim	Eva Dim		2a3b4d3d566f3d4c5cd6d7d998a5b31ae1dc9c6cd35de561ff99663646574452621013202666721ae1dcc4676c5de56155799c1ae1dc	8
evenok-dark	Evenok Dark		000000202020171717d0d0d0b0b0b000aff29095ff54bc5cee81220f0f0f1f1f1f101320002e3f00aff2f5708a54bc5c50505000aff2	8
everforest-hard	Everforest Hard	fffbeff8f5e4edebe15c6a726776773a94c5df69ba8da101f57d26f4f1e6e7e5dc101320cce0e43a94c5f855528da101939f913a94c5	272e332e383c3a3f40d3c6aa9da9a07fbbb3d699b6a7c080e6987533393b4145451013203e53547fbbb3e67e80a7c0808592897fbbb3	8
everforest-medium	Everforest Medium	fdf6e3f4f0d9ebe7d75c6a726674763a94c5df69ba8da101f57d26f2ecdbe5e1d2101320cadddb3a94c5f855528da101939f913a94c5	2d353b333e433942469da9a094a0967fbbb3d699b6a7c080e69875353d423e464a10132042585a7fbbb3e67e80a7c0804752587fbbb3	8
everforest-soft	Everforest Soft	f3ead3eee7cee2dcc85c6a725e6c733a94c5df69ba8da101f57d26e8e1ccdcd7c4101320c3d4cf3a94c5f855528da101939f913a94c5	333c433a464c454b4ed3c6aa9da9a07fbbb3d699b6a7c080e698753e464a4b5152101320475d607fbbb3e67e80a7c0808592897fbbb3	8
fideloper	Fideloper		282f32282f32373d3eb1b1a392978c2e78c1c0226eedb7abb7aa9a32383a3d4343ffffff2a42572e78c1ca1d2cedb7ab4150502e78c1	8
firefox-dev	Firefox Dev		0e10110027311f2122a5acae717f83359ddfd75cff5eb83ca57705191b1c252729101320183547359ddfe638535eb83c374d53359ddf	8
fish-tank	Fish Tank		22243603063c353646ccc9c9aca496525fb8976f81abf157fdcd5e2e30403c3d4cffffff2e3358525fb8c60049abf1578c7f63525fb8	8
flat	Flat		2c3e5034495e405060e0e0e0bdc3c73498db9b59b62ecc71e67e2239495a4756661013202e55743498dbe74c3c2ecc7195a5a63498db	8
flatland	Flatland		1c1e201c1d192f3032c5c6c48d8e8b4f96be695abb9ed264f3ef6d282a2b353739101320293d494f96bef182389ed2645455524f96be	8
floraverse	Floraverse		0e0c1508002e221e24c3af9d937f821d6da1b7077e5d731acd751c1b171f292429ffffff1225391d6da164002c5d731a634e671d6da1	8
forest-blue	Forest Blue		051519333333192629b8b1a98f8a858ed0ce5e468c92d3a21a8d63122023202c2f1013202946488ed0cef8818e92d3a26663618ed0ce	8
framer	Framer		1818181515152c2c2cd0d0d0b9b9b920bcfcba8cfc32ccdcfc47692525253434341013201a435320bcfcfd886b32ccdc74747420bcfc	8
front-end-delight	Front End Delight		1b1b1d242426292b2b98ac9c85ac8c2c70b7f02d4e565746f9761d2425262e3130ffffff1f31452c70b7f8501a56574671ac7c2c70b7	8
fruit-soda	Fruit Soda	f1ecf1e0dee0dfdbdf5151516a696a2931df611fce47f74cfe6d08e6e1e6d9d5d9ffffffbdbbec2931dffe3e3147f74cb5b4b62931df		8
fun-forrest	Fun Forrest		24120000000036230bc5ab60ad955c4698a28c4231909b00bd8a132f1d073c290e1013202d352a4698a2d5252b909b00957f584698a2	8
galaxy	Galaxy		1c28360000002b3542a1a1a18e8e8e589cf5934d9520af89fdba2925303d303a461013202c4668589cf5f9555f20af896e6e6e589cf5	8
gigavolt	Gigavolt		2021262d303d36373be9e7e1cad3ff40bfffae94f9f2e6a919f9882e2f333e3f42101320284a5e40bfffff661af2e6a9a1d2e640bfff	8
github-colorblind	Github Colorblind	fffffff6f8faebebec454c5459636e0969da8250df0550ae953800f2f2f3e3e4e5ffffffbfd8f50969dabc4c000550ae818b980969da	0d1117151b2323272dd1d7e09198a158a6ffbe8fff58a6ffffa6571b1f252a2f3510132021385358a6fff0883e58a6ff656c7658a6ff	8
github-dark-dimmed	Github Dark Dimmed		0d1117151b2323272dd1d7e09198a1539bf5b083f057ab5af69d501b1f252a2f351013201f3551539bf5f4706757ab5a656c76539bf5	8
github-high-contrast	Github High Contrast	fffffff6f8faebebec454c5459636e0349b4622cbc024c1a702c00f2f2f3e3e4e5ffffffbdd0ec0349b4a0111f024c1a818b980349b4	0d1117151b2323272dd1d7e09198a171b7ffcb9eff28d751ffb7571b1f252a2f35101320273c5371b7ffff949228d751656c7671b7ff	8
google	Google	ffffffe0e0e0e9e9ea373b417577783971eda36ac7198844f96a38f1f1f2e1e2e3ffffffccdafa3971edcc342b198844b4b7b43971ed	1d1f21282a2e2f3233c5c8c6b4b7b43971eda36ac7198844f96a38292b2d36383affffff2434563971edcc342b1988449698963971ed	8
gotham	Gotham		0c101411151c141f25599cab498695195466888ca633859ed26937111a1f18252bffffff0f2229195466c2312733859e0a3749195466	8
grape	Grape		16142326223623212f8c8a92817e8a487cf48c35c81fa91b8ddc1f1e1c2b282634101320232f59487cf4ec21601fa91b696377487cf4	8
grayscale	Grayscale	f7f7f7e3e3e3e4e4e44646465252526868687474748e8e8e999999ebebebdcdcdcffffffd2d2d26868687c7c7c8e8e8eababab686868	101010252525232323b9b9b9ababab6868687474748e8e8e9999991c1c1c292929ffffff2727276868687c7c7c8e8e8e525252686868	8
greenscreen	Green Screen		00110000330000240000bb0000990000990000bb0000bb00009900001d00002b0010132000340000990000770000bb00007700009900	8
gruber	Gruber		181818453d41303031f4f4ffe4e4ef96a6c89e95c773c936c73c3f27272839393b101320393d4696a6c8f4384173c93652494e96a6c8	8
gruvbox-dark-medium-forest	Gruvbox Dark Medium (Forest)		2828283c38363b3935d5c4a1bdae93b8bb2696bda2b8bb26fe8019343330423f3a1013204d4e27b8bb26fb4934b8bb26665c50b8bb26	8
gruvbox-dark-pale	Gruvbox dark, pale		2626263a3a3a3a3632dab99794949483adadd485adafaf00ff870033302e413c371013203e494983adadd75f5fafaf008a8a8a83adad	8
gruvbox-hard	Gruvbox, hard	f9f5d7ebdbb2e6e2c7504945665c540766788f3f7179740eaf3a03ede9cde0dbc1ffffffbad0be0766789d000679740ebdae93076678	1d20213c383631322fd5c4a1bdae9383a598d3869bb8bb26fe80192a2b2a39393410132038434083a598fb4934b8bb26665c5483a598	8
gruvbox-material-hard	Gruvbox Material, Hard	f9f5d7fbf1c7e9e2c565473583695345707a945e806c782ec35e0aefe9cce3dbbfffffffcad2bf45707ac14a4a6c782ea8998445707a	2020202a282735322eddc7a1bdae937daea3d3869ba9b665e78a4e2d2c293c39331013203845427daea3ea6962a9b6655a524c7daea3	8
gruvbox-material-medium	Gruvbox Material, Medium	fbf1c7f2e5bcebdeb7654735665c5445707a945e806c782ec35e0af0e5bde5d8b1ffffffcccfb345707ac14a4a6c782ebdae9345707a	29282832302f3d3935ddc7a1bdae937daea3d3869ba9b665e78a4e36333044403a1013203f4b487daea3ea6962a9b665665c547daea3	8
gruvbox-material-soft	Gruvbox Material, Soft	f2e5bcebdbb2e2d4ad654735665c5445707a945e806c782ec35e0ae8dab3ddcda8ffffffc5c7ab45707ac14a4a6c782ea8998445707a	32302f3c383645413cddc7a1bdae937daea3d3869ba9b665e78a4e3e3b374c474010132046514d7daea3ea6962a9b6657c6f647daea3	8
gruvbox-medium	Gruvbox, medium	fbf1c7ebdbb2e8dfb9504945665c540766788f3f7179740eaf3a03efe5bee1d8b4ffffffbccdb20766789d000679740ebdae93076678	2828283c38363b3935d5c4a1bdae9383a598d3869bb8bb26fe8019343330423f3a10132040494583a598fb4934b8bb26665c5483a598	8
gruvbox-soft	Gruvbox, soft	f2e5bcebdbb2e0d4af504945665c540766788f3f7179740eaf3a03e7dab4daceaaffffffb5c4aa0766789d000679740ebdae93076678	32302f3c383644403cd5c4a1bdae9383a598d3869bb8bb26fe80193d3a374a4640101320474e4a83a598fb4934b8bb26665c5483a598	8
hacktober	Hacktober		141414191918272726bfbdb78e8c88206ec5864651587744d0894920201f2e2d2cffffff172b42206ec5b345385877445d5b59206ec5	8
hardcore	Hardcore		212121303030343434cdcdcd8c8c8c66d9ef9e6ffea6e22efd971f2d2d2d3b3b3b10132033515766d9eff92672a6e22e4a4a4a66d9ef	8
hardhacker	Hardhacker		211e2a2c273736333fe4dee98f87a295a6f4ff79c6b1f2a7f4b8702f2b373e3b471013203f415f95a6f4e965a5b1f2a76e678095a6f4	8
harmonic16	Harmonic16	f7f9fbe5ebf1e3e8ed405c7958748f8b56bfbf568b56bf8bbfbf56eaeef2dce1e8ffffffdbcfeb8b56bfbf8b5656bf8baabcce8b56bf	0b1c2c223b54203040cbd6e2aabcce8b56bfbf568b56bf8bbfbf56182939283847ffffff2c2b528b56bfbf8b5656bf8b627e998b56bf	8
heetch	Heetch	feffffdedae2ecebef5a496e7b6d8b5ba2b68f6c975bb66abd0152f3f2f5e5e4e9101320d4e7ec5ba2b6f800595bb66a9c92a85ba2b6	1901343925512b1544bdb6c59c92a8bd015282034cc336785ba2b6240e3e321c4affffff44013cbd015227d9d5c336787b6d8bbd0152	8
helios	Helios		1d2021383c3e313435d5d5d5cdcdcd1e8bacbe426488b92deb84132a2d2e393b3c1013201d3c451e8bacd7263888b92d6f75791e8bac	8
helsinki	Helsinki	f8fafeedeef1e6e7e9544d40767268b55a0f3e9d21733d9a268da6edeef1dfe0e2ffffffe7d0c0b55a0f1faa9e733d9ab0a999b55a0f		8
highway	Highway		212224000000333436c8c5c4a49e9b006ab36a2674128033ffca3d2d2d2f3a3a3cffffff183549006ab3cf0d17128033807672006ab3	8
hipster-green	Hipster Green		0f0a05000000201b17a8a8a8929292246db2b200b200a600bebe001a151026221dffffff142432246db2b6204a00a6007c7c7c246db2	8
hivacruz	Hivacruz		1325372027462031448c92ac8289a53d8fd16679ccac9739c08b301b2d3f2535491013201e415f3d8fd1c94922ac9739767d9c3d8fd1	8
homebrew	Homebrew		000000000000121212a8a8a89292920000b2b200b200a6009999000c0c0c191919ffffff00002e0000b299000000a6007c7c7c0000b2	8
hopscotch	Hopscotch		322931433b42413840b9b5b89894981290bfc85e7c8fc13efd8b193b333a463e451013202a44561290bfdd464c8fc13e7973791290bf	8
horizon	Horizon	fdf0edfadad1e8dcda403c3d726c6bda103f1d899194e1b0f6661ef0e3e1e1d5d3fffffff4b6c0da103ff7939b94e1b0bdb3b1da103f	1c1e262325302f3139cbced09da0a2df5273b072d1efaf8ee58d7d282a323638401013204f2c3adf5273e93c58efaf8e6f6f70df5273	8
horizon-terminal	Horizon Terminal	fdf0edfadad1e8dcda403c3d726c6b26bbd9ee64ac29d398f9cec3f0e3e1e1d5d3101320c5e2e826bbd9e9567829d398bdb3b126bbd9	1c1e262325302f3139cbced09da0a226bbd9ee64ac29d398fab795282a323638401013201f475526bbd9e9567829d3986f6f7026bbd9	8
humanoid	Humanoid	f8f8f2efefe9e1e1dc23262960615d0082c9700f98388e3cff3d00e9e9e4d8d8d4101320b8d9e70082c9b0151a388e3cc0c0bd0082c9	232629333b3d3a3d3ff8f8f2c0c0bd00a6fbf15ee302d849ff95053235374346471013201a476000a6fbf1123502d84960615d00a6fb	8
hurtado	Hurtado		0000002c2c2c121212a1a1a1787878486387fc5ef0a5df55fbe74a0b0b0b181818ffffff131a23486387ff1b00a5df554e4e4e486387	8
hybrid	Hybrid		16171826292e2324258f91907e807f6d90b0a07eabb3be5ae3b55e1e202028292a1013202d36406d90b0b74d50b3be5a4344466d90b0	8
ia	iA	f6f6f6dededededede18181871717148bac2a9459838781cc43e18e6e6e6d5d5d5101320c9e6e848bac29c5a0238781c89898948bac2	1a1a1a2222222e2e2eccccccb8b8b88eccddb98eb283a471d8686826262635353510132038484d8eccddd8856883a4717676768eccdd	8
ic-green-ppl	IC-Green-PPL		2c2c2c0144013a3f3badd5b674ad7a2ec3b950a09641a63876a8303538363f45411013202d53512ec3b9fe263541a6383b843e2ec3b9	8
ic-orange-ppl	IC-Orange-PPL		2626260000003a342ed9a971b48b59bd6c00fb5d00a3a900caae00332f2b413a311013204d381cbd6c00c03900a3a9008f6c41bd6c00	8
icy	Icy Dark		021012031619041f23109cb00e8a9b00bcd400acc14dd0e1b3ebf2031a1d04252a101320013d4400bcd416c1d94dd0e1052e3400bcd4	8
idle-toes	Idle Toes		323232323232424242c7c7c5a0a09f4098fff57fff7fe173ffc66d3c3c3c484848101320364d674098ffd252527fe1737979794098ff	8
irblack	IR Black		000000242422141413b5b3aa918f8896cbfeff73fda8ff60e9c0620d0d0c1b1b1a10132027354296cbfeff6c60a8ff606c6c6696cbfe	8
isotope	Isotope		000000404040171717d0d0d0c0c0c00066ffcc00ff33ff00ff99000f0f0f1f1f1fffffff001b420066ffff000033ff008080800066ff	8
jabuti	Jabuti		292a373435453a3c4ac0cbe38e95ad3fc6debe95ff3fdaa4efb9933435434042511013202f53623fc6deec6a883fdaa445475d3fc6de	8
jackie-brown	Jackie Brown		2c1c152c1d163a2b25a8a8a8929292246db2cf5ec02baf2bbdbe0035261f3f312bffffff2a313e246db2ef57342baf2b7c7c7c246db2	8
japanesque	Japanesque		1d1d1d343835313130d0d2cea8aaa74c99d3a57fc47bb75be8b32a2a2a29383838101320293d4c4c99d3ce3e607bb75b80827f4c99d3	8
jellybeans	Jellybeans		121212585858272727d5d5d5cdcdcdb1d8f6fbdaffbddeabffba7b2020202f2f2f1013203b454db1d8f6ffa1a1bddeabc5c5c5b1d8f6	8
jet-brains-darcula	Jet Brains Darcula		2020200000002d2d2d9797978787874581ebfa54ff126e00c2c3002828283232321013202a39554581ebfa5355126e006b6b6b4581eb	8
kanagawa-dragon	Kanagawa Dragon		1816162827272b2a29c5c9c57b847b8ba4b0a292a38a9a7bb6927b242322323130101320363b3e8ba4b0c4746e8a9a7b625e5a8ba4b0	8
katy	Katy		292d3e34354e35394e959dcb8796b082aaffc792ea78c06ef78c6c313548393e53101320404e7082aaff6e98e178c06e676e9582aaff	8
kibble	Kibble		0e100a47474622221ec0b3c09e959e3449d18400ff29cf13d8e30e1a1b17292825ffffff181f3e3449d1c7003129cf137c777c3449d1	8
kimber	Kimber		222222313131373738dedee788888b537c9c86cacd99c899476c882f2f303e3e40ffffff2f3942537c9cc88c8c99c899644646537c9c	8
kissa-latte	Kissa Latte	f5f4f0e8e7e3dddcd81f1c16746c623468a86438a03870508f5d22e6e5e1d5d4cfffffffc3d0dd3468a89e3e3e38705091887d3468a8		8
kissa-macchiato	Kissa Macchiato		1f1c1635322d37332dfaf0e6d4c4a87fa8d4b094cc8cb870da90502e2b25403c351013203840477fa8d4e877778cb870b8a48c7fa8d4	8
lab-fox	Lab Fox		2e2e2e2e2e2e404040cfd0d0a1a2a2db3b21380d753eb383fca121393939464646ffffff5b312bdb3b21fc6d263eb383737373db3b21	8
lahabana	Lahabana		19191a29282a313133f7f1ff939098fd9353948ae37bd88ff0b09529282a3a393c101320543929fd9353fc618d7bd88f76747afd9353	8
laser	Laser		030d185c5d5d1a232dd8d8d8bfbfbffed300ff8ffdb4fa7209b4bd121b25232b35101320444012fed300ff8272b4fa72a6a6a6fed300	8
later-this-evening	Later This Evening		212121313131303030a6a6a68c8c8ca0b9d5bf92d5afba66e5af892a2a2a353535101320424950a0b9d5d35a5fafba666f6f6fa0b9d5	8
lavandula	Lavandula		05001423004514102d8c91fa7372b54f4a7f593f7e337e6f7f6f490e0a24191637ffffff1813304f4a7f7c1525337e6f463c534f4a7f	8
lavense	Lavense		4c143e5b1f4b58244bbca3b2ab879ea3b7f3d0a4f080d16ef3a286541e465d294f101320633e6da3b7f3f49ab680d16e773764a3b7f3	8
lichen-chartreuse	Lichen Chartreuse	f5f7f2ecefe7dfe1dc2d302b4e5149356e8a6e56892f74628b5d27e7e9e4d7d9d4ffffffc3d3d7356e8aa347402f7462687161356e8a	1516131c1e1a2b2d29e0e5daa0a59878adc4bfa6d483bda5d5ad732324213335311013202f3d4178adc4e28b8283bda589928278adc4	8
lime	Lime		1a1a2f202030333241fff2d18e89802b926f1b825f8cd97cff773a2a293a3c3a471013201e39402b926fff662a8cd97c3131402b926f	8
linux-vt	Linux VT		000000333333131313aaaaaa8888885555ffff55ff00aa00ff55550c0c0c1a1a1affffff1616425555ffaa000000aa005555555555ff	8
london	London	fffffff1f1f1e9e9e9333333767676666666777777444444444444f1f1f1e0e0e0ffffffd7d7d7666666333333444444333333666666		8
lovelace	Lovelace		1d1f28282a3630323bceced39fa0aa8897f4c574dd5adecdf2a272292b34383942101320393e5d8897f4f37f975adecd7072818897f4	8
lumina-aurora	Lumina Aurora	f2faf9e9f4f3dae4e4163236647373425b7a754fa5026d43985022e3ecebd1dcdcffffffc4d1d8425b7a942a28026d43cdd8d7425b7a	0412120617171b2929d6e3e26d7f7fc5d8edbf9ef16cd79dfcb07c13212124313110132036454bc5d8edd86f666cd79d182a2ac5d8ed	8
lumina-canopy	Lumina Canopy	f1f9efe9f3e6dae3d91e3323687467046aa765599e3375457b3c12e2ebe1d1dbd0ffffffb3d4dc046aa7860c2c337545cdd7cb046aa7	0c1b100f2014223126d8e3d67486779acaf1bfb8f399d0a4f6ae7c1a291e2b392e10132031494b9acaf1d5706899d0a42234279acaf1	8
lumina-cherenkov	Lumina Cherenkov	f5f8ffedf1fbdde2ec1f2e536970800a4fcc7849c1227a3eb54a04e6eaf3d5dae5ffffffb8ccf20a4fcca32224227a3ed1d5df0a4fcc	02112903153019293fd7e7f56d83a04ca1ffc7aefe9ad8a6fba26f1120372231481013201536614ca1ffdb6c649ad8a61429464ca1ff	8
lumina-dusk	Lumina Dusk	f6f3fef0ecfae0ddea2e2945716d7e3163ad7b46a43575458c491de8e5f1d8d5e2ffffffc3cee93163ad872423357545d4d0de3163ad	1a18251f1c2b302e3be0dcea8480939bbef2c1bbf0a0d1a9f5b2842826333835431013203c435a9bbef2d0746ca0d1a93230409bbef2	8
lumina-ember	Lumina Ember	f9f4eaf4eddfe4ded4372b1e776f62256b996559a1437329864315ebe6dcdcd6cbffffffc2d0d5256b99811d1d437329d8d1c4256b99	1715111c1a152e2b26e4ddd083807994bedcbbb5e3a9cc97e59b7c25231e36332e10132038414694bedccb7870a9cc972f2d2894bedc	8
lumina-espresso	Lumina Espresso	fcf0e3f5eadee7dacd39261b7767592868a37049a115744d89461aeee2d5dfd2c5ffffffc5cdd22868a384212015744dd9cec22868a3	1e150e231911342b24e5dfd68b7f7596bfe9c7ade795d3b1d9bfa62c231c3c332c1013203d414796bfe9cd766e95d3b1382d2496bfe9	8
lumina-harbor	Lumina Harbor	fbf5ecf6eee1e2dfdb1c2d4f716f6f0468a46758a819784d9f501debe7e1dad7d4ffffffbbd0d90468a48c1c1d19784ddad2c60468a4	0d111d111523242834dde1eb7b819191c5eac1bbef9bd8b4f4b2851c202b2c303c1013202f405291c5ead0756c9bd8b423283791c5ea	8
lumina-lagoon	Lumina Lagoon	e9fafae1f4f4d1e4e50b323b5b7577185ca97153b52e6147924918d9ecedc8dcddffffffb3d1e5185ca98f21212e6147c5d8d8185ca9	042930042e361b3e44d7e6e76e91998ec3f9c8baf69fd4a9f9b28313363d24454b1013202851648ec3f9d3726a9fd4a91c434b8ec3f9	8
lumina-nebula	Lumina Nebula	f8f4fff2edfbe2deeb2d2c46716d7e3f57775d40b1007650934916eae6f2dad6e3ffffffc8cbdc3f5777932222007650d6d1df3f5777	1618261a1c2c2c2e3cdde1ec7e8394c6d6e8b0a4f88fdcbafab17e242634343644101320444958c6d6e8d570688fdcba2d3041c6d6e8	8
lumina-olive	Lumina Olive	f7f6e5f0efe0e1e0ce302e1673715b3264a36355a030624ea24113e9e8d7d9d8c6ffffffc4d0d43264a38a1f1f30624ed4d3c53264a3	1a1b0c1f200f303121e1dfce828570a2c4f0c0baf2b5d5c6ffc39b28291a3838291013203d4747a2c4f0d3726ab5d5c6323422a2c4f0	8
lumina-oxblood	Lumina Oxblood	fef2f4fbeaede9dbde42222f7d6a6f3166a66556a32377429e511ff1e3e6e2d3d6ffffffc9cee03166a69b2827237742deced13166a6	200f1626131b36252ce8d6dc8f78819ac3f8bfb6f97dc797fbac742e1d243e2d34101320403e519ac3f8db6c637dc7973b262e9ac3f8	8
lumina-parchment	Lumina Parchment	f9efdaefe9dbe3d9c43525167567502e5fb062559d2d7341654935ebe1ccdcd1bdffffffc4cacf2e5fb09129182d7341d3cdbf2e5fb0	2a211630261940372aefe5d095887897bdf4bcb5ee92d3b9ffbd90382f23483e32101320464a5097bdf4d4716992d3b9443a2d97bdf4	8
lumina-polaire	Lumina Polaire	f0f9fae7f3f5d8e3e517323f6473773e53726754bb3276458d481ce1ebedcfdbdeffffffc2ced73e5372882322327645cbd7d93e5372	0f1a21121f27253037d7e1e876848eaeccf2bfbaf7a9d6b1f4c59d1d282f2d383f101320384857aeccf2cd776fa9d6b125323baeccf2	8
lumina-quartz	Lumina Quartz	f5f7faeef0f5dfe2e530353b6f72764468947653a5217550874c2ae7e9edd7daddffffffc7d2df4468947d2b28217550d2d4d9446894	1617191a1c1e2a2b2dccd0d3808487b6ceedcbb4ef9dd7b7f6be9a232426313335101320404750b6ceedc57c749dd7b72e2f31b6ceed	8
lumina-rayleigh	Lumina Rayleigh	edf8ffe3f2fbd6e2eb1d2f4764727f0160a77244a91e773ba14e14deeaf2cedae3ffffffb0d0e80160a794171b1e773bc8d6df0160a7	091d300b22371f3245d4dfeb6f869d6fc3ffbf9ef196d2a2faac77172b3d273a4c1013202448666fc3ffd96d6596d2a21f364d6fc3ff	8
lumina-vitrail	Lumina Vitrail	fcfaf4f6f3ebe2e1dc0f141d716f6b1729b249318e00490f4c1f00ebeae5d8d8d4ffffffc0c4e31729b275220000490fdad7cf1729b2	0709120a0d17212229f1eee6797c877299ffb8acff76d983ff9e561719212a2b32101320232e507299ffff763b76d9831c1f2b7299ff	8
macintosh	Macintosh		000000363636151515c0c0c08080800000d34700a51fb714ff64030d0d0d1d1d1dffffff0000370000d3dd09071fb7148080800000d3	8
madrid	Madrid	fafafaeaeaeae1e1e11a1a1a686868007a9e4d2699007a28923217eaeaead8d8d8ffffffb9d9e2007a9e990026007a284d4d4d007a9e		8
marrakesh	Marrakesh		2016022a26012d230a948e4888833d477ca18868b318974eb36144281e0731280cffffff2a312b477ca1c3535918974e6c6823477ca1	8
materia	Materia		2632382c393f38444acdd3dec9ccd389ddff82aaff8bd649ea9560323d443f4a51101320405e6c89ddffec5f678bd64970788089ddff	8
material	Material		2632382e3c433c494eeeffffb2ccd682aaffc792eac3e88df78c6c3440464451561013203e516c82aafff07178c3e88d546e7a82aaff	8
material-dark	Material Dark		222221212121343433c3c3c3989898134eb2550087457b23f5971d2d2d2c3a3a39ffffff1e2d47134eb2b7141e457b236d6d6d134eb2	8
material-darker	Material Darker		212121303030383939eeffffb2ccd682aaffc792eac3e88df78c6c2f31314042421013203a455b82aafff07178c3e88d4a4a4a82aaff	8
material-lighter	Material Lighter	fafafae7eaecdfdfdf0000006571846182b87c4dff91b859f76d47e8e8e8d5d5d5101320d2dbe96182b8ff537091b859ccd7da6182b8		8
material-palenight	Material Palenight		292d3e34354e35394e959dcb8796b082aaffc792eac3e88df78c6c313548393e53101320404e7082aafff07178c3e88d676e9582aaff	8
material-vivid	Material Vivid		20212427292c2e2f319e9e9e85888a2196f3673ab700e676ff9800292a2d333436101320203f5a2196f3f4433600e67644464d2196f3	8
mathias	Mathias		000000000000161616cacacaa3a3a3c48dfffa2573a6e32dfc951e0e0e0e1e1e1e101320332542c48dffe52222a6e32d7c7c7cc48dff	8
measured	Measured	fdf9f5f9f5f1e6e2df2929294040400158ad6645c20c680cad5601eeeae7dddad6ffffffbbcfe20158adac1f350c680c5a5a5a0158ad	00211f003a38183634dcdcdcc3c3c388b0dab39be056c16fdca37c0f2e2c213d3b10132023465088b0dace7e8e56c16fababab88b0da	8
medallion	Medallion		1d18080000002d2814aea578938958606baf8b59907c8a16d2bd25272210332d19ffffff2e2e33606bafb54c007c8a16786d38606baf	8
mellow-purple	Mellow Purple		1e05281a092d371f40ffeeffab6ca85500688991bb05cb0daa00a32e1537402848ffffff2c043955006800d9e905cb0d320f55550068	8
mexico-light	Mexico Light	f8f8f8e8e8e8e3e3e33838385858587cafc296609e538947dc9656ebebebdbdbdb101320d8e5ea7cafc2ab4642538947b8b8b87cafc2		8
mezcal	Mezcal		13110e221f142a2722e0d8c8a79e8c8aa6c0c28aa8a8b84ad9a441211f1b322f2a10132032383c8aa6c0da6e54a8b84a6e64508aa6c0	8
miami	Miami		0000001111121b1b1cf7f1ff88858c00ffa8d36cff7fffd4ff926c11111225242610132000422c00ffa8ff4c8b7fffd469676c00ffa8	8
mission-brogue	Mission Brogue		283139303b44343e4793a5b4869aaba2c5fdccb7db8cd4b0f2db782f394238424b10132048576ca2c5fdefa9a98cd4b060778aa2c5fd	8
misterioso	Misterioso		2d37430000003d4650bebebd9f9f9e338f869413e574af68ffad2937404c434b551013202f4e54338f86ff424274af68787877338f86	8
mocha	Mocha		3b32285346364b4339d0c8c6b8afad8ab3b5a89bb9beb55bd28b71453d3351494010132050544d8ab3b5cb6077beb55b7e705a8ab3b5	8
molokai	Molokai		121212121212222222a1a1a18888880f7fcf8700ff97e123dfd4601c1c1c272727101320112e430f7fcffa257397e1236e6e6e0f7fcf	8
mona-lisa	Mona Lisa		110b0d341a0d271d14dab14ebe8c41515b5c9b1d29626132c26e271f17122f2417ffffff222022515b5c9b281b626132a26734515b5c	8
monokai-vivid	Monokai Vivid		121212323232292929dfdfdfc0c0c00442fef800f897e123fec50a202020313131ffffff0e1e4f0442fefa283497e1235252520442fe	8
moonlight	Moonlight		212337403c642f324aa3ace1a1abe040ffffb994f12df4c0f67f812a2d43353851101320295c6b40ffffff53702df4c0748cd640ffff	8
mountain	Mountain		0f0f0f191919242424cacaca7e7e7e8f8aacac8aac8aac8bceb1881c1c1c2b2b2b101320302f388f8aacac8a8c8aac8b3939398f8aac	8
nebula	Nebula		22273b323b4e303547a4a6a98d8e914d6bb6716cae6562a894929e2b3043363a4cffffff2d395b4d6bb6777abc6562a86e6f724d6bb6	8
neovim	Neovim	e0e2eaeef1f8caccd314161b2c2e33004c734700450055238b4513d2d4dcc1c3cbffffffa6bbcb004c735900080055234f5258004c73	14161b07080d2a2c32e0e2eac4c6cda6dbffffcaffb3f6c0ffa50022242933353a1013203a4956a6dbffffc0b9b3f6c09b9ea4a6dbff	8
night-lion-v1	Night Lion V1		000000353535121212a1a1a1888888266ad7bb00bb5ede8ff2f0670b0b0b181818ffffff0a1c38266ad7bb00005ede8f6e6e6e266ad7	8
night-lion-v2	Night Lion V2		171717373737262626a1a1a188888863d0f0ce6fda03f622f2f0672121212c2c2c1013202b474f63d0f0bb000003f6226e6e6e63d0f0	8
night-owlish-light	Night Owlish Light	ffffffe5e6e6ededed585b5b7175754876d6403f532aa298daaa01f3f4f4e6e6e6ffffffcfdbf44876d6d3423e2aa298b1b4b44876d6		8
nightfox	Nightfox		192330212e3f2d3641cdcecf7a8ba0719cd69d79d681b29af4a261262f3b343d4810132030425b719cd6c94f6d81b29a575860719cd6	8
noche	Noche		0c0e16181c2c21242ecbd4ec939bb27aa0e8b79ae07cc59682a6e0191c25292c3610132029344d7aa0e8e2727e7cc5965a61787aa0e8	8
nocturnal-winter	Nocturnal Winter		0d0d174c4c4c24242ddcdcdcbdbdbd3081dffe2a6c08cd7df5f0791b1b252c2c35101320162b4b3081dff12d5208cd7d9e9e9e3081df	8
nordfox	Nordfox		2e344039404f3f4550cdcecf9a9ca181a1c1b48eada3be8cc9826b393f4a464b5510132044506281a1c1bf616aa3be8c46578081a1c1	8
nova	Nova		3c4c554b5d674b5b64c5d4ddadbdc783afe59a93e17fc1ca7fc1ca46565f5160691013204e667a83afe583afe57fc1ca899ba683afe5	8
obsidian	Obsidian		273032000000343c3ea1a1a1959595399bdabb00bb00bb00fecc2230383a3941431013202c4c5e399bdaa5000100bb006e6e6e399bda	8
ocean	Ocean		2b303b343d463b404bc0c5cea7adba8fa1b3b48eada3be8cd08770353a45414651101320454d5a8fa1b3bf616aa3be8c65737e8fa1b3	8
oceanic-material	Oceanic Material		1c262b0000002a33379898988d8d8d1d80ef8800a03fa33ffee92e252e332f373b1013201c3d5e1d80efee2a293fa33f8181811d80ef	8
oceanicnext	OceanicNext		1b2b34343d462d3c45c0c5cea7adba6699ccc594c599c794f9915727363f34424b1013202f485c6699ccec5f6799c79465737e6699cc	8
ocote	Ocote		14100c211b132b2620e7dcc6a99f8d82a6e0c58ae07dc97ae8843a231e19342f2810132031374382a6e0e8635a7dc97a6b625382a6e0	8
ollie	Ollie		2120240000002d2c338a8dab8686a12c56abaf842731ab60ab420028282d313038ffffff242e472c56abab2e3031ab60664b462c56ab	8
one-black	One Black		000000000000131415abb2bf9196a14aa5f0c162de8cc265d18f520c0c0d1a1b1d101320132b3e4aa5f0e055618cc2655458624aa5f0	8
one-half-light	One Half Light		2a2b323739423c3d44cfd0d2a4a6ab0084bca625a44fa14fc0840036373d43444a1013201f42560084bce456494fa14f797c840084bc	8
onedark	OneDark		282c34353b45363b43abb2bf8d949f61afefc678dd98c379d19a6631353e3c4049101320374e6561afefe06c7598c37954586261afef	8
operator-mono-dark	Operator Mono Dark		1919195050502b2c2bc0c4c0b3b6b34387cfb86cb44d7b3ad4d6972525253233321013202436484387cfca372d4d7b3aa6a8a64387cf	8
oslo	Oslo		3f44513f44514b505dabb2bfabb2bf4aa5f0c162de8cc265d8725a474c594f5562101320425d7a4aa5f0e055618cc2656c727f4aa5f0	8
outrun-dark	Outrun Dark		00002a20204a171741d0d0fab0b0da66b0fff1059659f176fc8d280f0f391f1f491013201b2e6166b0ffff424259f17650507a66b0ff	8
oxocarbon	Oxocarbon	f2f4f8dde1e6e0e4e9525f706171840f62febe95ff42be65ee5396e7eaeedadee4ffffffb7cefa0f62feff7eb642be65a1acba0f62fe	1616162626262e2e2ff2f4f8dde1e633b1ffbe95ff42be65ff7eb62526263737381013201e3e5333b1ffee539642be6552525233b1ff	8
pandora	Pandora		1312132f18232b1a22f15c99d34b7c008080a240309ddf69ff915323171c341d27ffffff0e2f2f008080b00b699ddf69ffbee3008080	8
papel	Papel	f5efe2bcb5a7e0dacd3a2e206a5d4b2c6ca09b4d8e5e7a28c25c1fe8e1d4d9d2c5ffffffc1cdd12c6ca0c0392b5e7a289a8c762c6ca0		8
papercolor	PaperColor	eeeeeed7d7d7dedede5e5e5e6b6b6b005f878700af008700d75f00e4e4e4d8d8d8ffffffb0c9d3005f87d70000008700858585005f87	1c1c1c3636362a2a2a9e9e9e8585855fafd7af87d75faf5fd7af5f2525253030301013202d424d5fafd7ff5faf5faf5f5858585fafd7	8
paraiso	Paraiso		2f1e2e41323f3c2c3aa39e9b908a8a06b6ef815ba448b685f99b1537273640313e10132024466006b6efef615548b685776e7106b6ef	8
paris	Paris		1a0a30291a3e322347f7f1ff9489a2a3f3ffc4bdff7bd88ffca37a291a3e3b2d4f1013203e4766a3f3fffc618d7bd88fc4bdffa3f3ff	8
pasque	Pasque		271c3a1003233b314cdedcdfbebcbf8e7dc6953b9dc6914b91888934294642395310132042355e8e7dc6a92258c6914b5d57668e7dc6	8
pastelon-de-amarillos	Pastelón de Amarillos	fff4d6f2d083eadec5432c3b6846531e5da88d3f89167451ad570ff2e6cbe3d6bfffffffc5cdca1e5da8bd354816745180616b1e5da8	180d182a1424312427ffe0a3c39a895a9fe6d978cf3ccb83f99a32281c223b2d2d10132029334e5a9fe6ff646a3ccb83a0747c5a9fe6	8
paul-millr	Paul Millr		0000002a2a2a121212a5a5a5909090386bd7b349be79ff0fe7bf000c0c0c191919ffffff0f1c38386bd7ff000079ff0f7b7b7b386bd7	8
pencil	Pencil	f1f1f1c7c7c7dadada2121216d6d6d008ec4523c7910a778a89c14e2e2e2d2d2d2101320b2d7e5008ec4c3077110a778676767008ec4	212121212121313131b3b3b38d8d8d008ec4523c7910a778a89c142b2b2b373737101320183d4b008ec4c3077110a778676767008ec4	8
penumbra	Penumbra	efe8dde0dad1dfd9d05e606368696c0082b57177b0509259b4763ee5ded4d9d4cbffffffb1cdd30082b5bb626b509259b4b1ad0082b5	2c2e31383a3d3b3c3fb4b1ad9695930081b47176ae4f9158b3763e36373a404244ffffff2144530081b4ba616a4f91585e60630081b4	8
penumbra-dark-contrast-plus	Penumbra Dark Contrast Plus		1d2024292b302b2d31999999878788008fc67d82c058a061c5814526282c303236101320153d4e008fc6cd6b7658a0615b5d62008fc6	8
penumbra-dark-contrast-plus-plus	Penumbra Dark Contrast Plus Plus		1013171b1e23212427a9a9a988898b009edb8a90d462b06cd88f4c1b1e21272a2d1013200c374a009edbe1778262b06c575b62009edb	8
phd	PhD		0612292a34481a253ab8bbc29a99a35299bf9989cc99bf52f0a000121e34212b401013201a35505299bfd0734699bf527178855299bf	8
piatto-light	Piatto Light	fffffff1f1f1ececec5151517171713c5ea8a454b266781ecd6f34f3f3f3e5e5e5ffffffccd5e83c5ea8b2377166781ec1c1c13c5ea8		8
pico	Pico		0000001d2b53151516c2c3c7ae634c83769cff77a800e756ffa3000e0e0e1d1d1e101320221f2983769cff004d00e75600875183769c	8
pinky	Pinky		1715171b181b2f2e2ff5f5f5e7dbdb00ffff007fffff006600ff6627252738373810132011525300ffffffa600ff006638333800ffff	8
pnevma	Pnevma		1c1c1c2f2e2d2c2c2caeaead8d8c8a7fa5bdc79ec490a57dd7af872626263232321013203640467fa5bda3666690a57d6b6a677fa5bd	8
pop	Pop		000000202020171717d0d0d0b0b0b00e5a94b31e8d37b349f293330f0f0f1f1f1fffffff0417260e5a94eb008a37b3495050500e5a94	8
porple	Porple		292c363333443c3f48d8d8d8b8b8b88485ceb7498995c76fd28e5d35384143464e10132041435e8485cef8454795c76f65568a8485ce	8
praha	Praha		1a1a1a2a2a2a333333ffffff989898bd93f9ff9aa2b8e6a0ff9c7c2a2a2a3c3c3c101320443954bd93f9ff5555b8e6a06272a4bd93f9	8
precious-dark-eleven	Precious Dark Eleven		1c1e20292b2d2d2f31b8b7b6a8a8a768b0eeb799fe95b658ea975527292b33353710132030445668b0eeff878295b65885858568b0ee	8
precious-dark-fifteen	Precious Dark Fifteen		23262b30333734363abab9b6abaaa866b0efb799ff95b659e998572e30353a3c40101320344a5e66b0efff878295b65989898966b0ef	8
precious-light-warm	Precious Light Warm	fff5e5ece4d6ece3d64e53595d6065246da57a50c6557300a25600f3eadbe4ddd0ffffffc6d2d4246da5b147455573007f8080246da5		8
precious-light-white	Precious Light White	ffffffedededececec555555636363186daa7b4ecb557301a0570df3f3f3e6e6e6ffffffc3d9e9186daaaf4947557301848484186daa		8
primer	Primer	fafbfce1e4e8e4e5e72f363d444d560366d6ea4aaa28a745f66a0aecedefdcdddfffffffbad4f20366d6d73a4928a745959da50366d6	01040921262d14181eb1bac48b949e58a6fff778ba3fb950f0883e0d11161b1f25101320182e4958a6ffff7b723fb950484f5858a6ff	8
primer-dark-dimmed	Primer Dark Dimmed		1c21282e343c292f36909dab7d8a97539bf5e275ad57ab5ae0823d242a312d343c1013202a415d539bf5f4706757ab5a545d68539bf5	8
pro	Pro	fefffff1f1f1ebecec4f4f4f7575753a75ffec65e750d048c58e40f2f3f3e4e5e5101320cbdbff3a75ffe4492b50d048cccccc3a75ff	000000000000121212a8a8a89292921f08dbb200b200a6009999000c0c0c191919ffffff0802391f08db99000000a6007c7c7c1f08db	8
purple-rain	Purple Rain		20084a000000341e59d3d4d4a9aaaa00a1f9805bb59ae204ffc4002d16543b275f10132018307800a1f9ff260d9ae2047f7f7f00a1f9	8
purpledream	Purpledream		100510302030271b27ddd0ddbbb0bb00a0f0b000d014cc64ccae141e131e2f232f1013200c2d4a00a0f0ff1d0d14cc6460506000a0f0	8
purplepeter	Purplepeter		2a1a4a0a041f3b274dc38e69b1816266d9efe68ecd98b481efdeab35224c412b4f1013203a4c7566d9efff786c98b4814b363966d9ef	8
qualia	Qualia		101010353535232323c0c0c080808050cacde0af8580c990a3b8ef1c1c1c2a2a2a10132021404150cacdefa6a280c99045454550cacd	8
railscasts	Railscasts		2b2b2b272935403f3ee6e1dcd4cfc96d9cbeb6b3eba5c261cc78333838374746461013203c48516d9cbeda4939a5c2615a647e6d9cbe	8
rebecca	Rebecca		292a446633993f4058f1eff8a0a0c52de0a77aa5ff6dfedfefe4a137385147485f1013202a595e2de0a7a0a0c56dfedf6666992de0a7	8
red-alert	Red Alert		762423000000813837d6d6d6aeaeae479bede878d671be6bbeb86b7d3030843f3e1013206a4358479bedd52e4d71be6b525252479bed	8
red-planet	Red Planet		222222201f1f302f2ea4998c90888069809e896492728271e8bf6a2b2a29363432101320343a4269809e8c34327282717b777369809e	8
red-sands	Red Sands		79241e00000080352fbbbbbbaeaeae0071ffbb00bb00bb00e7b0007e2f29833b36ffffff5a38590071ffff3f0000bb006e6e6e0071ff	8
rippedcasts	Rippedcasts		2b2b2b000000393939a8a8a892929275a5b0ff73fda7ff60bfbb1f3434343e3e3e1013203e4b4e75a5b0cdaf95a7ff607c7c7c75a5b0	8
rose-pine-dawn	Rosé Pine Dawn	faf4edfffaf3e8e2e0575279716c8d907aa9ea9d34286983ea9d34efe9e5e2dcdc101320ded4db907aa9b4637a2869839893a5907aa9		8
rose-pine-moon	Rosé Pine Moon		2321362a273f38364be0def4908caac4a7e7f6c1773e8fb0f6c177302e433f3d531013204d4464c4a7e7eb6f923e8fb06e6a86c4a7e7	8
royal	Royal		100814241f2a2016279d8bbd81739c6480af664d9623801cb49d271a1120251c2d10132026273c6480af90274b23801c3934466480af	8
saga	SAGA		05080a0a10141d2024dce2f7717b8ac9fff7dcc3f9f7ddfffbcbae14171b25292e101320384848c9fff7ffd4e9f7ddff141f27c9fff7	8
sagelight	Sagelight	f8f8f8e8e8e8e3e3e3383838585858a0a7d2c8a0d2a0d2c8ffaa61ebebebdbdbdb101320e1e3eea0a7d2fa8480a0d2c8b8b8b8a0a7d2		8
sakura	Sakura	feedf3f8e2e7ecdae0564448665055006e935e21802e916df6661ef2e1e7e5d4d9ffffffbcccda006e93df2d522e916d755f64006e93		8
sandcastle	Sandcastle		282c342c323b36383da899849f907e83a598d75f5f528b8ba07e3b31343a3b3c40101320404b4e83a59883a598528b8b665c5483a598	8
scarlet-protocol	Scarlet Protocol		1b153c1011162b2649afafaf9797970271b6c930c700dc84faf945252044312c4dffffff152d5c0271b6ff005100dc847f7f7f0271b6	8
sea-shells	Sea Shells		08131a17384c1b2225b79c7e90816f1e495068d3f1027c9bfca02f141d21222829ffffff0e21281e4950d15023027c9b6966601e4950	8
seafoam-pastel	Seafoam Pastel		2434344d5555364545cacacab5b5b54d7b828a7167718c61ada16d303f3f3d4b4bffffff2f46484d7b82825d4d718c619f9f9f4d7b82	8
selenized	Selenized	fbf3dbece3cce9e4cf53676d5f7175006dce825dc0428b00bc5819efe9d3e2decbffffffbad0d8006dcecc1729428b00909995006dce	103c48184956214a55adbcbc90a3a64695f7af88eb75b938ed86491b4550284f591013201e53764695f7fa575075b93872898f4695f7	8
selenized-black	Selenized-Black		1818182525252a2a2ab9b9b9818181368aeba580e270b433e67f4323232330303010132020364f368aebed4a4670b433777777368aeb	8
selenized-white	Selenized-White	ffffffebebebebebeb4747477474740054cf6b40c3008400ba3700f2f2f2e3e3e3ffffffbdd3f30054cfbf00000084008787870054cf		8
sequoia-monochrome	Sequoia Monochrome	edeef2e2e3e8d7d8dd28293042434e5f637050535e2e3038525666dfe0e4cfd0d5ffffffc8cad05f63705256662e30389da2ad5f6370	0f10141112161c1d228686907a7b847c829dd3d5de626983999eb217181d2122271013202b2e387c829d999eb262698343444d7c829d	8
sequoia-moonlight	Sequoia Moonlight	edeef2e2e3e8d7d8dd28293042434e9a5fd96a6a784a85d4c94da8dfe0e4cfd0d5101320d7c9ec9a5fd9c94da84a85d45657609a5fd9	0f10141112161c1d228686907a7b84c58fff9898a68eb6f5f58ee017181d2122271013203e3151c58ffff58ee08eb6f543444dc58fff	8
sequoia-retro	Sequoia Retro	edeef2e2e3e8d7d8dd28293042434e456a82bf52384a704e5f7982dfe0e4cfd0d5ffffffc1ccd5456a825f79824a704e565760456a82	0f10141112161c1d228686907a7b845c87a4da674b648f68829fa717181d212227101320232f395c87a4829fa7648f6843444d5c87a4	8
serendipity-midnight	Serendipity Midnight		1517261c1e2d2b2d3cdee0ef8d8f9e94b8ffa78bfa5ba2d0ee867923253433354410132036415e94b8ffee86795ba2d06b6d7c94b8ff	8
serendipity-morning	Serendipity Morning	f6f7fbeaebeee2e3ea3f43635055756288d8785fd02f7aabc25a4de9eaf0dbdce4101320d0daf26288d8c25a4d2f7aab6d72966288d8		8
serendipity-sunset	Serendipity Sunset		202231272938353746dee0ef888a99a0b6e8a392dc709bbdd1918f2d2f3e3d3f4e101320414861a0b6e8d1918f709bbd8d8f9ea0b6e8	8
seti	Seti UI		151718282a2b2a2c2dd6d6d643a5d555b5dba074c49fca56db7b5523242532343510132026404b55b5dbcd3f459fca5641535b55b5db	8
shades-of-purple	Shades of Purple		1e1e3f25423a31314ec7c7c7767ef76943ffff2c703ad900f92a1c2a2a49373753ffffff3228716943ffd904293ad9008080806943ff	8
shadesmear	ShadeSmear	dbdbdbe4e4e4c7c7c72323231c1c1c376388d7ab5471983ba64270cececebfbfbfffffffb0bcc5376388cc545071983b4e4e4e376388	2323231c1c1c373737dbdbdbe4e4e4376388d7ab5471983ba642703030303f3f3fffffff28343d376388cc545071983bc0c0c0376388	8
shaman	Shaman		0010140120260a2a2958fad645898044998500599c00a9405d8aa90620220d3331101320123431449985b12f2c00a940394751449985	8
shapeshifter	Shapeshifter	f9f9f9e0e0e0dfe1e01020153434343b48e3f996e20ed839e09448e9eae9d6d8d7ffffffc8cbf33b48e3e92f2f0ed8395555553b48e3		8
silk	Silk	e9f1efccd4d3d6dfde3851564b5b5f39aac96e65826ca38cd27f46dde6e4ced9d8101320bbdfe539aac9cf432e6ca38c5c787b39aac9	0e3c461d494e224d57c7dbdd9dc8cd46bddd756b8a73d8adfcab741b47512a545d1013201d5e6d46bdddfb695373d8ad58707346bddd	8
slate	Slate		21212121212125353742d3e881e2f0254a49a380d380d778c4c9bf232d2f263c3fffffff222c2b254a49e1a7bf80d778c0f1f8254a49	8
sleepy-hollow	Sleepy Hollow		1212133b1a08211f1f968684887a7d5e62b4a07c7b90773eb456001b1a1b262324ffffff26273d5e62b4b9393490773e665e6c5e62b4	8
smyck	Smyck		1b1b1b0000002929299696968d8d8d62a3c4b98acc7da900c4a4002424242d2d2d1013202d3e4762a3c4b741317da90083838362a3c4	8
snazzy	Snazzy		282a3634353e3c3e49e2e4e5a5a5a957c7ffff6ac15af78eff9f4335374244465010132034536a57c7ffff5c575af78e78787e57c7ff	8
soft-server	Soft Server		211e2a2c273736333fe4dee98f87a295a6f4ff79c6b1f2a7f4b8702f2b373e3b471013203f415f95a6f4e965a5b1f2a76e678095a6f4	8
solarflare	Solar Flare	f5f7fae8e9ede4e7eb58687564737f33b5e1a363d57cc844e66b2beaedf1dde2e6101320c3e6f433b5e1ef52537cc84485939e33b5e1	18262f222e3828353ea6afb885939e33b5e1a363d57cc844e66b2b2230392d3b441013201f4b5d33b5e1ef52537cc84466758133b5e1	8
solarized-dark-higher-contrast	Solarized Dark Higher Contrast		001e26002731133036aec2ba74a2a92075c7c61b6e6bbe6ca577050c29301a373cffffff0835502075c7d01b246bbe6c3a82982075c7	8
solarized-dark-patched	Solarized Dark Patched		001e26002731153035c0c0b0979e962075c7c61b6e728905a577050d29301d363bffffff0835502075c7d01b247289056e7c7b2075c7	8
space-gray-eighties	Space Gray Eighties		21212115171c333333c7c6c2a1a09e5485c0bf83c080a763fdc2532d2d2c3a3a391013202e3b4a5485c0ec5f6780a7637b7a795485c0	8
space-gray-eighties-dull	Space Gray Eighties Dull		21212115171c2e2f309a9fa685898e7b8fa4a5779e91b377c6725a292a2a333435101320383e437b8fa4b1495691b3776c6d707b8fa4	8
spaceduck	Spaceduck		16172d1b1c362e2f3decf0c18185967a5cccb3a1e65ccc96e39400252637363843ffffff3029567a5ccce334005ccc96686f9a7a5ccc	8
spacedust	Spacedust		0a1e245f4a411f3132cdc7a6ab9e7f0e548be35a005cab96e3cd7b182a2d273738ffffff0b2c3f0e548be35a005cab968975580e548b	8
spacemacs	Spacemacs		1f20222828282e2e30a3a3a3b8b8b84f97d7a31db167b11dffa50028292b3334351013202b3f514f97d7f2241f67b11d5858584f97d7	8
sparky	Sparky		072b3100313c214146f4f5f0499da94698cbd59ed778d64bff8f1c18393e2b494e1013201747594698cbff585d78d64b003b494698cb	8
spiderman	Spiderman		1b1d1e1b1d1e2f3131d3d3cda7a8a52b3fff2435dbe22828e24655282a2a373838ffffff1f26592b3fffe60712e228287b7d7c2b3fff	8
square	Square		1a1a1a0505052c2c2cbababa838383a9cdeb75507bb6377decebbe2525253232321013203f4950a9cdebe9897cb6377d4b4b4ba9cdeb	8
standardized	Standardized	ffffffeeeeeeeaeaea4444447676763173c59e57c231861fd7691df2f2f2e3e3e3ffffffc9dbf03173c5d03e3e31861f7676763173c5	222222303030333333c0c0c089898900a3f2b46ee05db129fc804e2d2d2d3a3a3a10132019445800a3f2e15d675db12989898900a3f2	8
stella	Stella		2b213c2f2541372d48998bad9587a9a5aad4c594ffacc79b8865c63328443c314d1013204b4564a5aad4c79987acc79b655978a5aad4	8
still-alive	Still Alive	f0f0f0d6d6d6dedcdc4c383b605758365eff9036ff30a860f0d848e5e3e3d7d4d5ffffffc0caf4365effd8000030a860a3a3a3365eff		8
stranger-theme-dimension-x	Stranger Theme Dimension X		1e1a1a322e2e342f2fe8d5d5b8a5a5c678ddff55aa8fae7eff6b6b2c27273c36361013204a324dc678ddff6b6b8fae7e9a7c7cc678dd	8
stranger-theme-hawkins	Stranger Theme Hawkins		2c221840362c41362be8dcc8b8ac9881a1c1b48eada3be8cd08770392f24483e3210132042434481a1c1bf616aa3be8c9e876681a1c1	8
stranger-theme-starcourt	Stranger Theme Starcourt		1a1a2e2e2e42313143eaeaeababababa55d3ff149300fa9affb34729293b39394a101320442959ba55d3ff6b6b00fa9a8c77c3ba55d3	8
stranger-theme-the-lab	Stranger Theme The Lab		1a1d262e313a30333ce0e5ecb0b5bc7fdbffb10dc92ecc40ff851b282b34383b44101320344e5e7fdbffff41362ecc4073879c7fdbff	8
stranger-theme-tigers	Stranger Theme Tigers		181e182c322c303630f5f5f5c5c5c581a2beb294bbb5bd68de935f272d27393e3910132033404381a2becc6666b5bd6875897581a2be	8
stranger-theme-upside-down	Stranger Theme Upside Down		0d111721252b272a2ff8f8f2c8c8c261afefc678dd98c379d19a661d2126303438101320233a4f61afefe06c7598c3797a849561afef	8
summercamp	Summercamp		1c18102a261c2d291fbab696888469489bf0ff80805ceb5afba11b272319343024101320273a4a489bf0e351425ceb5a504b38489bf0	8
summerfruit	Summerfruit	ffffffe0e0e0e5e5e51010100000003777e6ad00a100c918fd8900eeeeeedbdbdb101320cbdcf93777e6ff008600c918b0b0b03777e6	1515152020202a2a2ad0d0d0b0b0b03777e6ad00a100c918fd89002222223131311013201e2e4b3777e6ff008600c9185050503777e6	8
sundried	Sundried		1a1818302b2a2a2828a9a9a78a8a87485a988545515776449c5f2a2422222f2e2dffffff262939485a98a6463d5776446b6b67485a98	8
swamp	Swamp	f1e3d1ddcebce1d3c164513e73614ebf79799e5581908d6a64513ee7d9c7dccdbb101320e4c7babf7979d09700908d6ab5a492bf7979	2420153a3124373225d2c3a4b8a58cc1666b91506c7a7653ebe0bb302b1f3e382a1013204d322bc1666bdb930d7a76535f4e41c1666b	8
synth-midnight	Synth Midnight Terminal	dddfe0cfd1d2c9cbcc28292a47484903aeffea5ce206ea61ea770dd0d2d3c2c4c5101320a4d2e803aeffb53b5006ea61a3a5a603aeff	0506081a1b1c1a1b1dc1c3c4a3a5a603aeffea5ce206ea61ea770d12131521222410132004324803aeffb53b5006ea6147484903aeff	8
tango	Tango		2e34363c4e36404647d3d7cf729fcf3465a475507b4e9a06ef29293a3f41474c4dffffff3041533465a4cc00004e9a065557533465a4	8
tango-adapted	Tango Adapted	fefffff1f1f1ebecec4f4f4f75757500a1ffc17ecb59d500ef9b00f2f3f3e4e5e5101320bce7ff00a1ffff000059d500cccccc00a1ff		8
tango-half-adapted	Tango Half Adapted	fefffff1f1f1ebecec4f4f4f757575008df5a86bb24cc300e28400f2f3f3e4e5e5101320bce1fc008df5ff00004cc300cccccc008df5		8
tarot	Tarot		0e091d261337221326c4686db9606d6e6080a45782a68e5aea4d601b1023291729ffffff2720376e6080c53253a68e5a74316b6e6080	8
tender	Tender		2828283838383e3e3eeeeeeeb8b8b8b3deefd3b987c9d05cdc96563636364646461013204c575cb3deeff43753c9d05c4c4c4cb3deef	8
terafox	Terafox		1525281d33372c3b3de6eaea7491915a93aaad5c7c7aa4a1ff834924333634434510132027424a5a93aae85c517aa4a14e51575a93aa	8
terracotta	Terracotta	efeae8dfd6d1ddd6d447373159453d6255748d59687a894abd6942e3dddbd6cfcdffffffcac3ca625574a750457a894ac0aca4625574	241d1a362b27342c28b8a59da78e84b0a4c3d8a2b0b6c68affa8882e27233a312e101320484046b0a4c3f6998fb6c68a594740b0a4c3	8
thayer-bright	Thayer Bright		1b1d1e1b1d1e2b2d2dadada98e8f8d2656d68c54fe4df740f3fd21252728313333ffffff1e2c4e2656d6f926724df7406f71702656d6	8
the-hulk	The Hulk		1b1d1e1b1d1e2c2e2eb6b6b19495922424f4641e7313ce2f62e456262828323434ffffff1d1f562424f4259d1a13ce2f7274732424f4	8
tinta	Tinta		101012202023262627d8d6d09d9c9d8a9ab0b0a0b89aa890e8843a1e1e1f2e2e2f10132030343b8a9ab0d0726a9aa89062626a8a9ab0	8
tokio	Tokio		1c1c1d2b2b2d343336f7f1ff949199fd9353948ae37bd88ffca37a2b2b2d3d3c3f101320573b2bfd9353fc618d7bd88f78757cfd9353	8
tokyo-city	Tokyo City	fbfbfdf6f6f8e5e6eb343b594c505e34548a5a4a78485e30965027edeef2dddee4ffffffc7d0df34548a8c4351485e309699a334548a	171d231d252c2c3339d8e2ecb7c5d37aa2f7bb9af79ece6aff9e64252b31343b4110132031405a7aa2f7f7768e9ece6a5262707aa2f7	8
tokyo-city-terminal	Tokyo City Terminal	fbfbfdf6f6f8e4e5e828323a52627034548a5a4a7833635c965027ecedefdbdde0ffffffc7d0df34548a8c435133635cb7c5d334548a	171d231d252c2c3339d8e2ecb7c5d3539afcb62d658bd49cff9e64252b31343b41101320273e5b539afcd954688bd49c526270539afc	8
tokyo-night-moon	Tokyo Night Moon		2224361e20302d2f44828bb8808ab782aafffca7eac3e88dffc777292b3f30334a1013203b476a82aaffff757fc3e88d3b426182aaff	8
tokyo-night-storm	Tokyo Night Storm		24283b16161e33374ca9b1d6898fae2ac3debb9af79ece6aa9b1d62d3246383d521013202650652ac3dec0caf59ece6a444b6a2ac3de	8
tokyo-night-terminal	Tokyo Night Terminal	d5d6dbcbccd1c6c7cd4c505e4c505e34548a5a4a7833635c965027cbcdd2c0c2c8ffffffabb4c634548a8c435133635c9699a334548a	16161e1a1b262a2a32cbccd17c809c7aa2f7bb9af741a6b5ff9e6423232b313139101320303a567aa2f7f7768e41a6b5444b6a7aa2f7	8
tokyo-night-terminal-storm	Tokyo Night Terminal Storm		24283b1a1b26363a4ccbccd18d90a77aa2f7bb9af741a6b5ff9e643033463d41521013203a486c7aa2f7f7768e41a6b5444b6a7aa2f7	8
tokyodark	Tokyodark		11121d212234212330a0a8cd7980987199eea485dd95c561f6955b1b1d292629371013202a35537199eeee6d8595c5613539457199ee	8
tokyodark-terminal	Tokyodark Terminal		11121d1a1b2a212330a0a8cd7980987199eea485dd95c561f6955b1b1d292629371013202a35537199eeee6d8595c561282c347199ee	8
tomorrow	Tomorrow	ffffffe0e0e0e9e9ea373b417577784271ae8959a8718c00f5871ff1f1f2e1e2e3ffffffcedaea4271aec82829718c00b4b7b44271ae		8
tomorrow-night	Tomorrow Night		1d1f21282a2e2f3233c5c8c6b4b7b481a2beb294bbb5bd68de935f292b2d36383a10132037414a81a2becc6666b5bd6896989681a2be	8
tomorrow-night-eighties	Tomorrow Night Eighties		2d2d2d3939393e3e3eccccccb4b7b46699cccc99cc99cc99f991573838384545451013203c49566699ccf2777a99cc999999996699cc	8
toy-chest	Toy Chest		23364a26394f23445027b68428b184325d968a5ddb199171da8e26233f4e244953ffffff27405e325d96be2d261991712f8288325d96	8
treehouse	Treehouse		191919321200322c16ffc8009d802457849996363c44a900a9810b2925173c331510132029353a578499b1270e44a9004f4330578499	8
tube	London Tube		231f201c3f95373334d9d8d8959ca1009ddc98005d00853ef386a1302c2d3e3b3c1013201a4051009ddcee2e2400853e737171009ddc	8
twilight	Twilight		1e1e1e3235372d2d2da7a7a78785887587a69b859d8f9d6acda8692828283333331013203539417587a6cf6a4c8f9d6a5f5a607587a6	8
ubuntu	Ubuntu		300a242e34363e1d33b3b7b09497913465a475507b4e9a06c4a00039162e442439ffffff3122453465a4cc00004e9a067477723465a4	8
ultra-violet	Ultra Violet		242728232628353839c1c2c2a1a3a347dffbd630ffb5ff00fff7272f32333c3e3f1013202d575f47dffbff0090b5ff0081848447dffb	8
under-the-sea	Under The Sea		0010150220260a2a2a58fad645898044998500599c00a94058809c0620230d3332101320123432449985b12f2c00a940394751449985	8
unikitty-reversible	Unikitty Reversible		2e2a314b484e3e3b41c3c2c4a5a3a67864fab33ce817ad98d6540738353b4441471013204139657864fad8137f17ad988785897864fa	8
uwunicorn	UwUnicorn		241b262f2a3f3a2f3aeed5d99a7d996a9eb578a38fc965bfde5b44322833423741101320363d4b6a9eb5877bb6c965bf6c3cb26a9eb5	8
valua	Valua		131f1f21313222312e98c1a36d98774ed2d2a874e059d678e6b4661c2a28273733101320224e4e4ed2d2d7586e59d6783e5c534ed2d2	8
vibrant-ink	Vibrant Ink		000000515151171717cdcdcda5a5a544b3cc9933ccccff04ffcc000e0e0e1f1f1f101320122f3544b3ccff6600ccff047d7d7d44b3cc	8
vice	Vice		17191e22262d2427308b9cbe75839f00eaff00f6d90badff85ffe01f2229282d36101320114f5900eaffff29a80badff383a4700eaff	8
violet-dark	Violet Dark		1b1d1f393b3e2a2c2da7a59f8686832e8bced13a8285981cb4881d252728303132101320203a4d2e8bcec94c2285981c6567672e8bce	8
warm-neon	Warm Neon		3f3f3f000000504e4ddcc9bae7dad04260c5f81ffb38b139dae1454a4948575451ffffff4048624260c5e2434538b139f2ebe64260c5	8
wez	Wez		000000000000131313aeaeae9090905455cbcc55cc55cc55cdcd550c0c0c1a1a1affffff1616355455cbcc555555cc557272725455cb	8
wild-cherry	Wild Cherry		1f1626000506312c3abfe1d87fcad3883cdcececec2ab250ffd16f2a2432373441ffffff3a2055883cdcd940852ab2503fb3ce883cdc	8
windows-10	Windows 10	f2f2f2e5e5e5dfdfdf4141416b6b6b0037da88179813a10ef9f1a5e6e6e6d7d7d7ffffffb3c1ec0037dac50f1f13a10ecccccc0037da	0c0c0c2f2f2f212121ccccccb9b9b93b78ffb4009e16c60cc19c0019191929292910132018284b3b78ffe7485616c60c7676763b78ff	8
windows-95	Windows 95	fcfcfce0e0e0eaeaea5454547474740000a8a800a800a800fcfc54f0f0f0e3e3e3ffffffbabae60000a8a8000000a800a8a8a80000a8	0000001c1c1c121212a8a8a87e7e7e5454fcfc54fc54fc54a854000c0c0c191919ffffff1616425454fcfc545454fc545454545454fc	8
windows-highcontrast	Windows High Contrast	fcfcfce8e8e8eaeaea545454747474000080800080008000fcfc54f0f0f0e3e3e3ffffffbabadc000080800000008000c0c0c0000080	0000001c1c1c151515c0c0c0a2a2a25454fcfc54fc54fc548080000d0d0d1d1d1dffffff1616425454fcfc545454fc545454545454fc	8
windows-nt	Windows NT	ffffffeaeaeaeaeaea404040757575000080800080008000ffff00f2f2f2e2e2e2ffffffbdbdde000080800000008000c0c0c0000080	0000002a2a2a151515c0c0c0a1a1a10000ffff00ff00ff008080000d0d0d1d1d1dffffff0000420000ffff000000ff008080800000ff	8
wombat	Wombat		171717000000282827b2afa687857f5da9f6e86affb1e869ead89c2222212e2e2c101320293d515da9f6ff605ab1e8695c5b585da9f6	8
woodland	Woodland		231e18302b25352f29cabcb1b4a49088a4d3bb90e2b7ba53ca7f322f29233c362f1013203d414988a4d3d35c5cb7ba539d8b7088a4d3	8
wryan	Wryan		1010101919191b1d1d768488717e823955735e468c2873737c7c991718181f2122ffffff1b222a3955738c4665287373505456395573	8
x	X		050505161616201f21f7f1ff8a878efd9353948ae37bd88ffca37a16161729282b101320452a19fd9353fc618d7bd88f6b686efd9353	8
xcode-dusk	XCode Dusk		282b352b2e38343740939599909296790eadb21889df0002786dc52f323c383b44ffffff3d2354790eadb21889df0002686a71790ead	8
yesterday	Yesterday		1d1f21282a2e313335d6d6d68e908c4271ae8959a8718c00f5871f2a2c2e393a3cffffff2734464271aec82829718c009698964271ae	8
yesterday-bright	Yesterday Bright		343d464f5b66474f58dfe1e8c0c5ce7aa6dac397d8b9ca4ae78c454048514e565e10132046586c7aa6dad54e53b9ca4aa7adba7aa6da	8
yesterday-night	Yesterday Night		343d464f5b66474f58dfe1e8c0c5ce81a2beb294bbb5bd68de935f4048514e565e10132048576581a2becc6666b5bd68a7adba81a2be	8
zenbones	Zenbones		1919192d21232a2429b279a76099c0cf86c165b8c1d68c67e8838f24202330272e101320483545cf86c13d3839d68c67b77e64cf86c1	8
zenburn	Zenburn		3838384040404a4a48dcdccca5a59e7cb8bbdc8cc35f7f5fdfaf8f43434251514e1013204a595a7cb8bbdca3a35f7f5f6f6f6f7cb8bb	8
`;
