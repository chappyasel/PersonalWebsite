#!/bin/zsh
# Puts the iOS app on the Owner's phone, always from origin/main (AGENTS.md "iOS
# phone installs"). Sessions used to install their own branches over each
# other, and each install dropped the others' work.
#
#   pnpm ios:phone
#   git fetch -q origin main && git show origin/main:scripts/ios/install-phone.sh | zsh
#
# The second form works from a branch that doesn't have this file yet. Neither
# reads the working tree: the source is a fresh export of origin/main. The
# build number is main's commit count, so a higher number is always a newer
# main. ChappyCommit in Info.plist carries the commit, and `ota` refuses a
# Chappy build without it.
set -euo pipefail

# The app opens Home as soon as it installs, and WebKit's Back serves that
# copy of the page from its cache afterwards. A build that beats its own
# commit's Vercel deploy shows the previous site until a reload (builds 661
# and 667, 2026-12-08 and 09), so wait for the production deploy first.
wait_for_deploy() {
  local commit=$1
  local auth="$HOME/Library/Application Support/com.vercel.cli/auth.json"
  if [[ ! -r $auth ]]; then
    print -u2 "No Vercel login on this Mac, so installing without waiting for the deploy"
    return 0
  fi
  local token state
  token=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["token"])' "$auth")
  local end=$(( $(date +%s) + 900 ))
  while true; do
    state=$(curl -s -H "Authorization: Bearer $token" \
      "https://api.vercel.com/v6/deployments?slug=openlattice&projectId=personal-website&target=production&limit=20" |
      python3 -c '
import json, sys
try:
    deployments = json.load(sys.stdin)["deployments"]
except Exception:
    print("UNKNOWN"); sys.exit()
for d in deployments:
    if d.get("meta", {}).get("githubCommitSha") == sys.argv[1]:
        print(d.get("readyState") or d.get("state") or "UNKNOWN"); sys.exit()
print("MISSING")' "$commit")
    case $state in
      READY) print "The site's production deploy of ${commit[1,8]} is live"; return 0 ;;
      ERROR|CANCELED)
        print -u2 "The site's deploy of ${commit[1,8]} is $state, so the app opens on the previous deploy"
        return 0 ;;
    esac
    if (( $(date +%s) >= end )); then
      print -u2 "The site's deploy of ${commit[1,8]} is still $state after 15 minutes; installing anyway"
      return 0
    fi
    print "Waiting for the site's deploy of ${commit[1,8]} ($state)"
    sleep 20
  done
}

main() {
  local cache=$HOME/Library/Caches/chappy-phone
  mkdir -p "$cache"

  # One install at a time. The fetch comes after the wait, so the last one to
  # run installs the newest main.
  zmodload zsh/system
  : >> "$cache/lock"
  zsystem flock "$cache/lock"

  git fetch -q origin main
  local commit number
  commit=$(git rev-parse FETCH_HEAD)
  number=$(git rev-list --count "$commit")
  print "Building main at ${commit[1,8]} as build $number"

  rm -rf "${cache:?}/src"
  mkdir -p "$cache/src"
  # project.yml reads JSON from src/lib and public/data.
  git archive "$commit" ios src/lib public/data | tar x -C "$cache/src"

  cd "$cache/src/ios"
  xcodegen generate -q
  if ! heavy -- xcodebuild -project Chappy.xcodeproj -scheme Chappy \
    -configuration Release -destination 'generic/platform=iOS' \
    -derivedDataPath "$cache/build" -allowProvisioningUpdates \
    CURRENT_PROJECT_VERSION="$number" CHAPPY_COMMIT="$commit" \
    build > "$cache/build.log" 2>&1; then
    grep -E 'error:|heavy:' "$cache/build.log" | tail -20 >&2
    print -u2 "The build failed; the log is $cache/build.log"
    return 1
  fi

  wait_for_deploy "$commit"
  ota publish "$cache/build/Build/Products/Release-iphoneos/Chappy.app"
  print "Build $number is main at ${commit[1,8]}"
}

main < /dev/null
