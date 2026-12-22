#!/bin/bash
# Renders the brand images from their HTML sources with headless Chrome, so
# they use the same web fonts as the site:
#   brand/og-image.html          -> og-image.png          (1200x630)
#   brand/apple-touch-icon.html  -> apple-touch-icon.png  (180x180)
#   brand/app-icon.html          -> the iPhone app's icon (1024x1024), three looks
# Name one ("app-icon", say) to render only that.
#
# Headless Chrome often stays alive after writing the screenshot, so each
# render runs in the background and is killed once the PNG has landed. The
# sources are served rather than opened as files, or /fonts wouldn't be found.
# After re-rendering og-image.png, bump the ?v= on the og:image and
# twitter:image tags in every page so social sites refetch it.
set -euo pipefail
cd "$(dirname "$0")/.."

CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

PORT="${PORT:-8791}"
python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
server=$!
sleep 1
trap 'kill "$server" 2>/dev/null || true' EXIT

render() {
  local src="$1" out="$2" size="$3"
  local profile tmp pid
  profile="$(mktemp -d)"
  tmp="$(mktemp -d)/shot.png"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --user-data-dir="$profile" --window-size="$size" --virtual-time-budget=8000 \
    --screenshot="$tmp" "http://127.0.0.1:$PORT/$src" >/dev/null 2>&1 &
  pid=$!
  for _ in $(seq 1 60); do
    [ -s "$tmp" ] && break
    sleep 1
  done
  sleep 1
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  rm -rf "$profile"
  if [ ! -s "$tmp" ]; then
    echo "Failed to render $src" >&2
    exit 1
  fi
  mv "$tmp" "$out"
  echo "Rendered $out ($(sips -g pixelWidth -g pixelHeight "$out" | awk '/pixel/ {printf "%s ", $2}'))"
}

only="${1:-}"
wants() { [ -z "$only" ] || [ "$only" = "$1" ]; }

if wants og-image; then render brand/og-image.html og-image.png 1200,630; fi
if wants apple-touch-icon; then render brand/apple-touch-icon.html apple-touch-icon.png 180,180; fi
if wants app-icon; then
  icons=ios/Movi/Assets.xcassets/AppIcon.appiconset
  render brand/app-icon.html $icons/light.png 1024,1024
  render "brand/app-icon.html?dark" $icons/dark.png 1024,1024
  render "brand/app-icon.html?tinted" $icons/tinted.png 1024,1024
fi
