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
# Chappy build without it. OWNER compiles in what only the Owner's phone
# carries (the Weight Log, its intents, the owner token; `OwnerBuild` in
# ios/Chappy/OwnerBuild.swift). No other build sets it, the App Store's
# included.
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
  local token serving
  token=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["token"])' "$auth" 2>/dev/null) || token=
  if [[ -z $token ]]; then
    print -u2 "The Vercel login on this Mac has no token, so installing without waiting for the deploy"
    return 0
  fi
  # main() has moved to the exported source by now, which is not this repository.
  local -x GIT_DIR=$repo
  local end=$(( $(date +%s) + 900 ))
  while true; do
    # Ask which commit www.chappyasel.com serves, not whether a deploy is
    # ready: a ready deploy can still be waiting for the domain. A failed or
    # stalled request reads UNKNOWN and is retried inside the wait. A later
    # main counts, since it holds this commit.
    serving=$(print -r -- "Authorization: Bearer $token" |
      curl -s --max-time 30 -H @- "https://api.vercel.com/v13/deployments/www.chappyasel.com?slug=openlattice" |
      python3 -c '
import json, sys
try:
    deployment = json.load(sys.stdin)
except Exception:
    print("UNKNOWN"); sys.exit()
print(deployment.get("meta", {}).get("githubCommitSha") or "UNKNOWN")') || serving=UNKNOWN
    if [[ $serving == $commit ]]; then
      print "www.chappyasel.com serves ${commit[1,8]}"
      return 0
    fi
    if [[ $serving != UNKNOWN ]]; then
      # Fetch only for a commit this checkout hasn't seen, and give up on a
      # stalled fetch after 20 slow seconds.
      git cat-file -e "$serving^{commit}" 2>/dev/null ||
        GIT_HTTP_LOW_SPEED_LIMIT=1000 GIT_HTTP_LOW_SPEED_TIME=20 git fetch -q --no-write-fetch-head origin main 2>/dev/null || true
      if git merge-base --is-ancestor "$commit" "$serving" 2>/dev/null; then
        print "www.chappyasel.com serves ${serving[1,8]}, which includes ${commit[1,8]}"
        return 0
      fi
    fi
    if (( $(date +%s) >= end )); then
      print -u2 "www.chappyasel.com still serves ${serving[1,8]} after 15 minutes; installing anyway"
      return 0
    fi
    print "Waiting for www.chappyasel.com to serve ${commit[1,8]} (now ${serving[1,8]})"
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
  local commit number repo
  repo=$(git rev-parse --absolute-git-dir)
  commit=$(git rev-parse FETCH_HEAD)
  number=$(git rev-list --count "$commit")
  print "Building main at ${commit[1,8]} as build $number"

  rm -rf "${cache:?}/src"
  mkdir -p "$cache/src"
  # project.yml reads JSON from src/lib and public/data.
  git archive "$commit" ios src/lib public/data | tar x -C "$cache/src"

  # Sign through the App Store Connect key, as app-store.sh does. This Mac's
  # Xcode has no account, so without the key it falls back to the team's
  # wildcard profile, which can't carry the app's associated domains.
  local keys=$HOME/.appstoreconnect key_path issuer
  local -a found auth
  found=("$keys"/private_keys/AuthKey_*.p8(N))
  issuer=$(tr -d '[:space:]' < "$keys/issuer_id" 2>/dev/null || true)
  if (( ${#found} == 1 )) && [[ -n $issuer ]]; then
    key_path=${found[1]}
    auth=(-authenticationKeyPath "$key_path"
      -authenticationKeyID "${${key_path:t:r}#AuthKey_}"
      -authenticationKeyIssuerID "$issuer")
  else
    print -u2 "No single App Store Connect key in $keys, so signing with Xcode's own account"
  fi

  cd "$cache/src/ios"
  xcodegen generate -q
  if ! heavy -- xcodebuild -project Chappy.xcodeproj -scheme Chappy \
    -configuration Release -destination 'generic/platform=iOS' \
    -derivedDataPath "$cache/build" -allowProvisioningUpdates "${auth[@]}" \
    CURRENT_PROJECT_VERSION="$number" CHAPPY_COMMIT="$commit" \
    SWIFT_ACTIVE_COMPILATION_CONDITIONS='$(inherited) OWNER' \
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
