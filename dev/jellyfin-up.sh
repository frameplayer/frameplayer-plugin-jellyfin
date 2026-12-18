#!/usr/bin/env bash
# A throwaway Jellyfin server for developing the plugin against the real thing.
#
#   dev/jellyfin-up.sh          start it (http://127.0.0.1:8096, user "demo", password "demo")
#   dev/jellyfin-up.sh down     stop it and delete everything it kept
#
# Needs Docker and ffmpeg. The library is generated: test patterns named after public-domain titles, so the
# server finds real posters and descriptions for them. Everything lives in dev/.jellyfin, which git ignores.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$HERE/.jellyfin"
NAME="frameplayer-jellyfin-dev"
PORT="${JF_PORT:-8096}"
BASE="http://127.0.0.1:$PORT"
USER_NAME="${JF_USER:-demo}"
USER_PASS="${JF_PASS:-demo}"
AUTH='MediaBrowser Client="dev-setup", Device="script", DeviceId="dev-setup", Version="1"'

if [[ "${1:-}" == "down" ]]; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  rm -rf "$ROOT"
  echo "removed"
  exit 0
fi

mkdir -p "$ROOT/config" "$ROOT/cache" "$ROOT/media/movies" "$ROOT/media/shows"

# clip <file> <seconds> <size> <video codec> <label>: a test pattern with two soundtracks, subtitles inside, chapters.
clip() {
  local out="$1" secs="$2" size="$3" codec="$4" label="$5"
  [[ -f "$out" ]] && return
  mkdir -p "$(dirname "$out")"
  local meta sub
  meta="$(mktemp)"; sub="$(mktemp).srt"
  {
    echo ";FFMETADATA1"
    local third=$((secs * 1000 / 3))
    for i in 0 1 2; do
      printf '[CHAPTER]\nTIMEBASE=1/1000\nSTART=%d\nEND=%d\ntitle=Part %d\n' $((i * third)) $(((i + 1) * third)) $((i + 1))
    done
  } >"$meta"
  : >"$sub"
  for i in $(seq 0 $((secs / 10 - 1))); do
    printf '%d\n00:%02d:%02d,000 --> 00:%02d:%02d,000\n%s: line %d\n\n' $((i + 1)) $((i * 10 / 60)) $((i * 10 % 60)) $(((i * 10 + 8) / 60)) $(((i * 10 + 8) % 60)) "$label" $((i + 1)) >>"$sub"
  done
  ffmpeg -loglevel error -y \
    -f lavfi -i "testsrc2=size=$size:rate=24:duration=$secs" \
    -f lavfi -i "sine=frequency=440:duration=$secs" \
    -f lavfi -i "sine=frequency=660:duration=$secs" \
    -i "$sub" -i "$meta" \
    -map 0:v -map 1:a -map 2:a -map 3:s -map_metadata 4 \
    -c:v "$codec" -preset ultrafast -pix_fmt yuv420p -g 48 -c:a aac -b:a 96k -c:s srt \
    -metadata:s:a:0 language=eng -metadata:s:a:0 title="English" \
    -metadata:s:a:1 language=rus -metadata:s:a:1 title="Russian" \
    -metadata:s:s:0 language=eng \
    "$out"
  rm -f "$meta" "$sub"
}

# Subtitle files beside a film, which the server offers as external ones.
beside() {
  local film="$1"
  for lang in en ru; do
    printf '1\n00:00:01,000 --> 00:00:09,000\nExternal %s subtitles\n\n' "$lang" >"${film%.mkv}.$lang.srt"
  done
}

echo "generating the library (once)…"
M="$ROOT/media/movies"
clip "$M/Night of the Living Dead (1968)/Night of the Living Dead (1968).mkv" 420 1280x720 libx264 "Night of the Living Dead"
beside "$M/Night of the Living Dead (1968)/Night of the Living Dead (1968).mkv"
# Two versions of one film.
clip "$M/Nosferatu (1922)/Nosferatu (1922) - 1080p.mkv" 420 1920x1080 libx264 "Nosferatu 1080p"
clip "$M/Nosferatu (1922)/Nosferatu (1922) - 480p.mkv" 420 854x480 libx264 "Nosferatu 480p"
clip "$M/Metropolis (1927)/Metropolis (1927).mkv" 420 1280x720 libx265 "Metropolis"
clip "$M/The General (1926)/The General (1926).mkv" 420 640x360 libx264 "The General"
clip "$M/His Girl Friday (1940)/His Girl Friday (1940).mkv" 420 640x360 libx264 "His Girl Friday"
clip "$M/Charade (1963)/Charade (1963).mkv" 420 640x360 libx264 "Charade"
clip "$M/The Kid (1921)/The Kid (1921).mkv" 420 640x360 libx264 "The Kid"
clip "$M/Sherlock Jr. (1924)/Sherlock Jr. (1924).mkv" 420 640x360 libx264 "Sherlock Jr."
S="$ROOT/media/shows"
for s in 1 2; do
  for e in 1 2 3 4; do
    code="$(printf 'S%02dE%02d' "$s" "$e")"
    clip "$S/The Beverly Hillbillies (1962)/Season $(printf '%02d' "$s")/The Beverly Hillbillies (1962) $code.mkv" 360 640x360 libx264 "Hillbillies $code"
  done
done
for e in 1 2 3; do
  code="$(printf 'S01E%02d' "$e")"
  clip "$S/Dragnet (1951)/Season 01/Dragnet (1951) $code.mkv" 360 640x360 libx264 "Dragnet $code"
done

if ! docker ps --format '{{.Names}}' | grep -qx "$NAME"; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" -p "127.0.0.1:$PORT:8096" \
    -v "$ROOT/config:/config" -v "$ROOT/cache:/cache" -v "$ROOT/media:/media:ro" \
    jellyfin/jellyfin:latest >/dev/null
fi

echo -n "waiting for the server"
for _ in $(seq 1 90); do
  # The server answers who it is before the rest of it is up: wait for a part that comes last.
  if curl -fsS -m 2 "$BASE/System/Info/Public" >/dev/null 2>&1 && curl -fsS -m 2 "$BASE/Branding/Configuration" >/dev/null 2>&1; then sleep 3; break; fi
  echo -n "."; sleep 2
done
echo

json() { curl -fsS -m 30 -H "Authorization: $AUTH${TOKEN:+, Token=\"$TOKEN\"}" -H 'Content-Type: application/json' "$@"; }

if [[ "$(curl -fsS "$BASE/System/Info/Public" | grep -o '"StartupWizardCompleted":[a-z]*' | cut -d: -f2)" != "true" ]]; then
  echo "first start: the wizard"
  json -X POST "$BASE/Startup/Configuration" -d '{"UICulture":"en-US","MetadataCountryCode":"US","PreferredMetadataLanguage":"en"}' >/dev/null
  json "$BASE/Startup/User" >/dev/null
  json -X POST "$BASE/Startup/User" -d "{\"Name\":\"$USER_NAME\",\"Password\":\"$USER_PASS\"}" >/dev/null
  json -X POST "$BASE/Startup/RemoteAccess" -d '{"EnableRemoteAccess":true,"EnableAutomaticPortMapping":false}' >/dev/null
  json -X POST "$BASE/Startup/Complete" >/dev/null
  TOKEN="$(json -X POST "$BASE/Users/AuthenticateByName" -d "{\"Username\":\"$USER_NAME\",\"Pw\":\"$USER_PASS\"}" | grep -o '"AccessToken":"[^"]*"' | cut -d'"' -f4)"
  json -X POST "$BASE/Library/VirtualFolders?name=Movies&collectionType=movies&paths=%2Fmedia%2Fmovies&refreshLibrary=false" -d '{"LibraryOptions":{"AutomaticallyAddToCollection":true}}' >/dev/null
  json -X POST "$BASE/Library/VirtualFolders?name=Shows&collectionType=tvshows&paths=%2Fmedia%2Fshows&refreshLibrary=true" -d '{"LibraryOptions":{}}' >/dev/null
  echo "the libraries are being read; posters arrive within a minute or two"
fi

echo "Jellyfin: $BASE   user: $USER_NAME   password: $USER_PASS"
