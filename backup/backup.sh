#!/bin/bash
# Copies of the account database in a bucket, one a day for 30 days.
#   backup save         Makes today's copy. It is restored once as a test before it is kept
#   backup restore 3    Puts the copy from 3 days ago into the empty database TARGET_URL
# docs/account-sync.md has the variables.
set -euo pipefail

: "${BUCKET:?}" "${ENDPOINT:?}" "${ACCESS_KEY_ID:?}" "${SECRET_ACCESS_KEY:?}"
keep=30
work=$(mktemp -d)
trap 'pg_ctl -D "$work/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$work"' EXIT

# The copies take turns, so that the oldest one is replaced and none has to be deleted.
slot() { printf 'accounts-%02d.dump' $((($(date +%s) / 86400 - $1) % keep)); }

# The keys go in through a file that only this user can read, not where every process sees them.
bucket() {
  local name=$1
  shift
  (umask 077 && printf 'user = "%s:%s"\n' "$ACCESS_KEY_ID" "$SECRET_ACCESS_KEY" > "$work/login")
  curl --config "$work/login" --aws-sigv4 "aws:amz:${REGION:-auto}:s3" --fail --silent --show-error \
    --retry 4 --connect-timeout 20 --max-time 1800 "$@" "${ENDPOINT/:\/\//://$BUCKET.}/$name"
}

save() {
  pg_dump --format=custom --no-owner --no-acl --file="$work/dump" "${DATABASE_URL:?}"

  initdb --pgdata="$work/db" --auth=trust --username=postgres --no-sync >/dev/null
  pg_ctl -D "$work/db" -w -o "-c listen_addresses='' -c unix_socket_directories='$work' -c fsync=off" start >/dev/null
  local test="host=$work user=postgres dbname=postgres"
  pg_restore --no-owner --exit-on-error --dbname="$test" "$work/dump"
  local accounts
  accounts=$(psql "$test" -XAtc 'SELECT count(*) FROM accounts')
  if [ "$accounts" = 0 ]; then
    echo "The database has no accounts. The older copies stay as they are" >&2
    exit 1
  fi

  local name
  name=$(slot 0)
  # The bucket refuses a file that doesn't have this hash.
  bucket "$name" --upload-file "$work/dump" --header "x-amz-content-sha256: $(sha256sum "$work/dump" | cut -d ' ' -f 1)"
  echo "Saved $name: $accounts accounts, $(wc -c < "$work/dump") bytes"
}

restore() {
  local days=${1:?How many days ago?}
  if ! [[ $days =~ ^[0-9]+$ ]] || ((days >= keep)); then
    echo "There are copies of the last $keep days: 0 to $((keep - 1))" >&2
    exit 1
  fi
  if [ "$(psql "${TARGET_URL:?}" -XAtc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")" != 0 ]; then
    echo "TARGET_URL isn't empty. Nothing changed" >&2
    exit 1
  fi
  bucket "$(slot "$days")" --output "$work/dump" --dump-header "$work/headers"
  pg_restore --no-owner --no-acl --exit-on-error --single-transaction --dbname="$TARGET_URL" "$work/dump"
  echo "Restored $(slot "$days"), $(grep -i '^last-modified:' "$work/headers" | tr -d '\r')"
}

case ${1:-save} in
  save) save ;;
  restore) restore "${2:-}" ;;
  *) echo "backup save, or backup restore <days ago>" >&2; exit 1 ;;
esac
