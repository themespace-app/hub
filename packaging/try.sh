#!/usr/bin/env bash
# Tries an installed hub with the real apps of a computer, and asks those apps whether they
# see the theme. Only for a computer nobody uses, like GitHub's: it changes their settings.
#   packaging/try.sh <the installed themespace> <where pictures go>
set -euo pipefail
[ -n "${GITHUB_ACTIONS:-}" ] || { echo "This is for GitHub's computers."; exit 1; }
hub=$1 pictures=$2
theme=tokyo-night
failed=()

has() { command -v "$1" > /dev/null; }
# What the app itself says has to match, or not, once it's taken back.
says() {
  local want=$1 name=$2 pattern=$3 out
  shift 3
  out=$("$@" 2>&1 < /dev/null || true)
  if grep -qiE "$pattern" <<< "$out"; then is=yes; else is=no; fi
  echo "  $name: $is, should be $want"
  if [ "$is" != "$want" ]; then failed+=("$name"); head -20 <<< "$out"; fi
}
ask_apps() {
  if has bat; then says "$1" "bat" "$theme" bat --list-themes --color=never; fi
  if has lazygit; then says "$1" "lazygit" "lightTheme" cat "$(lazygit --print-config-dir | tr -d '\r')/config.yml"; fi
  if has starship; then says "$1" "starship" "tokyo_night" starship print-config palette; fi
  if has k9s; then says "$1" "k9s" "themespace" cat "$(k9s info | tr -d '\r' | sed $'s/\x1b\\[[0-9;]*m//g' | sed -n 's/^Config: *//p')"; fi
  if has code; then says "$1" "VS Code" "themespace|$theme" code --list-extensions; fi
}

"$hub" --version
"$hub" apps
"$hub" apply "$theme" --all --yes
ask_apps yes
"$hub" undo --yes
ask_apps no

mkdir -p "$pictures"
if [ "$(uname)" = Darwin ]; then
  open -a "ThemeSpace Hub"
  sleep 12
  screencapture -x "$pictures/mac.png"
  pgrep -fl "themespace" || failed+=("the window")
else
  powershell -NoProfile -Command "(New-Object -ComObject Shell.Application).MinimizeAll()"
  "$(dirname "$hub")/themespace-hub.exe" 2> "$pictures/said.txt" &
  sleep 12
  powershell -NoProfile -Command "
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    \$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    \$p = New-Object System.Drawing.Bitmap \$b.Width, \$b.Height
    [System.Drawing.Graphics]::FromImage(\$p).CopyFromScreen(\$b.Location, [System.Drawing.Point]::Empty, \$b.Size)
    \$p.Save('$(cygpath -w "$pictures")\\windows.png')"
  cat "$pictures/said.txt"
  tasklist | grep -i themespace || failed+=("the window")
fi

if [ ${#failed[@]} -gt 0 ]; then
  printf 'Wrong: %s\n' "${failed[@]}"
  exit 1
fi
