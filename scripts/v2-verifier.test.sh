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
expect admit late begin late
for i in a b c; do expect admit "$i" begin "$i"; done
expect unavailable a unavailable a
expect unavailable b unavailable b
expect open c unavailable c
expect open blocked begin blocked
expect verified late verified late
expect open blocked begin blocked
# Expire just the disposable cooldown after checking its actual configured TTL.
expire_cooldown() {
  local ttl
  ttl=$(valkey-cli -s "$tmp/socket" --raw PTTL probe)
  [[ $ttl -gt 13000 && $ttl -le 15000 ]]
  [[ $(valkey-cli -s "$tmp/socket" --raw PEXPIRE probe 0) == 1 ]]
}
expire_cooldown
expect admit probe1 begin probe1
expect open overlap2 begin overlap2
expect open probe1 unavailable probe1
expect open blocked begin blocked
expire_cooldown
expect admit probe2 begin probe2
expect open overlap3 begin overlap3
expect verified probe2 verified probe2
expect admit restored begin restored
printf 'PASS V2 verifier duplicate, budget, leases, circuit cooldown, probe and recovery\n'
