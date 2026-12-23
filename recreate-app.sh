#!/usr/bin/env bash
# Turns ALL_APP_CODE.txt back into the folders and files of the app.
#
#   bash recreate-app.sh                          write into this folder, keep files that exist
#   bash recreate-app.sh -f                       also replace files that exist (use this for an update)
#   bash recreate-app.sh -f --prune               also delete files that are no longer part of the app
#   bash recreate-app.sh ALL_APP_CODE.txt folder  read this file, write into this folder
#
# How ALL_APP_CODE.txt looks: a line with only a path, such as /server/app.js, then the text of
# that file, then an empty line, then the next path. .env and data/ are never touched.
set -euo pipefail

force=0
prune=0
names=()
for word in "$@"; do
  case "$word" in
    -f | --force) force=1 ;;
    --prune) prune=1 ;;
    *) names+=("$word") ;;
  esac
done
input="${names[0]:-ALL_APP_CODE.txt}"
target="${names[1]:-.}"

if [ ! -f "$input" ]; then
  echo "ERROR: file not found: $input" >&2
  exit 1
fi
mkdir -p "$target"
target="$(cd "$target" && pwd)"
written="$(mktemp)"
removed="$(mktemp)"
trap 'rm -f "$written" "$removed"' EXIT

awk -v target="$target" -v force="$force" -v written="$written" -v removed="$removed" '
# A path line has no spaces, starts with one "/", and ends in a file name.
function is_path(line,    parts, count, name) {
  if (line !~ /^\/[A-Za-z0-9_.][A-Za-z0-9_.@+\/-]*$/ || line ~ /\.\./) return 0
  count = split(line, parts, "/")
  name = parts[count]
  return name ~ /\./ || name == "Dockerfile"
}
function quoted(text) { gsub(/\047/, "\047\\\047\047", text); return "\047" text "\047" }
function start_file(path,    folder, probe) {
  if (out != "") close(out)
  out = ""
  listing = (path == "/_REMOVED.txt")
  if (listing) return
  if (!force && (getline probe < (target path)) >= 0) { close(target path); kept++; return }
  folder = target path
  sub(/\/[^\/]*$/, "", folder)
  system("mkdir -p " quoted(folder))
  out = target path
  printf "" > out
  print path >> written
  made++
}
{ sub(/\r$/, "") }
# An empty line is held back: it may be the one between two files.
$0 == "" { if (held && out != "") print "" >> out; held = 1; next }
(!started || held) && is_path($0) && !listing { started = 1; held = 0; start_file($0); next }
listing { print $0 >> removed; held = 0; next }
{ if (held && out != "") print "" >> out; held = 0; if (out != "") print $0 >> out }
END {
  printf "Written: %d files.", made
  if (kept) printf " Kept as they were: %d files (use -f to replace them).", kept
  print ""
}
' "$input"

while IFS= read -r path; do
  [ -f "$target$path" ] || continue
  case "$path" in /.env | /data/* | *..*) continue ;; esac
  if [ "$prune" = 1 ]; then
    rm -f "$target$path"
    echo "Deleted: $path"
  else
    echo "No longer part of the app (add --prune to delete it): $path"
  fi
done < "$removed"

echo "Folder: $target"
if [ -s "$written" ]; then
  echo
  echo "Next:"
  [ -f "$target/.env" ] || echo "  cp .env.example .env     then fill it in"
  echo "  npm ci"
  echo "  npm run build"
  echo "  npm start"
fi
