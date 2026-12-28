// ThemeSpace in Claude Code. /themespace opens a pane of the themes. If the ThemeSpace hub has
// Claude Code, a pick is for every app in its group. If not, it's for Claude Code, and nothing
// else is needed. The hub installs this folder, without data/.
import type { Register } from 'claude-code'

const PANE = 'themespace'
const SWATCHES = ['background', 'surface', 'muted', 'accent', 'syntaxString', 'syntaxKeyword', 'syntaxNumber']

type Colors = Record<string, string>
type Theme = { id: string; name: string; note?: string; light: Colors | null; dark: Colors | null }
type All = { others: string[]; light: string | null; dark: string | null; themes: Theme[] }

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

/** The themes it carries, as the hub would say them. */
async function carried($: any): Promise<Theme[] | undefined> {
  const text = await read($, `${$.plugin.root}/data/themes.tsv`)
  if (!text) return
  const [names = '', ...lines] = text.split('\n').filter(Boolean)
  const all = names.split(' ')
  const colors = (text: string | undefined) =>
    text ? Object.fromEntries(all.map((name, i) => [name, `#${text.slice(i * 6, i * 6 + 6)}`])) : null
  return lines.map(line => {
    const [id = '', name = '', light, dark] = line.split('\t')
    return { id, name, light: colors(light), dark: colors(dark) }
  })
}

/** What it says without the hub, or nothing where the hub put it, which brings no themes. */
async function alone($: any): Promise<All | undefined> {
  const themes = await carried($)
  if (!themes) return
  const id = (await kept($))?.id ?? null
  return { others: [], light: id, dark: id, themes }
}

/** With the themes Claude Code has: what's worn first, those someone put there, the others, and its own. */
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
      name = theme.name ?? slug
      const colors = Object.entries(SHOWN).map(([shown, from]) => [shown, theme.overrides?.[from]])
      if (colors.every(([, color]) => /^#[0-9a-f]{6}$/i.test(color))) dark = Object.fromEntries(colors)
    } catch {}
    mine.push({ id: `${OWN}custom:${slug}`, name, note: 'installed', light: null, dark })
  }
  mine.sort((a, b) => a.name.localeCompare(b.name))
  const builtIn = Object.entries(BUILT_IN).map(([id, name]) => ({ id: OWN + id, name, note: 'built in', light: null, dark: null }))
  const worn = OWN + (await settings($)).theme
  const isTheirs = [...mine, ...builtIn].some(({ id }) => id === worn)
  const { light, dark } = isTheirs ? { light: worn, dark: worn } : all
  const isOn = ({ id }: Theme) => Number(id === light || id === dark)
  const themes = [...mine, ...all.themes, ...builtIn].sort((a, b) => isOn(b) - isOn(a))
  if (await kept($)) themes.push({ id: MINE, name: 'My own settings', light: null, dark: null })
  return { ...all, light, dark, themes }
}

const isOwn = (id: string) => id === MINE || id.startsWith(OWN)

/** Without the hub: writes the theme as one of Claude Code's own, and remembers what was there. */
async function wear($: any, theme: Theme) {
  const old = await kept($)
  const was = old ? old.was : (await settings($)).theme
  if (theme.id === MINE) {
    await $.store.delete('pick')
    return set($, was)
  }
  if (isOwn(theme.id)) {
    await $.store.set('pick', { id: theme.id, was })
    return set($, theme.id.slice(OWN.length))
  }
  const one = (await carried($))?.find(({ id }) => id === theme.id)
  const mode = one?.dark ? 'dark' : 'light'
  const colors = one?.[mode]
  if (!one || !colors) throw new Error("Claude Code isn't in the hub any more.")
  const places: Colors = { ...colors, name: `#${JSON.stringify(one.name).slice(1, -1)}`, mode: `#${mode}` }
  const template = await $.fs.read(`${$.plugin.root}/data/theme.json`)
  const made = template.replace(/\{\{(\w+)\}\}/g, (_: string, place: string) => places[place]?.slice(1))
  await $.fs.write(`${await folder($)}/themes/themespace.json`, made)
  await $.store.set('pick', { id: one.id, made, was })
  await set($, OURS)
}

async function every($: any): Promise<All> {
  const said = await ask($, '--json')
  const all = said === false ? await alone($) : (JSON.parse(said) as All)
  if (!all) throw new Error("Claude Code isn't in the hub any more.")
  // The hub doesn't know the themes Claude Code has.
  return withInstalled($, all)
}

async function put($: any, theme: Theme) {
  if (isOwn(theme.id) || (await ask($, theme.id)) === false) return wear($, theme)
  await $.store.delete('pick')
}

const wrong = (error: unknown) => `ThemeSpace: ${(error as Error).message}`

export const register: Register = on => {
  let all: All | undefined
  let find = ''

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
    find = ''
    await $.ui.open({ id: PANE, title: 'ThemeSpace', focus: true, closeOnEscape: true, rows: 22 })
    $.ui.invalidate('ui.render')
    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input } = $.ui.resolve(e)
    if (!all) return <Text dimColor>Type /themespace to see the themes.</Text>
    const { themes, others, light, dark } = all
    const shown = themes.filter(theme => theme.name.toLowerCase().includes(find.toLowerCase()))
    const room = Math.max(3, (e.viewport?.rows ?? 22) - 5)
    const pick = async (theme: Theme | undefined) => {
      if (!theme) return
      await $.ui.close({ id: PANE })
      try {
        await put($, theme)
      } catch (error) {
        $.ui.toast((error as Error).message)
      }
    }
    return (
      <Box flexDirection="column">
        {others.length > 0 && <Text dimColor>Also changes {others.join(', ')}</Text>}
        <Input
          key="find"
          label="Find"
          placeholder="type a name"
          submitLabel="put on the first"
          value={find}
          autoFocus
          onInput={value => {
            find = value
            $.ui.invalidate('ui.render')
          }}
          onSubmit={() => pick(shown[0])}
        />
        {shown.length === 0 && <Text dimColor>No theme by that name</Text>}
        {shown.slice(0, room).map(theme => {
          const colors = theme.dark ?? theme.light ?? {}
          const isOn = theme.id === light || theme.id === dark
          return (
            <Box key={theme.id} gap={1}>
              <Text>
                {SWATCHES.map(name => (
                  <Text color={colors[name]}>{colors[name] ? '██' : '  '}</Text>
                ))}
              </Text>
              <Button key={theme.id} plain label={theme.name} onPress={() => pick(theme)} />
              {theme.note && <Text dimColor>{theme.note}</Text>}
              {isOn && <Text>●</Text>}
            </Box>
          )
        })}
        {shown.length > room && <Text dimColor>{shown.length - room} more. Type to find one.</Text>}
      </Box>
    )
  })
}
