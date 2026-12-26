#!/usr/bin/env bash
# Daily backup of the v-menu.uz database and uploaded files to a cloud remote.
# Safe to run while the site is live.
#
#   <remote>/db/db-<stamp>.dump   one checked dump per run, the newest KEEP kept
#   <remote>/uploads/             every photo; only new ones are sent, and a photo
#                                 deleted on the server stays here
#
# - Nothing old is removed until the new dump has been checked AND is on the remote.
#   Only this script's own db/ folder is ever pruned, by count and never by age: by
#   age, a run of failures empties the whole store.
# - Every run reports to Telegram, success included. No message in the morning means
#   the backup did not run. Set BACKUP_CHAT_ID in ~/.vmenu-backup.env (chmod 600).
# - The .env files are NOT uploaded: they hold passwords. Keep a copy of them yourself.
set -Eeuo pipefail
umask 077

CONFIG="${BACKUP_CONFIG:-$HOME/.vmenu-backup.env}"
# shellcheck disable=SC1090
[ -f "$CONFIG" ] && . "$CONFIG"

APP_DIR="${APP_DIR:-$HOME/Restaurant-system/apps/api}"
DEST="${DEST:-$HOME/backups/daily}"
KEEP="${KEEP:-30}"
RCLONE_REMOTE="${RCLONE_REMOTE:-gdrive:vmenu-backups/v2}"
PG_CONTAINER="${PG_CONTAINER:-vmenu-postgres}"
PG_USER="${POSTGRES_USER:-vmenu}"
PG_DB="${POSTGRES_DB:-vmenu}"
STEP="starting"

notify() {
  local token
  token="$(sed -n -E 's/^[[:space:]]*TELEGRAM_BOT_TOKEN[[:space:]]*=[[:space:]]*["'\'']?([^"'\''[:space:]]*).*/\1/p' "$APP_DIR/.env" 2>/dev/null | head -1)" || true
  if [ -z "${BACKUP_CHAT_ID:-}" ] || [ -z "$token" ]; then
    echo "!! No Telegram message sent: BACKUP_CHAT_ID or the bot token is not set." >&2
    return 0
  fi
  # The address holds the token, so it goes in on stdin and never into `ps` or the log.
  printf 'url = "https://api.telegram.org/bot%s/sendMessage"\n' "$token" |
    curl -sf -m 20 -o /dev/null -K - --data-urlencode "chat_id=$BACKUP_CHAT_ID" \
      --data-urlencode "text=$1" || echo "!! The Telegram message was not delivered." >&2
}

finish() {
  local code=$?
  rm -f "${PART:-}"
  if [ "$code" -ne 0 ]; then
    echo "BACKUP FAILED while $STEP (exit $code)" >&2
    notify "❌ v-menu backup FAILED while $STEP. The older copies were kept."
  fi
}
trap finish EXIT

mkdir -p "$DEST"
exec 9> "$DEST/.lock"
STEP="waiting for another backup to finish"
flock -n 9

STAMP="$(date +%F-%H%M%S)"
NAME="db-$STAMP.dump"
PART="$DEST/.$NAME.part"
newest() { find "$DEST" -maxdepth 1 -name 'db-*.dump' -printf '%f\n' | sort -r; }
PREVIOUS="$(newest | sed -n 1p)"

STEP="saving the database"
docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" -Fc > "$PART"

STEP="checking the database copy"
LISTING="$(docker exec -i "$PG_CONTAINER" pg_restore --list < "$PART")"
grep -q 'TABLE DATA public Event ' <<< "$LISTING"
SIZE="$(stat -c %s "$PART")"
if [ -n "$PREVIOUS" ] && [ "$((SIZE * 2))" -lt "$(stat -c %s "$DEST/$PREVIOUS")" ]; then
  STEP="checking the database copy (it is less than half the size of the last one)"
  false
fi
mv "$PART" "$DEST/$NAME"

STEP="uploading the database"
rclone copyto "$DEST/$NAME" "$RCLONE_REMOTE/db/$NAME"
rclone check "$DEST" "$RCLONE_REMOTE/db" --one-way --include "/$NAME"

STEP="uploading the photos"
rclone copy "$APP_DIR/uploads" "$RCLONE_REMOTE/uploads" \
  --exclude '.thumb-cache/**' --exclude '.jpeg-cache/**'

STEP="removing the oldest copies"
newest | tail -n "+$((KEEP + 1))" | while IFS= read -r old; do rm -f "$DEST/$old"; done
REMOTE_LIST="$(rclone lsf "$RCLONE_REMOTE/db" --files-only --include 'db-*.dump' | sort -r)"
tail -n "+$((KEEP + 1))" <<< "$REMOTE_LIST" | while IFS= read -r old; do
  [ -z "$old" ] || rclone deletefile "$RCLONE_REMOTE/db/$old" < /dev/null
done

echo "Backup done: $NAME ($((SIZE / 1024)) KB) and photos -> $RCLONE_REMOTE"
notify "✅ v-menu backup done: $NAME, $((SIZE / 1024)) KB, photos uploaded."
