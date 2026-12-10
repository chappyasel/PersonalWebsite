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
    SWIFT_ACTIVE_COMPILATION_CONDITIONS='$(inherited) OWNER' \
    build > "$cache/build.log" 2>&1; then
    grep -E 'error:|heavy:' "$cache/build.log" | tail -20 >&2
    print -u2 "The build failed; the log is $cache/build.log"
    return 1
  fi

  ota publish "$cache/build/Build/Products/Release-iphoneos/Chappy.app"
  print "Build $number is main at ${commit[1,8]}"
}

main < /dev/null
