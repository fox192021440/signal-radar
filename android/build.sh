#!/usr/bin/env bash
# Rebuild the SignalRadar APK without Gradle:
#   aapt2 -> javac -> d8 -> zipalign -> apksigner
#
# Requirements: JDK 17 on PATH (javac, keytool), Android SDK build-tools 34.0.0,
#               platform android-34, python 3, zip tools.
#
# Env vars (all optional):
#   ANDROID_HOME        Android SDK root            (required)
#   ANDROID_BUILD_TOOLS build-tools dir             (default $ANDROID_HOME/build-tools/34.0.0)
#   ANDROID_JAR         android.jar                 (default $ANDROID_HOME/platforms/android-34/android.jar)
#   VERSION_CODE / VERSION_NAME                     (default 4 / 1.3)
#   KS_PATH / KS_PASS   signing keystore            (default build/sr.jks, generated on first run)
set -e
cd "$(dirname "$0")"

ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$ANDROID_HOME" ]; then
  echo "error: set ANDROID_HOME to your Android SDK root" >&2
  exit 1
fi

BT="${ANDROID_BUILD_TOOLS:-$ANDROID_HOME/build-tools/34.0.0}"
PLATFORM="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-34/android.jar}"
VERSION_CODE="${VERSION_CODE:-4}"
VERSION_NAME="${VERSION_NAME:-1.3}"

OUT="build"
KS="${KS_PATH:-$OUT/sr.jks}"
KS_PASS="${KS_PASS:-changeit}"
APK_OUT="${APK_OUT:-../dist/signal-radar.apk}"

[ -f "$PLATFORM" ] || { echo "error: android.jar not found: $PLATFORM" >&2; exit 1; }
command -v javac >/dev/null || { echo "error: javac not on PATH (need JDK 17)" >&2; exit 1; }

# Resolve Windows ".exe" wrappers vs POSIX binaries transparently.
tool() {
  for c in "$BT/$1.exe" "$BT/$1.bat" "$BT/$1"; do
    [ -f "$c" ] && { printf '%s' "$c"; return; }
  done
  echo "error: build-tool '$1' not found in $BT" >&2
  exit 1
}
AAPT2="$(tool aapt2)"
ZIPALIGN="$(tool zipalign)"
APKSIGNER="$(tool apksigner)"
D8="$(tool d8)"

# 0. Sync the latest frontend sources into the APK assets.
mkdir -p assets/web "$OUT"
cp ../web/index.html ../web/styles.css ../web/app.js ../web/data.js assets/web/

rm -rf "$OUT/classes" "$OUT/dex" "$OUT/gen"
mkdir -p "$OUT/classes" "$OUT/dex" "$OUT/gen"
mkdir -p "$(dirname "$APK_OUT")"

# 0.1 Generate a throwaway signing key on first run.
if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -alias sr -keyalg RSA -keysize 2048 \
          -validity 10000 -storepass "$KS_PASS" -keypass "$KS_PASS" \
          -dname "CN=SignalRadar, OU=App, O=SignalRadar, L=NA, S=NA, C=CN"
fi

# 1. Compile and link resources. This runs before javac because --java emits R.java.
"$AAPT2" compile --dir res -o "$OUT/res.zip"
"$AAPT2" link -o "$OUT/base.apk" -I "$PLATFORM" \
      --manifest AndroidManifest.xml -A assets \
      --min-sdk-version 26 --target-sdk-version 34 \
      --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
      --java "$OUT/gen" "$OUT/res.zip"

# 2. Compile Java sources, including the generated R.java.
find java -name "*.java" > "$OUT/sources.txt"
GEN_REL="$(realpath --relative-to=. "$OUT/gen" 2>/dev/null || echo "$OUT/gen")"
find "$GEN_REL" -name "*.java" >> "$OUT/sources.txt"
javac -source 8 -target 8 -bootclasspath "$PLATFORM" -encoding UTF-8 \
      -d "$OUT/classes" @"$OUT/sources.txt"

# 3. Dex.
"$D8" --min-api 26 --lib "$PLATFORM" --output "$OUT/dex" \
      $(find "$OUT/classes" -name "*.class")

# 4. Inject classes.dex into the linked APK.
python3 - "$OUT" <<'PY'
import sys, os, shutil, zipfile
out = sys.argv[1]
shutil.copy(os.path.join(out, 'base.apk'), os.path.join(out, 'unsigned.apk'))
z = zipfile.ZipFile(os.path.join(out, 'unsigned.apk'), 'a', zipfile.ZIP_DEFLATED)
z.write(os.path.join(out, 'dex', 'classes.dex'), 'classes.dex')
z.close()
PY

# 5. Align and sign.
"$ZIPALIGN" -p -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
"$APKSIGNER" sign --ks "$KS" --ks-pass "pass:$KS_PASS" \
      --key-pass "pass:$KS_PASS" --min-sdk-version 26 \
      --v1-signing-enabled true --v2-signing-enabled true \
      --out "$APK_OUT" "$OUT/aligned.apk"

"$APKSIGNER" verify --verbose "$APK_OUT" | head -4
ls -lh "$APK_OUT"
