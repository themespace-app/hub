// ThemeSpace in Claude Code. /themespace opens a pane of the themes. If the ThemeSpace hub has
// Claude Code, a pick is for every app in its group. If not, it's for Claude Code, and nothing
// else is needed. The hub installs this folder, without data/.
import type { Register } from 'claude-code'

const PANE = 'themespace'
const SWATCHES = ['background', 'surface', 'muted', 'accent', 'syntaxString', 'syntaxKeyword', 'syntaxNumber']

type Colors = Record<string, string>
type Theme = {
  id: string
  name: string
  note?: string
  light: Colors | null
  dark: Colors | null
  official?: boolean
  mine?: boolean
  /** One from elsewhere: its table, to keep it and read it again. */
  table?: string
  inside?: string[]
}
type Collection = { name: string; themes: string[] }
type All = {
  others: string[]
  light: string | null
  dark: string | null
  themes: Theme[]
  /** An older hub doesn't say these. */
  favorites?: string[]
  collections?: Collection[]
  alone?: boolean
}
type Table = { names: string[]; collections: string[]; themes: Theme[] }

/** What's kept without the hub: favorites and what was imported, by ID, and the tables of those
 * and of what's worn, if they aren't carried. */
type Library = { favorites: string[]; mine: string[]; tables: Record<string, string> }

const COMMUNITY = 'Community'
const TABS = ['All', 'Favorites', 'Mine', 'Official', COMMUNITY, 'Collections']
const MODES = ['both', 'light', 'dark'] as const
const EMPTY: Record<string, string> = {
  Favorites: "Press ctrl+f on a theme, and it's here",
  Mine: 'Themes you import or make are here',
  [COMMUNITY]: 'Nobody has shared one yet',
}

/** What was picked here. `made` is the theme file it wrote, and `was` the setting from before. */
type Pick = { id: string; made?: string; was?: string }

const OWN = 'own:'
const OURS = 'custom:themespace'
const MINE = 'own'

const BUILT_IN = {
  auto: 'Auto (match terminal)',
  dark: 'Dark mode',
  light: 'Light mode',
  'dark-daltonized': 'Dark mode (colorblind-friendly)',
  'light-daltonized': 'Light mode (colorblind-friendly)',
  'dark-ansi': 'Dark mode (ANSI colors only)',
  'light-ansi': 'Light mode (ANSI colors only)',
}

/** What of a theme file the list shows, in the order of a theme's own colors. */
const SHOWN = {
  background: 'userMessageBackground',
  surface: 'subtle',
  muted: 'inactive',
  accent: 'claude',
  syntaxString: 'success',
  syntaxKeyword: 'permission',
  syntaxNumber: 'warning',
}

/** What the hub's program says, or false if there's none or it doesn't have Claude Code. */
async function ask($: any, ...args: string[]): Promise<string | false> {
  const data = (await $.env.get('XDG_DATA_HOME')) || `${await $.env.get('HOME')}/.local/share`
  const path = `${data}/themespace/program`
  if (!(await $.fs.exists(path))) return false
  const program = (await $.fs.read(path)).trim()
  if (!(await $.fs.exists(program))) return false
  const { exitCode, stdout, stderr } = await $.process.run([program, 'pick', '--app', 'claude', ...args])
  if (exitCode === 3) return false
  if (exitCode !== 0) throw new Error(stderr.trim())
  return stdout
}

const folder = async ($: any): Promise<string> => (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${await $.env.get('HOME')}/.claude`
const read = async ($: any, path: string): Promise<string | undefined> => ((await $.fs.exists(path)) ? $.fs.read(path) : undefined)

const settings = async ($: any) => JSON.parse((await read($, `${await folder($)}/settings.json`)) || '{}')

/** What this session wears. It doesn't take another custom theme while it's open, but sees when its own one's file changes. */
let session: string | undefined

/** Sets its theme, or takes the setting out. Says so if it isn't to be seen yet. */
async function set($: any, theme: string | undefined) {
  if (theme && theme in BUILT_IN) {
    const { deny } = await $.config.set({ key: 'theme', value: theme })
    if (deny) throw new Error(deny)
    session = theme
    return
  }
  if (theme !== session) $.ui.toast('It shows the next time Claude Code starts')
  // JSON leaves out what's undefined.
  const next = { ...(await settings($)), theme }
  await $.fs.write(`${await folder($)}/settings.json`, `${JSON.stringify(next, undefined, 2)}\n`)
}

/** What was picked here, if Claude Code still wears it. The hub's theme has the same name as ours. */
async function kept($: any): Promise<Pick | undefined> {
  const pick = (await $.store.get('pick')) as Pick | undefined
  if (!pick) return
  const { theme } = await settings($)
  if (pick.made === undefined) return theme === pick.id.slice(OWN.length) ? pick : undefined
  return theme === OURS && pick.made === (await read($, `${await folder($)}/themes/themespace.json`)) ? pick : undefined
}

/** The themes in a table, as the hub would say them, and the collections' names. Anyone can share
 * one, so only what's plainly a theme is taken. Colors go by their names, as a table from another
 * day has others. */
function parse(table: string, needed: string[] = []): Table {
  const [first = '', ...lines] = table.split('\n')
  const [names = '', collections = ''] = first.split('\t')
  const all = names.split(' ')
  const has = needed.every(name => all.includes(name))
  const is = (half: string) => half === '' || (half.length === all.length * 6 && /^[0-9a-f]+$/i.test(half))
  const colors = (half: string) =>
    half ? Object.fromEntries(all.map((name, i) => [name, `#${half.slice(i * 6, i * 6 + 6)}`])) : null
  const themes: Theme[] = []
  for (const line of lines) {
    const [id = '', said = '', light = '', dark = '', , inside = ''] = line.split('\t')
    if (!has || !/^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/.test(id) || !is(light) || !is(dark) || !(light || dark)) continue
    const name = clean(said) || id
    const table = `${names}\n${[id, name, light, dark].join('\t')}`
    themes.push({ id, name, light: colors(light), dark: colors(dark), inside: inside.split('|'), table })
  }
  return { names: all, collections: collections.split('|').filter(Boolean), themes }
}

/** A name can be anyone's. */
const clean = (name: string) => [...name.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')].slice(0, 60).join('')

let ours: Table | undefined
/** The themes it carries, or nothing where the hub put it, which brings none. */
async function carried($: any): Promise<Table | undefined> {
  const text = ours ? undefined : await read($, `${$.plugin.root}/data/themes.tsv`)
  return (ours ??= text === undefined ? undefined : parse(text))
}
const isCarried = (id: string) => ours?.themes.some(theme => theme.id === id) ?? false
/** Those in a table from elsewhere. */
const parseOther = (table: string): Theme[] =>
  parse(table, ours?.names).themes.map(({ inside, ...theme }) => ({ ...theme, id: theme.id.toLowerCase() }))

const libraryAt = async ($: any) =>
  `${(await $.env.get('XDG_STATE_HOME')) || `${await $.env.get('HOME')}/.local/state`}/themespace/claude.json`
async function library($: any): Promise<Library> {
  let all = {}
  try {
    all = JSON.parse((await read($, await libraryAt($))) || '{}')
  } catch {}
  return { favorites: [], mine: [], tables: {}, ...all }
}
const keptThemes = (all: Library) => Object.values(all.tables).flatMap(parseOther)

/** Changes what's kept. The table of a theme that isn't a favorite, imported or worn any more goes. */
async function change($: any, how: (all: Library) => void, themes: Theme[] = []) {
  const all = await library($)
  how(all)
  for (const { id, table } of themes) if (table && !isCarried(id)) all.tables[id] = table
  const used = new Set([...all.favorites, ...all.mine, ((await $.store.get('pick')) as Pick | undefined)?.id])
  for (const id of Object.keys(all.tables)) if (!used.has(id)) delete all.tables[id]
  const path = await libraryAt($)
  await $.fs.write(`${path}.new`, JSON.stringify(all))
  await $.fs.rename(`${path}.new`, path)
}
const without = (ids: string[], id: string) => ids.filter(one => one !== id)

const gone = () => new Error("Claude Code isn't in the hub any more.")

/** What ThemeSpace has for these words, or the newest. They're all it's sent. */
async function look($: any, words: string): Promise<Theme[]> {
  if (!(await carried($))) throw gone()
  const server = (await $.env.get('THEMESPACE_SERVER')) || 'https://themespace.app'
  try {
    // Without this it would say which Claude Code it is.
    const headers = { 'User-Agent': 'Mozilla/5.0' }
    const answer = $.http.stream(`${server}/api/plugins/claude/themes?q=${encodeURIComponent(words)}`, { headers, timeoutMs: 15000 })
    let text = ''
    for await (const piece of answer) {
      text += piece.text
      if (text.length > 4e6) throw new Error()
    }
    if ((await answer.result).ok) return parseOther(text)
  } catch {}
  throw new Error("Couldn't reach ThemeSpace")
}

/** What people publish. Official has ThemeSpace's own. */
async function online($: any, words: string): Promise<Theme[]> {
  const said = await ask($, '--online', '--json', '--', words)
  const found: Theme[] = said === false ? await look($, words) : JSON.parse(said).themes
  return found.filter(theme => !theme.official && !isCarried(theme.id))
}

/** Puts the themes that codes or links name in Mine, and gives the last one's ID. */
async function bring($: any, text: string): Promise<string> {
  const said = await ask($, '--import', '--json', '--', text)
  if (said !== false) return JSON.parse(said).themes.at(-1).id
  const codes = text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(word => (word.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() ?? '').replaceAll('-', '').toLowerCase())
  if (!codes.length || !codes.every(code => /^[a-z0-9]{5,8}$/.test(code))) throw new Error("That isn't a theme's code or link")
  const found: Theme[] = []
  for (const code of codes) {
    const [theme] = await look($, code.toUpperCase())
    if (!theme || (theme.id.replaceAll('-', '') !== code && !isCarried(theme.id)))
      throw new Error(`No theme you can open has the code ${code.toUpperCase()}`)
    found.push(theme)
  }
  const mine = found.filter(({ id }) => !isCarried(id))
  await change($, all => (all.mine = [...new Set([...mine.map(({ id }) => id), ...all.mine])]), mine)
  return found.at(-1)!.id
}

/** What it says without the hub, or nothing where the hub put it. */
async function alone($: any): Promise<All | undefined> {
  const table = await carried($)
  if (!table) return
  const id = (await kept($))?.id ?? null
  const all = await library($)
  return {
    alone: true,
    others: [],
    light: id,
    dark: id,
    favorites: all.favorites,
    collections: table.collections.map(name => ({
      name,
      themes: table.themes.filter(({ inside }) => inside?.includes(name)).map(({ id }) => id),
    })),
    themes: [
      ...keptThemes(all).map(theme => ({ ...theme, mine: all.mine.includes(theme.id) })),
      ...table.themes.map(theme => ({ ...theme, official: true })),
    ],
  }
}

/** With the themes Claude Code has: what's worn first, favorites, the person's own, the others, and its own. */
async function withInstalled($: any, all: All): Promise<All> {
  const path = `${await folder($)}/themes`
  const files: { name: string }[] = (await $.fs.exists(path)) ? await $.fs.list(path) : []
  const mine: Theme[] = []
  for (const { name: file } of files) {
    if (!file.endsWith('.json') || file === 'themespace.json') continue
    const slug = file.slice(0, -5)
    let name = slug
    let dark: Colors | null = null
    try {
      const theme = JSON.parse(await $.fs.read(`${path}/${file}`))
      name = clean(String(theme.name ?? slug)) || slug
      const colors = Object.entries(SHOWN).map(([shown, from]) => [shown, theme.overrides?.[from]])
      if (colors.every(([, color]) => /^#[0-9a-f]{6}$/i.test(color))) dark = Object.fromEntries(colors)
    } catch {}
    mine.push({ id: `${OWN}custom:${slug}`, name, note: 'installed', light: null, dark, mine: true })
  }
  mine.sort((a, b) => a.name.localeCompare(b.name))
  const builtIn = Object.entries(BUILT_IN).map(([id, name]) => ({ id: OWN + id, name, note: 'built in', light: null, dark: null }))
  const worn = OWN + (await settings($)).theme
  const isTheirs = [...mine, ...builtIn].some(({ id }) => id === worn)
  const { light, dark } = isTheirs ? { light: worn, dark: worn } : all
  const first = ({ id, mine }: Theme) => (id === light || id === dark ? 3 : all.favorites?.includes(id) ? 2 : mine ? 1 : 0)
  const themes = [...mine, ...all.themes, ...builtIn].sort((a, b) => first(b) - first(a))
  if (await kept($)) themes.push({ id: MINE, name: 'My own settings', light: null, dark: null })
  return { ...all, light, dark, themes }
}

/** Forgets the pick, and its theme if nothing else keeps it. */
async function leave($: any) {
  await $.store.delete('pick')
  if (Object.keys((await library($)).tables).length) await change($, () => {})
}

const isOwn = (id: string) => id === MINE || id.startsWith(OWN)

/** Without the hub: writes the theme as one of Claude Code's own, and remembers what was there. */
async function wear($: any, theme: Theme, half: string) {
  const old = await kept($)
  const was = old ? old.was : (await settings($)).theme
  if (theme.id === MINE) {
    await leave($)
    return set($, was)
  }
  if (isOwn(theme.id)) {
    await $.store.set('pick', { id: theme.id, was })
    return set($, theme.id.slice(OWN.length))
  }
  const all = [...((await carried($))?.themes ?? []), ...keptThemes(await library($))]
  const one = all.find(({ id }) => id === theme.id) ?? (theme.table ? theme : undefined)
  const mode = one?.light && (half === 'light' || !one.dark) ? 'light' : 'dark'
  const colors = one?.[mode]
  if (!ours || !one || !colors) throw gone()
  const places: Colors = { ...colors, name: `#${JSON.stringify(one.name).slice(1, -1)}`, mode: `#${mode}` }
  const template = await $.fs.read(`${$.plugin.root}/data/theme.json`)
  const made = template.replace(/\{\{(\w+)\}\}/g, (_: string, place: string) => places[place]?.slice(1))
  await $.fs.write(`${await folder($)}/themes/themespace.json`, made)
  await $.store.set('pick', { id: one.id, made, was })
  if (!isCarried(one.id)) await change($, () => {}, [one])
  await set($, OURS)
}

async function every($: any): Promise<All> {
  const said = await ask($, '--json')
  const all = said === false ? await alone($) : (JSON.parse(said) as All)
  if (!all) throw gone()
  // The hub doesn't know the themes Claude Code has.
  return withInstalled($, all)
}

async function put($: any, theme: Theme, mode: string) {
  if (isOwn(theme.id)) return wear($, theme, mode)
  const said = mode === 'both' ? await ask($, theme.id) : await ask($, theme.id, '--mode', mode)
  if (said === false) return wear($, theme, mode)
  await leave($)
}

async function star($: any, theme: Theme, isStarred: boolean) {
  if ((await ask($, '--star', '--', theme.id)) !== false) return
  if (!(await carried($))) throw gone()
  await change($, all => (all.favorites = [...(isStarred ? [theme.id] : []), ...without(all.favorites, theme.id)]), [theme])
}

const wrong = (error: unknown) => `ThemeSpace: ${(error as Error).message}`

/** A row of the list: a theme, or a collection. */
type Row = { key: string; theme?: Theme; collection?: Collection }

let all: All | undefined
let words = ''
let tab = 'All'
let inside: Collection | undefined
let mode: (typeof MODES)[number] = 'both'
/** The chosen row, and the first that's shown. */
let at = 0
let from = 0
let room = 1
/** What was found in Community, or what went wrong. */
let found: { words?: string; themes?: Theme[]; wrong?: string } = {}
/** The field for codes and links, if it's open, and what came of it. */
let codes: { note: string; isBusy: boolean } | undefined

const draw = ($: any) => $.ui.invalidate('ui.render')

/** The tabs there are. An older hub has less. */
const names = () => {
  const has: Record<string, unknown> = {
    Favorites: all?.favorites,
    [COMMUNITY]: all?.favorites,
    Official: all?.themes.some(theme => 'official' in theme),
    Collections: all?.collections,
  }
  return TABS.filter(name => !(name in has) || has[name])
}

const themes = (): Theme[] => {
  if (!all) return []
  if (tab === COMMUNITY) return (found.themes ?? []).map(theme => all?.themes.find(({ id }) => id === theme.id) ?? theme)
  if (inside) return all.themes.filter(({ id }) => inside?.themes.includes(id))
  if (tab === 'Favorites') return all.themes.filter(({ id }) => all?.favorites?.includes(id))
  if (tab === 'Mine') return all.themes.filter(({ mine }) => mine)
  if (tab === 'Official') return all.themes.filter(({ official }) => official)
  return all.themes
}

/** What the tab has, and how much of it there is. */
const list = (): { rows: Row[]; some: number; total: number } => {
  const fits = (name: string) => tab === COMMUNITY || name.toLowerCase().includes(words.trim().toLowerCase())
  if (tab === 'Collections' && !inside) {
    const every = all?.collections ?? []
    const rows = every.filter(({ name }) => fits(name)).map(collection => ({ key: `in:${collection.name}`, collection }))
    return { rows, some: rows.length, total: every.length }
  }
  const every = themes()
  const shown = every.filter(theme => fits(theme.name) && (mode === 'both' || theme[mode]))
  // The way back isn't a theme.
  const count = (some: Theme[]) => some.filter(({ id }) => id !== MINE).length
  return { rows: shown.map(theme => ({ key: theme.id, theme })), some: count(shown), total: count(every) }
}

/** Asks ThemeSpace once someone stops typing, or stays in the tab, unless it just said. */
async function seek($: any) {
  const asked = { words: words.trim() } as typeof found
  if (tab !== COMMUNITY || (found.words === asked.words && !found.wrong)) return
  found = asked
  draw($)
  await $.clock.sleep(400)
  if (found !== asked || tab !== COMMUNITY) return void (found === asked && (found = {}))
  try {
    asked.themes = await online($, asked.words ?? '')
  } catch (error) {
    asked.wrong = (error as Error).message
  }
  draw($)
}

/** Another list, from its top. */
function fresh($: any) {
  at = from = 0
  draw($)
  void seek($)
}
function open($: any, name: string) {
  tab = name
  inside = undefined
  fresh($)
}
function choose($: any, to: number) {
  at = to
  from = Math.max(0, Math.min(from, at), at - room + 1)
  draw($)
}

async function run($: any, row: Row | undefined) {
  if (row?.collection) {
    inside = row.collection
    words = ''
    return fresh($)
  }
  if (!row?.theme) return found.wrong && tab === COMMUNITY ? fresh($) : undefined
  await $.ui.close({ id: PANE })
  try {
    await put($, row.theme, mode)
  } catch (error) {
    $.ui.toast((error as Error).message)
  }
}

async function toggle($: any, theme: Theme | undefined) {
  if (!all?.favorites || !theme || isOwn(theme.id)) return
  const isStarred = !all.favorites.includes(theme.id)
  try {
    await star($, theme, isStarred)
  } catch (error) {
    return void $.ui.toast((error as Error).message)
  }
  // It stays where it is in the list for now.
  all.favorites = isStarred ? [theme.id, ...all.favorites] : without(all.favorites, theme.id)
  if (!all.themes.includes(theme)) all.themes.push(theme)
  choose($, Math.max(0, Math.min(at, list().rows.length - 1)))
}

/** How many rows these take, with this between them. */
function rowsOf(texts: string[], between: number, columns: number) {
  let rows = 1
  let used = -between
  for (const { length } of texts) {
    if (used + between + length > columns) {
      rows++
      used = -between
    }
    used += between + length
  }
  return rows
}
const cut = (text: string, most: number) => ([...text].length > most ? `${[...text].slice(0, most - 1).join('')}…` : text)

/** Takes one out of Mine. The hub does that itself. */
async function remove($: any, theme: Theme | undefined) {
  if (!all?.alone || !theme?.mine || isOwn(theme.id)) return
  try {
    await change($, all => (all.mine = without(all.mine, theme.id)))
  } catch (error) {
    return void $.ui.toast((error as Error).message)
  }
  theme.mine = false
  choose($, Math.max(0, Math.min(at, list().rows.length - 1)))
}

async function import_($: any, text: string) {
  if (!codes || codes.isBusy || !text.trim()) return
  const asked: typeof codes = { note: 'Looking on ThemeSpace…', isBusy: true }
  codes = asked
  draw($)
  try {
    const id = await bring($, text.trim())
    all = await every($)
    if (codes !== asked) return draw($)
    codes = undefined
    words = ''
    mode = 'both'
    // What comes with ThemeSpace isn't in Mine.
    open($, all.themes.some(theme => theme.id === id && theme.official) ? 'Official' : 'Mine')
    choose($, Math.max(0, list().rows.findIndex(({ key }) => key === id)))
  } catch (error) {
    asked.note = (error as Error).message
    asked.isBusy = false
    draw($)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    session = (await settings($)).theme
    await $.command.register({
      name: 'themespace',
      description: 'Pick a theme',
    })
    return next(e)
  })

  on('command.run', { command: 'themespace' }, async $ => {
    try {
      all = await every($)
    } catch (error) {
      return { text: wrong(error) }
    }
    words = ''
    tab = 'All'
    mode = 'both'
    inside = codes = undefined
    found = {}
    at = from = 0
    await $.ui.open({ id: PANE, title: 'ThemeSpace', focus: true, closeOnEscape: true, rows: 22 })
    draw($)
    return {}
  })

  on('ui.key', { component: 'Pane', requestId: PANE, key: ['tab', 'up', 'down', 'escape', 'f', 'o', 'l', 'ctrl+x k'] }, ($, e, next) => {
    if (!all) return next(e)
    if (e.key === 'escape') {
      // A step back: the field, the search, the collection, and then the pane.
      if (codes) codes = undefined
      else if (words) words = ''
      else if (inside) inside = undefined
      else return next(e)
      fresh($)
      return {}
    }
    if (codes) return next(e)
    const { rows } = list()
    if (e.key === 'tab') {
      const tabs = names()
      open($, tabs[(tabs.indexOf(tab) + (e.shift ? -1 : 1) + tabs.length) % tabs.length] ?? 'All')
    } else if (e.key === 'up' || e.key === 'down') {
      if (rows.length) choose($, (at + (e.key === 'up' ? -1 : 1) + rows.length) % rows.length)
    } else if (e.key === 'ctrl+x k') void remove($, rows[at]?.theme)
    else if (!e.ctrl) return next(e)
    else if (e.key === 'f') void toggle($, rows[at]?.theme)
    else if (e.key === 'l') {
      mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length] ?? 'both'
      fresh($)
    } else if (all.favorites) {
      codes = { note: '', isBusy: false }
      draw($)
    }
    return {}
  })

  // Typing is for the search, also when keys come too fast for the hook above and would leave it.
  on('ui.focus', { component: 'Pane', requestId: PANE }, (_, e, next) =>
    e.element === undefined || ['find', 'codes'].includes(e.element) ? next(e) : { deny: 'the search has the keys' },
  )

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    if (!all) return <Text dimColor>Type /themespace to see the themes.</Text>
    const { others, favorites, light, dark } = all
    if (codes) {
      return (
        <Box flexDirection="column">
          <Input
            key="codes"
            label="Import"
            placeholder="a theme's code or link"
            submitLabel="import"
            autoFocus
            onSubmit={value => void import_($, value)}
          />
          <Text>{codes.note}</Text>
          <Text dimColor>esc back</Text>
        </Box>
      )
    }
    const { rows, some, total } = list()
    const isNames = tab === 'Collections' && !inside
    const isLooking = tab === COMMUNITY && !found.themes
    const note = isLooking
      ? found.wrong
        ? `${found.wrong}. Press Enter to try again`
        : 'Looking on ThemeSpace…'
      : mode !== 'both' && total > 0 && !words
        ? `None here are for ${mode}`
        : words
          ? tab === COMMUNITY
            ? 'Nobody shared a theme by that name'
            : 'No theme by that name'
          : EMPTY[tab]
    const said = [
      'tab next tab',
      !isNames && favorites && 'ctrl+f favorite',
      favorites && 'ctrl+o import',
      all.alone && tab === 'Mine' && 'ctrl+x k remove',
      !isNames && `ctrl+l ${mode === 'both' ? 'light and dark' : `only ${mode}`}`,
      'esc back',
    ]
    const keys = said.filter(key => typeof key === 'string')
    const { bodyColumns: columns, scroll } = e.props
    const also = others.length > 0 ? `Also changes ${others.join(', ')}` : ''
    // What's above and below the list, so the keys stay in sight: the field and the count, and those that can wrap.
    const taken = 2 + rowsOf(names().map(name => ` ${name} `), 0, columns) + rowsOf(keys.map(key => `${key} · `), 0, columns) + (also ? rowsOf(also.split(' '), 1, columns) : 0)
    room = Math.max(3, scroll.bodyRows - taken)
    from = Math.max(0, Math.min(from, at), at - room + 1)
    return (
      <Box flexDirection="column">
        {also && <Text dimColor>{also}</Text>}
        <Input
          key="find"
          label="Find"
          placeholder="type a name"
          submitLabel={isNames ? 'open' : 'put on'}
          value={words}
          autoFocus
          onInput={value => {
            words = value
            fresh($)
          }}
          onSubmit={() => run($, list().rows[at])}
        />
        <Box flexWrap="wrap">
          {names().map(name => (
            <Button key={`tab:${name}`} plain onPress={() => open($, name)}>
              <Text inverse={name === tab}>{` ${name} `}</Text>
            </Button>
          ))}
        </Box>
        <Text dimColor>
          {inside ? `${inside.name}, ` : ''}
          {isLooking ? '' : some === total ? total : `${some} of ${total}`}
        </Text>
        {rows.length === 0 && <Text dimColor>{note}</Text>}
        {rows.slice(from, from + room).map(({ key, theme, collection }, i) => {
          const colors = (mode === 'light' ? theme?.light : (theme?.dark ?? theme?.light)) ?? {}
          const isAt = from + i === at
          const notes = [theme?.note, collection && String(collection.themes.length), theme && favorites?.includes(theme.id) && '★'].filter(Boolean).join(' ')
          const name = cut(clean(theme?.name ?? collection?.name ?? ''), columns - 5 - (theme ? 15 : 0) - (notes ? notes.length + 1 : 0))
          const isOn = theme && (theme.id === light || theme.id === dark)
          return (
            <Box key={key} gap={1}>
              <Text>{isAt ? '›' : ' '}</Text>
              <Text>{isOn ? '●' : ' '}</Text>
              {theme && (
                <Text>
                  {SWATCHES.map(name => (
                    <Text color={colors[name]}>{colors[name] ? '██' : '  '}</Text>
                  ))}
                </Text>
              )}
              <Button key={key} plain label={name} onPress={() => run($, { key, theme, collection })} />
              {notes && <Text dimColor>{notes}</Text>}
            </Box>
          )
        })}
        <Box flexWrap="wrap">
          {keys.map((key, i) => (
            <Text dimColor>{i < keys.length - 1 ? `${key} · ` : key}</Text>
          ))}
        </Box>
      </Box>
    )
  })
}
