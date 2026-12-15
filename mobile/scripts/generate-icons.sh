#!/usr/bin/env bash
set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$script_dir/../.." && pwd)
source="$root/frontend/public/icon-512.png"
resources="$script_dir/../android/app/src/main/res"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

if ! command -v convert >/dev/null; then
  echo 'ImageMagick 6/7 (convert) is required to regenerate icons.' >&2
  exit 1
fi

# Remove only the connected near-black background; preserve dark artwork details.
convert "$source" -alpha on -fuzz 3% -fill none -draw 'matte 0,0 floodfill' -trim +repage "$tmp/art.png"
# 64 of 108 dp fits inside Android's 66 dp adaptive-icon safe circle (with padding).
convert "$tmp/art.png" -filter Lanczos -resize 640x640 -background none -gravity center -extent 1080x1080 -strip "$tmp/foreground.png"
convert "$tmp/art.png" -filter Lanczos -resize 400x400 -background '#000000' -gravity center -extent 512x512 -alpha remove -alpha off -strip "$tmp/legacy.png"
convert "$tmp/art.png" -filter Lanczos -resize 376x376 -background '#000000' -gravity center -extent 512x512 -alpha remove -alpha off -strip "$tmp/round.png"

for spec in 'mdpi 48 108' 'hdpi 72 162' 'xhdpi 96 216' 'xxhdpi 144 324' 'xxxhdpi 192 432'; do
  read -r density size foreground <<< "$spec"
  mkdir -p "$resources/mipmap-$density"
  convert "$tmp/legacy.png" -filter Lanczos -resize "${size}x${size}" -strip "PNG32:$resources/mipmap-$density/ic_launcher.png"
  convert "$tmp/round.png" -filter Lanczos -resize "${size}x${size}" -strip "PNG32:$resources/mipmap-$density/ic_launcher_round.png"
  convert "$tmp/foreground.png" -filter Lanczos -resize "${foreground}x${foreground}" -strip "PNG32:$resources/mipmap-$density/ic_launcher_foreground.png"
done
