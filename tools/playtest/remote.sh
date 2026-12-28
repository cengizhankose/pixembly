#!/bin/sh
# Copies the built game to another computer, serves it there on 127.0.0.1:5181, runs a playtest script in
# its Chrome, and brings the pictures back to .playtest/. Nothing opens on this one. The other computer needs
# Bun, Python 3, SSH access, and a Chrome started with --remote-debugging-port=9335 and its own profile.
#   PLAYTEST_HOST=my-other-mac tools/playtest/remote.sh screen-run.ts [last charter]
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
host=${PLAYTEST_HOST:?set it to the SSH name of the other computer}
script=${1:?script name}
last=${2:-9}
name=$(basename "$script" .ts)
remote=dev/pixembly-playtest
ssh -o BatchMode=yes "$host" "mkdir -p $remote/web/src $remote/tools"
rsync -a --delete -e 'ssh -o BatchMode=yes' "$root/web/dist" "$host:$remote/web/"
[ ! -f "$root/.playtest/saves/late.pixembly" ] || rsync -a -e 'ssh -o BatchMode=yes' "$root/.playtest/saves/late.pixembly" "$host:$remote/web/dist/"
rsync -a --delete -e 'ssh -o BatchMode=yes' "$root/web/src/core" "$root/web/src/online" "$host:$remote/web/src/"
rsync -a --delete --exclude "*.sqlite*" -e 'ssh -o BatchMode=yes' "$root/server" "$host:$remote/"
rsync -a --delete -e 'ssh -o BatchMode=yes' "$root/tools/playtest" "$host:$remote/tools/"
status=0
ssh -o BatchMode=yes "$host" "
  export PATH=/opt/homebrew/bin:\$HOME/.bun/bin:\$HOME/.local/bin:\$PATH
  cd $remote && rm -rf /tmp/pixembly-$name && mkdir -p /tmp/pixembly-$name
  curl -sf http://127.0.0.1:9335/json/version >/dev/null || { echo 'No Chrome on port 9335' >&2; exit 1; }
  curl -sf http://127.0.0.1:5181/ >/dev/null || (nohup python3 -m http.server 5181 --bind 127.0.0.1 --directory web/dist >/tmp/pixembly-serve.log 2>&1 &)
  sleep 1
  bun tools/playtest/$script 'http://127.0.0.1:5181/?test' /tmp/pixembly-$name $last
" || status=$?
mkdir -p "$root/.playtest"
rsync -a --delete -e 'ssh -o BatchMode=yes' "$host:/tmp/pixembly-$name/" "$root/.playtest/$name/" || true
exit $status
