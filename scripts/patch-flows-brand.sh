#!/usr/bin/env bash
# Rebrands an Activepieces source tree as Mark7. Idempotent. Fails loudly if upstream code moved.
set -euo pipefail
SRC=${1:?usage: patch-flows-brand.sh <activepieces-src-dir>}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
BRAND="$ROOT/brand/flows"
MARK7_PRIMARY=${MARK7_PRIMARY:-#4F3BFF}

LOGOS="$SRC/packages/core/shared/src/lib/core/common/brand-logos.ts"
THEME="$SRC/packages/server/api/src/app/flags/theme.ts"
VITE=$(ls "$SRC"/packages/web/vite.config.* | head -1)
PUBLIC="$SRC/packages/web/public"
for f in "$LOGOS" "$THEME" "$VITE"; do [ -f "$f" ] || { echo "Missing $f: upstream layout changed, update this script."; exit 1; }; done

# 1. default logos -> Mark7 files served by the app itself
cat > "$LOGOS" <<'EOF'
export const DEFAULT_BRAND_LOGOS = {
    fullLogoUrl: '/mark7/full-logo.png',
    favIconUrl: '/mark7/logo.svg',
    logoIconUrl: '/mark7/logo.svg',
} as const
EOF

# 2. default theme: name + primary colour
sed -i -E "s/primaryColor: '#[0-9a-fA-F]{6}',/primaryColor: '${MARK7_PRIMARY}',/; s/websiteName: 'Activepieces',/websiteName: 'Mark7',/" "$THEME"
grep -q "websiteName: 'Mark7'" "$THEME" || { echo "Theme patch failed"; exit 1; }
grep -q "primaryColor: '${MARK7_PRIMARY}'" "$THEME" || { echo "Colour patch failed"; exit 1; }

# 3. page title + favicon
sed -i -E "s#const AP_TITLE = '[^']*';#const AP_TITLE = 'Mark7 Flows';#; s#const AP_FAVICON = '[^']*';#const AP_FAVICON = '/favicon.ico';#" "$VITE"
grep -q "AP_TITLE = 'Mark7 Flows'" "$VITE" || { echo "Title patch failed"; exit 1; }

# 4. static assets
mkdir -p "$PUBLIC/mark7"
cp "$BRAND/logo.svg" "$BRAND/full-logo.png" "$PUBLIC/mark7/"
cp "$BRAND/logo.svg" "$PUBLIC/logo.svg"
cp "$BRAND/logo-180.png" "$PUBLIC/logo-180.png"
cp "$BRAND/logo-192.png" "$PUBLIC/logo-192.png"
cp "$BRAND/favicon.ico" "$PUBLIC/favicon.ico"

echo "Mark7 branding applied to $SRC"
