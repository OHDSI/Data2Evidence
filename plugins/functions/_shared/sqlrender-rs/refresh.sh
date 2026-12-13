#!/usr/bin/env bash
# Refreshes this copy from an unpacked `sqlrender-wasm-package` artifact:
#   ./refresh.sh <artifact dir>
set -euo pipefail
src="$1"
here="$(cd "$(dirname "$0")" && pwd)"
cp "$src"/index.js "$src"/index.d.ts "$src"/sqlrender_wasm.js "$src"/sqlrender_wasm.d.ts "$here"/
gzip -9 -n -c "$src"/sqlrender_wasm_bg.wasm > "$here"/sqlrender_wasm_bg.wasm.gz
patch --no-backup-if-mismatch -d "$here" -p1 < "$here"/index.js.patch
sha256sum "$src"/sqlrender_wasm_bg.wasm
