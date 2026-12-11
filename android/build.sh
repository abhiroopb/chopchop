#!/usr/bin/env bash
# Builds the Chop Chop Android app (a WebView wrapper) without Gradle.
#
# Needs an Android SDK with build-tools 35 and platform android-36, and a JDK 17.
#   SDK   the SDK folder (default: $ANDROID_HOME)
#   JDK   the JDK folder (default: $JAVA_HOME)
#   KEYSTORE / KEYPASS_FILE   the signing key and a file holding its password. Made on first run if missing.
#     Keep both outside the repo and back them up: Android only installs an update signed with the same key.
#   TAG   the release tag, such as v1.1.3 (optional). The version comes from the tag; it must match version.txt,
#     so a release can never ship with a stale number. Without TAG, version.txt alone sets it.
# The APK's versionName is the tag without its "v", and versionCode is major*10000 + minor*100 + patch,
# so every release has a higher code than the one before (1.0.0 to 1.1.2 all shipped as code 1, name 1.0.0).
# The build reads both back from the signed APK and fails if either is wrong.
# Output: build/chopchop-<version>.apk
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SDK="${SDK:-${ANDROID_HOME:?set SDK or ANDROID_HOME}}"
JDK="${JDK:-${JAVA_HOME:?set JDK or JAVA_HOME}}"
KEYSTORE="${KEYSTORE:?set KEYSTORE to the signing key path (kept outside the repo)}"
KEYPASS_FILE="${KEYPASS_FILE:-$KEYSTORE.pass}"
# Windows Java tools need Windows paths; the "file:" form is not converted by Git Bash.
winpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
BT="$SDK/build-tools/35.0.0"
AJAR="$SDK/platforms/android-36/android.jar"
OUT="$HERE/build"
VERSION="$(tr -d '[:space:]' < "$HERE/version.txt")"
if [ -n "${TAG:-}" ] && [ "${TAG#v}" != "$VERSION" ]; then
  echo "tag $TAG does not match android/version.txt ($VERSION): bump version.txt first" >&2; exit 1
fi
if ! [[ "$VERSION" =~ ^([0-9]+)\.([0-9]|[1-9][0-9])\.([0-9]|[1-9][0-9])$ ]]; then
  echo "version $VERSION is not major.minor.patch with minor and patch under 100" >&2; exit 1
fi
MA="${BASH_REMATCH[1]}"; MI="${BASH_REMATCH[2]}"; PA="${BASH_REMATCH[3]}"
CODE=$((MA * 10000 + MI * 100 + PA))
EXE=""; [ -f "$BT/aapt2.exe" ] && EXE=".exe"
BAT=""; [ -f "$BT/d8.bat" ] && BAT=".bat"

rm -rf "$OUT"; mkdir -p "$OUT/res" "$OUT/classes" "$OUT/dex" "$OUT/gen/io/github/abhiroopb/chopchop"
"$BT/aapt2$EXE" compile --dir "$HERE/res" -o "$OUT/res/res.zip"
"$BT/aapt2$EXE" link -o "$OUT/base.apk" -I "$AJAR" --manifest "$HERE/AndroidManifest.xml" \
  --min-sdk-version 26 --target-sdk-version 35 --version-code "$CODE" --version-name "$VERSION" --replace-version \
  --java "$OUT/gen" "$OUT/res/res.zip"
printf 'package io.github.abhiroopb.chopchop;\nfinal class BuildInfo { static final String VERSION = "%s"; }\n' "$VERSION" \
  > "$OUT/gen/io/github/abhiroopb/chopchop/BuildInfo.java"
"$JDK/bin/javac" -source 8 -target 8 -nowarn -Xlint:-options -encoding UTF-8 -bootclasspath "$AJAR" -d "$OUT/classes" \
  $(find "$HERE/src" "$OUT/gen" -name '*.java')
( cd "$OUT/classes" && find . -name '*.class' > ../classes.txt )
JAVA_HOME="$JDK" PATH="$JDK/bin:$PATH" "$BT/d8$BAT" --min-api 26 --lib "$AJAR" --output "$OUT/dex" \
  $(sed "s#^\./#$OUT/classes/#" "$OUT/classes.txt")
cp "$OUT/base.apk" "$OUT/unsigned.apk"
python3 -I -c "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1],'a'); z.write(sys.argv[2],'classes.dex'); z.close()" \
  "$OUT/unsigned.apk" "$OUT/dex/classes.dex"
"$BT/zipalign$EXE" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
if [ ! -f "$KEYSTORE" ]; then
  mkdir -p "$(dirname "$KEYSTORE")"
  python3 -I -c "import secrets; print(secrets.token_urlsafe(24))" > "$KEYPASS_FILE"
  "$JDK/bin/keytool" -genkeypair -keystore "$KEYSTORE" -storepass "$(cat "$KEYPASS_FILE")" \
    -alias chopchop -keyalg RSA -keysize 3072 -validity 20000 -dname "CN=Chop Chop" >/dev/null 2>&1
  echo "made a new signing key at $KEYSTORE: back it up"
fi
JAVA_HOME="$JDK" PATH="$JDK/bin:$PATH" "$BT/apksigner$BAT" sign --ks "$KEYSTORE" \
  --ks-pass "file:$(winpath "$KEYPASS_FILE")" --out "$OUT/chopchop-$VERSION.apk" "$OUT/aligned.apk"
JAVA_HOME="$JDK" PATH="$JDK/bin:$PATH" "$BT/apksigner$BAT" verify "$OUT/chopchop-$VERSION.apk"
BADGE="$("$BT/aapt2$EXE" dump badging "$OUT/chopchop-$VERSION.apk" | awk 'NR==1')"
case "$BADGE" in
  *"versionCode='$CODE' versionName='$VERSION'"*) ;;
  *) echo "the APK reports the wrong version: $BADGE (wanted code $CODE, name $VERSION)" >&2; exit 1 ;;
esac
rm -f "$OUT/base.apk" "$OUT/unsigned.apk" "$OUT/aligned.apk"
echo "built $OUT/chopchop-$VERSION.apk (version $VERSION, code $CODE)"
