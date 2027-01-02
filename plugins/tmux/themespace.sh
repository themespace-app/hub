#!/bin/sh
# ThemeSpace in tmux. `:themespace` opens a menu of the themes. If the ThemeSpace hub has
# tmux, a pick is for every app in its group. If not, it's for tmux, and nothing else is
# needed. The hub installs this file alone; alone.sh is what works without it.
#   themespace.sh <client> [back]                the tabs
#   themespace.sh <client> list <place> [from]   a tab by its number, or a collection: c and its number
#   themespace.sh <client> more <place> <from>   the same, without asking ThemeSpace again
#   themespace.sh <client> pick <theme>
#   themespace.sh <client> star <theme>
#   themespace.sh <client> remove <theme>
#   themespace.sh <client> import
# What someone types never goes through a command: tmux keeps it, and this asks tmux for it.
self=$0
client=$1
does=$2
place=$3
from=${4:-0}
alone=$(dirname "$0")/alone.sh
program=$(cat "${XDG_DATA_HOME:-$HOME/.local/share}/themespace/program" 2>/dev/null)
state=${XDG_STATE_HOME:-$HOME/.local/state}/themespace
# What came from online, for the next pages of it. Its first line says how it went.
answer=$state/tmux-answer

# tmux would run what's in `#()`.
say() { tmux display-message -c "$client" ${2:+-d "$2"} "ThemeSpace: $(printf '%s' "$1" | tr '\n' ' ' | sed 's/#/##/g; s/%/%%/g')"; }
typed_in() { tmux show -gqv "$1" | tr -d '\000-\037\177'; }
# Asks the hub, or does without: 3 is that it doesn't have tmux, and the others that it's gone.
# What someone typed is in $typed, and comes after `--`, so it's never read as an option.
unset typed
ask() {
  code=127
  if [ -n "$program" ]; then
    said=$("$program" pick "$@" --app tmux ${typed+-- "$typed"} 2>&1)
    code=$?
  fi
  case $code in 3 | 126 | 127) [ -x "$alone" ] && { said=$("$alone" "$@" ${typed+-- "$typed"} 2>&1); code=$?; } ;; 0) hub=1 ;; esac
  [ -n "$said" ] || [ "$code" = 0 ] || said="tmux isn't in the hub any more."
  return "$code"
}

find=
case $does in
  pick)
    ask "$place" || say "$said"
    # The hub's is on now, and stays.
    [ -n "$hub" ] && [ -x "$alone" ] && "$alone" forget
    exit 0
    ;;
  star) ask --star "$place" || { say "$said"; exit 0; } ;;
  remove) "$alone" --remove "$place" ;;
  import)
    typed=$(typed_in @themespace-codes)
    [ -n "$typed" ] || exit 0
    say "Looking on ThemeSpace…" 15000
    ask --import --lines || { say "$said"; exit 0; }
    unset typed
    # What comes with ThemeSpace isn't in Mine.
    place=3
    case $(printf '%s\n' "$said" | tail -n 1 | cut -f 7) in *o*) place=4 ;; esac
    does=list
    tmux set -gu @themespace-words
    ;;
  # A search is for the other tabs too.
  list | more | back) find=$(typed_in @themespace-words) ;;
  *) tmux set -gu @themespace-words ;;
esac

if [ "$does" = list ] && [ "$place" = 5 ]; then
  say "Looking on ThemeSpace…" 15000
  typed=$find
  ask --online --lines
  unset typed
  mkdir -p "$state" && printf '%s\n%s\n' "$code" "$said" >"$answer"
fi
hub=
ask --lines || { say "$said"; exit 0; }
all=$said
case $does in list | more) ;; *) place= ;; esac
# A hub from before the tabs has only the list.
printf '%s\n' "$all" | awk -F '\t' '{ exit NF < 4 }' || place=${place:-1} old=1

set --
[ "$place" != 5 ] || set -- "$answer"
size=$(tmux display-message -c "$client" -p '#{client_height} #{client_width}')
# As commands of its own, since a name can hold anything.
menu=$(printf '%s\n' "$all" | LC_ALL=C VERSION="$(tmux display-message -p '#{version}')" OLD="$old" HUB="$hub" PLACE="$place" FIND="$find" FROM="$from" HEIGHT="${size% *}" WIDTH="${size#* }" SELF="$self" CLIENT="$client" awk -F '\t' '
  function quoted(text) { gsub(/["\\$]/, "\\\\&", text); return "\"" text "\"" }
  function plain(text) { gsub(/#/, "##", text); return text }
  # A letter can be several bytes.
  function short(text, most,   i, count) {
    for (i = 1; i <= length(text); i++) if (substr(text, i, 1) !~ /[\200-\277]/ && ++count > most) return substr(text, 1, i - 1) "…"
    return text
  }
  function again(what) { return "run-shell -b '\''\"" ENVIRON["SELF"] "\" \"" ENVIRON["CLIENT"] "\" " what "'\''" }
  # Keeps what is typed, and then runs this. tmux puts a backslash before what would end the text,
  # and takes it out again if the command is a text too.
  function prompt(text, option, what) { return "command-prompt -p \"" text "\" " quoted("set -g " option " \"%%%\" ; " again(what)) }
  function item(text, key, runs) { items = items " " quoted(text) " " quoted(key) " " quoted(runs); above++ }
  function line() { items = items " \"\""; above++ }
  # tmux counts these as letters, and marks what it thinks is too long for a narrow window.
  function swatch(i) { return "#[bg=" color[i] "]  " (ENVIRON["WIDTH"] < 100 ? "" : "#[bg=" front[i] "]  ") "#[bg=" accent[i] "]  #[default] " }
  function add(text, runs) { rows++; if (rows > from && rows <= from + page) { row[rows] = text; run[rows] = runs } }
  function inside(i, one) { return index("|" holds[i] "|", "|" one "|") }
  function belongs(i) {
    if (find != "" && place != 5 && !index(tolower(name[i]), tolower(find))) return 0
    return place == 1 || place == 2 && what[i] ~ /f/ || place == 3 && what[i] ~ /m/ || place == 4 && what[i] ~ /o/ || open != "" && inside(i, open)
  }
  BEGIN {
    place = ENVIRON["PLACE"]; find = ENVIRON["FIND"]; from = ENVIRON["FROM"] + 0
    # The edge, the rows around the themes, and the line below.
    page = ENVIRON["HEIGHT"] - 12
    if (page > 18) page = 18
    if (page < 3) page = 3
    # tmux shows no menu that is wider than it is.
    most = ENVIRON["WIDTH"] - 20
    if (most > 60) most = 60
    if (most < 10) most = 10
    split("All|Favorites|Mine|Official|Community|Collections", tab, "|")
    new = ENVIRON["VERSION"] + 0 >= 3.4
  }
  FNR == NR && FNR == 1 {
    light = $1; dark = $2; others = $3; collections = split($4, collection, "|")
    if (place ~ /^c/) open = collection[substr(place, 2) + 0]
    next
  }
  FNR != NR && FNR == 1 { failed = $0 != "0"; next }
  failed { why = why $0 " "; next }
  FNR != NR && FNR == 2 { next }
  # Not a theme, but the way back.
  $1 == "own" { own = $2; next }
  # Names come from people, and IDs go in commands.
  $1 !~ /^[A-Za-z0-9][A-Za-z0-9-]*$/ || $4 !~ /^#[0-9A-Fa-f]+$/ || $5 !~ /^#[0-9A-Fa-f]+$/ || $6 !~ /^#[0-9A-Fa-f]+$/ { next }
  # What is starred is only sure in the first list. Official has what comes with ThemeSpace.
  FNR != NR && $7 ~ /o/ { next }
  FNR != NR && ($1 in known) { shown[++found] = known[$1]; next }
  $1 in known { next }
  {
    known[$1] = ++count
    id[count] = $1; name[count] = short($2, most); color[count] = $4; front[count] = $5; accent[count] = $6; what[count] = $7; holds[count] = $8
    if (FNR != NR) { what[count] = ""; shown[++found] = count; next }
    ours = count
    if ($1 == light || $1 == dark) { worn[count] = 1; if (!wears) wears = count }
  }
  END {
    # In the colors worn now. An older tmux has only its own.
    if (wears && new) looks = " -s \"bg=" color[wears] ",fg=" front[wears] "\" -S \"bg=" color[wears] ",fg=" accent[wears] "\" -H \"bg=" accent[wears] ",fg=" color[wears] "\""
    also = others == "" ? "" : ", also changes " short(others, most)
    if (place == "") {
      title = plain((find == "" ? "ThemeSpace" : "“" short(find, 20) "”") also)
      for (i = 1; i <= (collections ? 6 : 5); i++) {
        size = 0
        place = i
        for (j = 1; j <= ours; j++) size += belongs(j)
        item("  " tab[i] (i == 5 ? "" : "  #[dim]" (i == 6 ? collections : size) "#[default]"), i, again("list " i))
      }
      line()
      item("  Import…", "i", prompt("Import a theme\\047s code or link:", "@themespace-codes", "import"))
      if (wears) item(plain(what[wears] ~ /f/ ? "★ Take " name[wears] " out of Favorites" : "☆ Add " name[wears] " to Favorites"), "f", again("star " id[wears]))
      if (wears && what[wears] ~ /m/ && ENVIRON["HUB"] == "") item(plain("  Remove " name[wears] " from Mine"), "x", again("remove " id[wears]))
      above = 0
    } else {
      if (place == 5) { if (!failed) for (i = 1; i <= found; i++) pick[++picks] = shown[i] }
      # What is worn, favorites, their own, and the rest.
      else if (place != 6) for (p = 0; p < 4; p++) for (i = 1; i <= ours; i++) if (belongs(i) && p == (worn[i] ? 0 : what[i] ~ /f/ ? 1 : what[i] ~ /m/ ? 2 : 3)) pick[++picks] = i
      for (i = 1; i <= picks; i++) { j = pick[i]; add(swatch(j) (worn[j] ? "● " : "  ") plain(name[j]) (what[j] ~ /f/ ? " ★" : ""), again("pick " id[j])) }
      if (place == 6) for (i = 1; i <= collections; i++) {
        size = 0
        for (j = 1; j <= ours; j++) size += inside(j, collection[i]) > 0
        add("  " plain(collection[i]) "  #[dim]" size "#[default]", again("list c" i))
      }
      if (ENVIRON["OLD"] != "") title = plain("ThemeSpace" also)
      else {
        title = "#[reverse] " (open != "" ? plain(open) : tab[place]) " #[noreverse] " (failed ? "" : place == 6 ? collections : rows + 0 " of " (place == 5 ? found + 0 : ours)) plain((find != "" && place != 6 ? " for “" short(find, 20) "”" : "") also)
        item("‹ " (open != "" ? "Collections" : "Tabs"), "b", again(open != "" ? "list 6" : "back"))
      }
      if (place != 6) item("Find…", "/", prompt(place == 5 ? "Find on ThemeSpace:" : "Find a theme:", "@themespace-words", "list " place))
      if (find != "" && place != 6) item("Show all", "a", "set -gu @themespace-words ; " again("list " place))
      line()
      start = above
      if (failed) { item("-" plain(short(why, most)), "", ""); item("Try again", "t", again("list 5")) }
      else if (!rows) item("-" (find != "" ? "No theme by that name" : place == 2 ? "Wear a theme, and add it from the first menu" : place == 3 ? "Themes you import are here" : "None here"), "", "")
      for (i = from + 1; i <= from + page && i <= rows; i++) item(row[i], "", run[i])
      if (rows > from + page || from > 0 || own != "" && place == 1) line()
      if (rows > from + page) item("More", "m", again("more " place " " (from + page)))
      if (from > 0) item("Previous", "p", again("more " place " " (from > page ? from - page : 0)))
      if (own != "" && place == 1) item(plain(own), "o", again("pick own"))
    }
    printf "display-menu -c %s -x C -y C%s%s -T %s%s\n", quoted(ENVIRON["CLIENT"]), looks, new ? " -C " start + 0 : "", quoted("#[align=centre] " title " "), items
  }' - "$@")
printf '%s\n' "$menu" | tmux source-file -
