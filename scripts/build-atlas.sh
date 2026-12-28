#!/usr/bin/env bash
# Build the Atlas plugin (and its in-repo Atlas3 sub-plugins) and stage the packed
# tarball into services/trex/plugin-artifacts/ so the trex image bakes it in via the
# existing plugin-artifacts extract step. Reproducible counterpart to the CI atlas job.
#
# The five Sibyl plugins ship prebuilt on npmjs, including the viewer runtime.
# Only local Atlas plugins in plugins/atlas/scripts/builds.js need source builds.
# Only @ohdsi/atlas3 needs GitHub Packages access. atlas3-ui stays on npmjs.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

ATLAS_DIR="plugins/atlas"
ARTIFACTS_DIR="services/trex/plugin-artifacts"

export GITHUB_TOKEN="${GITHUB_TOKEN:-${NODE_AUTH_TOKEN:-$(gh auth token 2>/dev/null || true)}}"
if [[ -z "$GITHUB_TOKEN" ]]; then
  echo "[build-atlas] Set GITHUB_TOKEN with read:packages access to @ohdsi/atlas3 or sign in with gh." >&2
  exit 1
fi

echo "[build-atlas] Building the Atlas plugin (npm run build in $ATLAS_DIR)..."
( cd "$ATLAS_DIR" && npm run build )

echo "[build-atlas] Packing Atlas plugin into $ARTIFACTS_DIR ..."
mkdir -p "$ARTIFACTS_DIR"
rm -f "$ARTIFACTS_DIR"/data2evidence-atlas-*.tgz
# --silent quiets npm itself but not the prepack hook, whose verify-plugins
# output would otherwise end up in $TARBALL. The filename is the last line.
TARBALL="$(cd "$ATLAS_DIR" && npm pack --silent | tail -n 1)"
mv "$ATLAS_DIR/$TARBALL" "$ARTIFACTS_DIR/"
echo "[build-atlas] Staged $ARTIFACTS_DIR/$TARBALL"
echo "[build-atlas] Done. Build the trex image to bake it in (docker compose build trex)."
