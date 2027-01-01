#!/usr/bin/env bash
# Asks the account server whether it's well, and keeps one issue open while it isn't. GitHub
# emails the people in $PEOPLE when the issue opens and closes. watch-server.yml runs this.
set -euo pipefail
: "${SERVER:?}" "${GITHUB_REPOSITORY:?}"
LABEL='server down'
issues=repos/$GITHUB_REPOSITORY/issues

well() { curl -fsS --max-time 20 -o /dev/null "$SERVER/health"; }

up=
for wait in 0 ${WAITS:-30 60 60}; do # A restart takes less.
  sleep "$wait"
  if well; then up=1; break; fi
done

open=$(gh api "$issues?state=open&labels=${LABEL// /%20}" --jq '.[0].number // empty')
if [ -z "$up" ]; then
  echo '::error::The account server does not answer'
  [ -n "$open" ] && exit 1
  people=()
  for name in ${PEOPLE:-}; do
    # One who left would stop the whole issue.
    if gh api "repos/$GITHUB_REPOSITORY/assignees/$name" --silent; then people+=(-f "assignees[]=$name"); fi
  done
  gh api "$issues" -f title='The account server is down' -f "labels[]=$LABEL" "${people[@]}" \
    -f body="$SERVER/health doesn't answer since $(date -u '+%F %H:%M') UTC. Rides and plans stay on each device, and sync again once it is back. This issue closes by itself." \
    --jq .html_url
  exit 1
fi
echo 'The account server is well'
if [ -n "$open" ]; then
  gh api "$issues/$open/comments" -f body="It answers again since $(date -u '+%F %H:%M') UTC." --jq .html_url
  gh api -X PATCH "$issues/$open" -f state=closed --jq .state
fi
