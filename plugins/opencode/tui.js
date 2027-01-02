// ThemeSpace in OpenCode. /themespace lists the themes. If the ThemeSpace hub has OpenCode, a
// pick is for every app in its group. If not, it's for OpenCode, and nothing else is needed.
// The hub installs this file alone. alone.js is what works without it.
import { execFile } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const beside = new URL("./alone.js", import.meta.url)
const alone = existsSync(beside) ? await import(beside.href) : undefined

/** The hub's program, if it left its name. */
function program() {
  try {
    const data = process.env.XDG_DATA_HOME || join(homedir(), ".local/share")
    return readFileSync(join(data, "themespace/program"), "utf8").trim()
  } catch {}
}

/** What the hub says, or false if there's none or it doesn't have OpenCode. */
const ask = (...args) =>
  new Promise((done, failed) => {
    const path = program()
    if (!path) return done(false)
    execFile(path, ["pick", "--app", "opencode", ...args], { maxBuffer: 1 << 26 }, (error, out, said) => {
      if (!error) return done(out)
      if (error.code === 3 || error.code === "ENOENT" || error.code === "EACCES") return done(false)
      failed(new Error(said.trim() || error.message))
    })
  })

const gone = () => new Error("OpenCode isn't in the hub any more.")

const COMMUNITY = "Community"
const TABS = ["All", "Favorites", "Mine", "Official", COMMUNITY, "Collections"]
const MODES = ["both", "light", "dark"]
const EMPTY = {
  Favorites: "Press Ctrl+F on a theme, and it's here",
  Mine: "Themes you import or install are here",
  [COMMUNITY]: "Nobody has shared one yet",
}
// Rows that aren't themes. No ID has a colon.
const INSIDE = "in:"
const NOTE = "note:"

async function every() {
  const said = await ask("--json")
  if (said === false && !alone) throw gone()
  const all = said === false ? alone.every() : JSON.parse(said)
  // The hub doesn't know the themes OpenCode has.
  const { themes, ...rest } = alone ? alone.withInstalled(all) : all
  const first = ({ id, mine }) => (id === rest.light || id === rest.dark ? 3 : rest.favorites?.includes(id) ? 2 : mine ? 1 : 0)
  return { ...rest, themes: themes.sort((a, b) => first(b) - first(a)) }
}

async function pick(theme, mode) {
  if (alone?.isOwn(theme.id)) return alone.wearOwn(theme.id)
  const said = await ask(theme.id, "--mode", mode)
  if (said !== false) return alone?.leave()
  if (!alone) throw gone()
  alone.wear(theme, mode)
}

/** What people publish. Official has ThemeSpace's own. */
async function online(words) {
  const said = await ask("--online", "--json", "--", words)
  if (said === false && !alone) throw gone()
  const found = said === false ? await alone.look(words) : JSON.parse(said).themes
  return found.filter((theme) => !theme.official && !alone?.isCarried(theme.id))
}

async function bring(text) {
  const said = await ask("--import", "--json", "--", text)
  if (said === false && !alone) throw gone()
  return said === false ? alone.bring(text) : JSON.parse(said).themes
}

async function star(theme, isStarred) {
  if ((await ask("--star", "--", theme.id)) !== false) return
  if (!alone) throw gone()
  alone.star(theme, isStarred)
}

export default {
  id: "themespace",
  setup(context) {
    const { dialog, toast } = context.ui
    const wrong = (error) => toast.show({ title: "ThemeSpace", message: error.message, variant: "error" })
    // The dialog draws again when this changes, and keeps what someone typed.
    const [drawn, draw] = context.storage.memory("drawn", { initial: { times: 0 } })
    const again = () => draw((state) => void state.times++)

    async function open() {
      let all = await every()
      let tab = "All"
      let mode = "both"
      let inside
      let words = ""
      /** What was found in Community: `words`, and then `themes` or what went `wrong`. */
      let found = {}
      let timer
      let isOpen = true
      /** The row the list goes to. */
      let target
      let going

      /** The tabs there are. An older hub has less. */
      const names = () => {
        const has = { Favorites: all.favorites, [COMMUNITY]: all.favorites, Official: all.themes.some((theme) => "official" in theme), Collections: all.collections }
        return TABS.filter((name) => !(name in has) || has[name])
      }
      const isNames = () => tab === "Collections" && !inside
      const isOn = ({ id }) => id === all.light || id === all.dark
      const themes = () => {
        if (tab === COMMUNITY) return (found.themes ?? []).map((theme) => all.themes.find(({ id }) => id === theme.id) ?? theme)
        if (inside) return all.themes.filter(({ id }) => inside.themes.includes(id))
        const is = { Favorites: ({ id }) => all.favorites.includes(id), Mine: ({ mine }) => mine, Official: ({ official }) => official }[tab]
        return is ? all.themes.filter(is) : all.themes
      }
      const row = (theme) => {
        const on = ["light", "dark"].filter((half) => all[half] === theme.id)
        const only = theme.light && theme.dark ? undefined : theme.light ? "Only light" : theme.dark ? "Only dark" : undefined
        const note = on.length === 2 ? "On" : on.length ? `On in ${on[0]} mode` : (theme.note ?? only)
        const isStarred = all.favorites?.includes(theme.id)
        // A name can be anyone's.
        const name = theme.name.replace(/\p{C}/gu, "")
        return { title: `${on.length ? "●" : " "} ${name}`, value: theme.id, footer: [note, isStarred ? "★" : " "].filter(Boolean).join("  ") }
      }
      const fits = (name) => tab === COMMUNITY || name.toLowerCase().includes(words.toLowerCase())
      /** What the tab has, and how much of it there is. */
      const list = () => {
        if (isNames()) {
          const shown = all.collections.filter(({ name }) => fits(name))
          return { total: all.collections.length, shown: shown.map(({ name, themes }) => ({ title: `  ${name}`, value: INSIDE + name, footer: String(themes.length) })) }
        }
        const has = themes()
        const shown = has.filter((theme) => fits(theme.name) && (mode === "both" || theme[mode])).map(row)
        return { total: has.length, shown }
      }
      const rows = () => {
        const { shown, total } = list()
        const note = (title, value = "") => [{ title: `  ${title}`, value: NOTE + value }]
        if (tab === COMMUNITY && found.wrong) return note(`${found.wrong}. Press Enter to try again`, "again")
        if (tab === COMMUNITY && !found.themes) return note("Looking on ThemeSpace…")
        if (tab === "All") {
          // OpenCode doesn't say which it came with, but has a list of its own.
          const more = []
          if (alone) more.push({ title: "  OpenCode's built-in themes…", value: "built-in" })
          if (alone?.kept()) more.push({ title: "  My own settings", value: alone.MINE })
          shown.push(...more.filter(({ title }) => fits(title)))
        }
        if (shown.length) return shown
        if (mode !== "both" && total) return note(`None here are for ${mode}`)
        return note(words ? (tab === COMMUNITY ? "Nobody shared a theme by that name" : "No theme by that name") : (EMPTY[tab] ?? "Nothing here"))
      }
      const title = () => {
        const { shown, total } = list()
        const count = tab === COMMUNITY && !found.themes ? "" : shown.length === total ? `   ${total}` : `   ${shown.length} of ${total}`
        return names()
          .map((name) => (name === tab ? `[${inside ? inside.name : name}]` : ` ${name} `))
          .join("")
          .concat(count)
      }

      /** Asks ThemeSpace once someone stops typing, or stays in the tab, unless it just said. */
      function seek() {
        if (tab !== COMMUNITY) {
          clearTimeout(timer)
          // Someone only went past.
          if (!found.isSent) found = {}
          return
        }
        if (found.words === words && !found.wrong) return
        clearTimeout(timer)
        const asked = (found = { words })
        const run = async () => {
          asked.isSent = true
          try {
            asked.themes = await online(asked.words)
          } catch (error) {
            asked.wrong = error.message
          }
          if (found === asked) top()
        }
        timer = setTimeout(run, 400)
      }
      function top() {
        goTo(rows()[0].value)
      }
      /** OpenCode marks where it was sent, which isn't what's worn, so that's only for a moment. */
      function goTo(value, time = 20) {
        target = value
        again()
        clearTimeout(going)
        going = setTimeout(() => {
          target = undefined
          again()
        }, time)
      }
      function go(by) {
        const tabs = names()
        tab = tabs[(tabs.indexOf(tab) + by + tabs.length) % tabs.length]
        inside = undefined
        seek()
        top()
      }
      const themeOf = (id) => all.themes.find((theme) => theme.id === id) ?? found.themes?.find((theme) => theme.id === id)
      async function toggle(id) {
        const theme = themeOf(id)
        if (!theme || alone?.isOwn(id)) return
        const isStarred = !all.favorites.includes(id)
        await star(theme, isStarred)
        all.favorites = isStarred ? [id, ...all.favorites] : all.favorites.filter((one) => one !== id)
        // It stays where it is in the list for now.
        if (!all.themes.includes(theme)) all.themes.push(theme)
        again()
      }
      async function ask_() {
        isOpen = false
        const text = await dialog.prompt({ title: "Import a theme", placeholder: "A theme's code or link" })
        if (text?.trim()) {
          toast.show({ title: "ThemeSpace", message: "Looking on ThemeSpace…", variant: "info" })
          try {
            const got = await bring(text.trim())
            all = await every()
            const { id } = got.at(-1)
            // What comes with ThemeSpace isn't in Mine.
            tab = all.themes.some((theme) => theme.id === id && theme.official) ? "Official" : "Mine"
            inside = undefined
            mode = "both"
            return show(id)
          } catch (error) {
            wrong(error)
          }
        }
        return show()
      }

      const key = (bind, title, run) => ({ bind, title, selection: "none", onTrigger: () => void run() })
      const actions = () =>
        [
          key("tab", "next", () => go(1)),
          key("shift+tab", "previous", () => go(-1)),
          all.favorites && !isNames() && { bind: "ctrl+f", title: "favorite", onTrigger: (id) => void toggle(id).catch(wrong) },
          all.favorites && key("ctrl+o", "import", () => ask_().catch(wrong)),
          all.alone && tab === "Mine" && {
            bind: "ctrl+x",
            title: "remove",
            onTrigger(id) {
              const theme = themeOf(id)
              if (!theme?.mine || alone.isOwn(id)) return
              try {
                alone.remove(theme)
              } catch (error) {
                return wrong(error)
              }
              theme.mine = false
              again()
            },
          },
          !isNames() && key("ctrl+l", mode === "both" ? "light and dark" : `only ${mode}`, () => {
            mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length]
            top()
          }),
        ].filter(Boolean)

      async function show(at) {
        isOpen = true
        words = ""
        seek()
        const picking = dialog.select({
          get title() {
            return drawn.times, title()
          },
          placeholder: all.others.length ? `Find a theme, also for ${all.others.join(", ")}` : "Find a theme",
          get current() {
            return drawn.times, target
          },
          get options() {
            return drawn.times, rows()
          },
          search(text) {
            if (text.trim() !== words) {
              words = text.trim()
              seek()
              // The title has how many there are.
              queueMicrotask(again)
            }
            return rows()
          },
          get actions() {
            return drawn.times, actions()
          },
        })
        dialog.set({ size: "large" })
        // OpenCode opens it one row down if this is over before it's drawn.
        goTo(at ?? rows()[0].value, 300)
        const picked = await picking
        // Another dialog took its place.
        if (!isOpen) return
        if (picked === undefined) {
          // A step back: the search, the collection, and then it's closed.
          if (!words && !inside) return clearTimeout(timer)
          if (words) return show()
          const at = INSIDE + inside.name
          inside = undefined
          return show(at)
        }
        if (picked.startsWith(INSIDE)) {
          inside = all.collections.find(({ name }) => INSIDE + name === picked)
          return show()
        }
        if (picked.startsWith(NOTE)) return show()
        clearTimeout(timer)
        if (picked === "built-in") context.keymap.dispatch("theme.switch")
        else await pick(themeOf(picked) ?? { id: picked }, mode)
      }
      await show()
    }
    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "themespace.open",
          title: "ThemeSpace: pick a theme",
          group: "ThemeSpace",
          palette: true,
          slash: { name: "themespace" },
          run: () => open().catch(wrong),
        },
      ],
    }))
  },
}
