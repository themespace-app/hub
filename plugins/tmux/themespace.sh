#!/bin/sh
# ThemeSpace in tmux. `:themespace` opens a menu of the themes. If the ThemeSpace hub has
# tmux, a pick is for every app in its group. If not, it's for tmux, and nothing else is
# needed. The hub installs this file alone; alone.sh is what works without it.
#   themespace.sh <client> [from] [find]
#   themespace.sh <client> pick <theme>
self=$0
client=$1
alone=$(dirname "$0")/alone.sh
program=$(cat "${XDG_DATA_HOME:-$HOME/.local/share}/themespace/program" 2>/dev/null)

say() { tmux display-message -c "$client" "ThemeSpace: $1"; }
# Asks the hub, or does without: 3 is that it doesn't have tmux, and the others that it's gone.
ask() {
  code=127
  if [ -n "$program" ]; then
    said=$("$program" pick "$@" --app tmux 2>&1)
    code=$?
  fi
  case $code in 3 | 126 | 127) [ -x "$alone" ] && { said=$("$alone" "$@" 2>&1); code=$?; } ;; 0) hub=1 ;; esac
  [ -n "$said" ] || [ "$code" = 0 ] || said="tmux isn't in the hub any more."
  return "$code"
}

if [ "$2" = pick ]; then
  ask "$3" || say "$said"
  # The hub's is on now, and stays.
  [ -n "$hub" ] && [ -x "$alone" ] && "$alone" forget
  exit 0
fi
from=${2:-0}
find=$3
ask --lines || { say "$said"; exit 0; }
all=$said
rows=$(tmux display-message -c "$client" -p '#{client_height}')
# The menu's edge, the two rows around the themes, and the line below.
page=$((rows - 9))
[ "$page" -gt 18 ] && page=18
[ "$page" -lt 3 ] && page=3
# As commands of its own, since a name can hold anything.
menu=$(printf '%s\n' "$all" | VERSION="$(tmux display-message -p '#{version}')" FIND="$find" FROM="$from" PAGE="$page" SELF="$self" CLIENT="$client" awk -F '\t' '
  function quoted(text) { gsub(/["\\$]/, "\\\\&", text); return "\"" text "\"" }
  function plain(text) { gsub(/#/, "##", text); return text }
  BEGIN { find = tolower(ENVIRON["FIND"]); from = ENVIRON["FROM"] + 0; page = ENVIRON["PAGE"] + 0 }
  NR == 1 { light = $1; dark = $2; others = $3; next }
  # In the colors worn now, which come first. An older tmux has only its own.
  NR == 2 && ($1 == light || $1 == dark) && ENVIRON["VERSION"] + 0 >= 3.4 {
    looks = " -s \"bg=" $4 ",fg=" $5 "\" -S \"bg=" $4 ",fg=" $6 "\" -H \"bg=" $6 ",fg=" $4 "\""
  }
  # Not a theme, but the way back.
  $4 == "" { own = $0; next }
  find == "" || index(tolower($2), find) { count++; if (count > from && count <= from + page) row[count] = $0 }
  END {
    title = others == "" ? "ThemeSpace" : "ThemeSpace, also changes " others
    printf "display-menu -c %s -x C -y C%s -T %s", quoted(ENVIRON["CLIENT"]), looks, quoted("#[align=centre] " plain(title) " ")
    again = "run-shell -b '\''\"" ENVIRON["SELF"] "\" \"" ENVIRON["CLIENT"] "\" "
    if (count == 0) printf " %s \"\" \"\"", quoted("-No theme by that name")
    for (i = from + 1; i <= from + page && i <= count; i++) {
      split(row[i], c, "\t")
      on = c[1] == light || c[1] == dark ? "● " : "  "
      look = "#[fg=" c[4] "]██#[fg=" c[5] "]██#[fg=" c[6] "]██#[default] " on plain(c[2])
      printf " %s \"\" %s", quoted(look), quoted(again "pick " c[1] "'\''")
    }
    printf " \"\""
    if (count > from + page) printf " \"More\" m %s", quoted(again (from + page) " \"" ENVIRON["FIND"] "\"'\''")
    if (from > 0) printf " \"Back\" b %s", quoted(again (from > page ? from - page : 0) " \"" ENVIRON["FIND"] "\"'\''")
    printf " \"Find…\" / %s", quoted("command-prompt -p \"Find a theme:\" { run-shell -b '\''\"" ENVIRON["SELF"] "\" \"" ENVIRON["CLIENT"] "\" 0 \"%%%\"'\'' }")
    if (own != "") { split(own, c, "\t"); printf " %s o %s", quoted(plain(c[2])), quoted(again "pick " c[1] "'\''") }
    printf "\n"
  }')
printf '%s\n' "$menu" | tmux source-file -
