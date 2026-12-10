#!/bin/zsh
# Archives the iOS app from origin/main for the App Store, and with --upload
# sends it to App Store Connect, where it shows up in TestFlight.
#
#   pnpm ios:app-store            # archive and export Chappy.ipa, no upload
#   pnpm ios:app-store --upload   # archive and upload to App Store Connect
#
# Like `pnpm ios:phone` (install-phone.sh), the source is a fresh export of
# origin/main, never the working tree, and the build number is main's commit
# count, so every upload numbers higher than the last. It leaves the OWNER
# condition out, so the Weight Log, its intents and the owner token are not
# in the build (ios/Chappy/OwnerBuild.swift).
#
# Signing and upload use the team's App Store Connect API key, the one
# Daybreak's TestFlight upload uses: ~/.appstoreconnect/private_keys/
# AuthKey_<id>.p8 with the issuer in ~/.appstoreconnect/issuer_id. ASC_KEY_ID,
# ASC_ISSUER_ID and ASC_KEY_PATH pick another key. Xcode on these Macs has no
# Apple account signed in, so without a key the export finds no App Store
# profiles.
set -euo pipefail

upload=false
for argument in "$@"; do
  case $argument in
    --upload) upload=true ;;
    *) print -u2 "Unknown argument: $argument"; exit 2 ;;
  esac
done

cache=$HOME/Library/Caches/chappy-app-store
mkdir -p "$cache"

# One run at a time: every run reuses the same source, archive and export.
zmodload zsh/system
: >> "$cache/lock"
zsystem flock "$cache/lock"

# The build number counts main's commits, so a shallow clone would number
# lower than a build already uploaded.
if [[ $(git rev-parse --is-shallow-repository) == true ]]; then
  git fetch -q --unshallow origin
fi
git fetch -q origin main
commit=$(git rev-parse FETCH_HEAD)
number=$(git rev-list --count "$commit")
print "Archiving main at ${commit[1,8]} as build $number"

rm -rf "${cache:?}/src" "${cache:?}/Chappy.xcarchive" "${cache:?}/export"
mkdir -p "$cache/src"
# project.yml reads JSON from src/lib and public/data.
git archive "$commit" ios src/lib public/data | tar x -C "$cache/src"

keys=$HOME/.appstoreconnect
key_path=${ASC_KEY_PATH:-}
if [[ -z $key_path ]]; then
  if [[ -n ${ASC_KEY_ID:-} ]]; then
    key_path=$keys/private_keys/AuthKey_${ASC_KEY_ID}.p8
  else
    found=("$keys"/private_keys/AuthKey_*.p8(N))
    (( ${#found} == 1 )) || {
      print -u2 "Expected one key in $keys/private_keys, found ${#found}; set ASC_KEY_ID"
      exit 1
    }
    key_path=${found[1]}
  fi
fi
key_path=${key_path:A}
key_id=${ASC_KEY_ID:-${${key_path:t:r}#AuthKey_}}
issuer=${ASC_ISSUER_ID:-$(tr -d '[:space:]' < "$keys/issuer_id" 2>/dev/null || true)}
[[ -r $key_path && -n $issuer ]] || {
  print -u2 "No App Store Connect key: need $key_path and an issuer in $keys/issuer_id"
  exit 1
}
auth=(-authenticationKeyPath "$key_path" -authenticationKeyID "$key_id"
  -authenticationKeyIssuerID "$issuer")

cd "$cache/src/ios"
xcodegen generate -q
if ! heavy -- xcodebuild -project Chappy.xcodeproj -scheme Chappy \
  -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$cache/Chappy.xcarchive" -allowProvisioningUpdates "${auth[@]}" \
  CURRENT_PROJECT_VERSION="$number" CHAPPY_COMMIT="$commit" \
  archive > "$cache/archive.log" 2>&1; then
  grep -E 'error:|heavy:' "$cache/archive.log" | tail -20 >&2 || true
  print -u2 "The archive failed; the log is $cache/archive.log"
  exit 1
fi

destination=export
$upload && destination=upload
cat > "$cache/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$destination</string>
  <key>teamID</key><string>Q82S7VERUD</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
  <key>uploadSymbols</key><true/>
</dict>
</plist>
PLIST

if ! xcodebuild -exportArchive -archivePath "$cache/Chappy.xcarchive" \
  -exportPath "$cache/export" -exportOptionsPlist "$cache/ExportOptions.plist" \
  -allowProvisioningUpdates "${auth[@]}" > "$cache/export.log" 2>&1; then
  grep -E 'error:' "$cache/export.log" | tail -20 >&2 || true
  print -u2 "The export failed; the log is $cache/export.log"
  exit 1
fi

if $upload; then
  print "Uploaded build $number (main at ${commit[1,8]}). It shows in TestFlight once Apple has processed it."
else
  print "Exported build $number (main at ${commit[1,8]}) to $cache/export/Chappy.ipa"
fi
