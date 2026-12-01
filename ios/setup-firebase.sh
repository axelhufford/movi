#!/bin/bash
# After downloading GoogleService-Info.plist from the Firebase console into
# ios/Movi/, run this once: it passes Google's sign-in address to the build and
# regenerates the project. Neither file is committed.
set -euo pipefail
cd "$(dirname "$0")"
scheme=$(/usr/libexec/PlistBuddy -c "Print :REVERSED_CLIENT_ID" Movi/GoogleService-Info.plist)
echo "GOOGLE_URL_SCHEME = $scheme" > Support/Local.xcconfig
xcodegen -q
echo "Ready."
