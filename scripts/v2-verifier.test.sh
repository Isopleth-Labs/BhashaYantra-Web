#!/usr/bin/env bash
# From the repository root, with the existing Valkey binaries on PATH.
# No network listener, external datastore, persistence or shared keys.
set -euo pipefail
umask 077
tmp=$(mktemp -d)
pid=''
cleanup() {
  if [[ -n $pid ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
  fi
  rm -f -- "$tmp/socket" "$tmp/gate.lua"
  rmdir -- "$tmp"
}
trap cleanup EXIT
awk '/^const verifierScript = `/ {copy=1; next} /^`;/ && copy {exit} copy' \
  backend/supabase/functions/_shared/turnstile.ts > "$tmp/gate.lua"
test -s "$tmp/gate.lua"
valkey-server --dir "$tmp" --port 0 --unixsocket "$tmp/socket" --unixsocketperm 700 \
  --save '' --appendonly no --maxmemory-policy noeviction > /dev/null &
pid=$!
for ((i=0; i<100; i++)); do
  if [[ -S $tmp/socket ]]; then break; fi
  sleep 0.02
done
test -S "$tmp/socket"
gate() {
  valkey-cli -s "$tmp/socket" --raw --eval "$tmp/gate.lua" \
    budget "seen:$1" "claimed:$1" leases failures open probe , "$2" "$3"
}
expect() {
  local result
  result=$(gate "$2" "$3" "$4")
  if [[ $result != "$1" ]]; then
    printf 'Expected %s for %s, got %s\n' "$1" "$3" "$result" >&2
    exit 1
  fi
}
expect admit first begin one
expect duplicate first begin duplicate
expect stale first verified wrong
for i in {2..10}; do expect admit "$i" begin "$i"; done
expect full extra begin extra
expect verified 2 verified 2
expect full extra begin extra
sleep 5.1
expect admit extra begin extra
expect full overlap begin overlap
sleep 3.1
expect stale first verified one
expect duplicate first begin retry
expect admit overlap begin overlap
printf 'PASS V2 verifier duplicate, budget, concurrent leases, stale completion and recovery\n'
