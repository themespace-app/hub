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

async function every() {
  const said = await ask("--json")
  if (said === false && !alone) throw new Error("OpenCode isn't in the hub any more.")
  const all = said === false ? alone.every() : JSON.parse(said)
  // The hub doesn't know the themes OpenCode has.
  return alone ? alone.withInstalled(all) : all
}

async function pick(id, mode) {
  if (alone?.isOwn(id)) return alone.wearOwn(id)
  const said = await ask(id, "--mode", mode)
  if (said !== false) return alone?.leave()
  if (!alone) throw new Error("OpenCode isn't in the hub any more.")
  alone.wear(id, mode)
}

export default {
  id: "themespace",
  setup(context) {
    const { dialog, toast } = context.ui
    const wrong = (error) => toast.show({ title: "ThemeSpace", message: error.message, variant: "error" })
    async function open() {
      const all = await every()
      const options = all.themes.map((theme) => {
        const on = ["light", "dark"].filter((half) => all[half] === theme.id)
        const only = theme.light && theme.dark ? undefined : theme.light ? "Only light" : "Only dark"
        const note = on.length === 2 ? "On" : on.length ? `On in ${on[0]} mode` : (theme.note ?? only)
        return { title: theme.name, value: theme.id, footer: note }
      })
      // OpenCode doesn't say which it came with, but has a list of its own.
      if (alone) options.push({ title: "OpenCode's built-in themes…", value: "built-in" })
      if (alone?.kept()) options.push({ title: "My own settings", value: alone.MINE })
      const others = all.others.length ? `, also for ${all.others.join(", ")}` : ""
      const picked = await dialog.select({
        title: `ThemeSpace${others}`,
        placeholder: "Find a theme",
        current: all.dark ?? all.light ?? undefined,
        options,
        actions: ["light", "dark"].map((half) => ({
          bind: half === "light" ? "ctrl+l" : "ctrl+d",
          title: `Only ${half}`,
          onTrigger(id) {
            const theme = all.themes.find((theme) => theme.id === id)
            if (!theme?.[half]) return
            dialog.clear()
            pick(id, half).catch(wrong)
          },
        })),
      })
      if (picked === "built-in") context.keymap.dispatch("theme.switch")
      else if (picked) await pick(picked, "both")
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
