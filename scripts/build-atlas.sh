#!/usr/bin/env bash
# Build the Atlas plugin (and its in-repo Atlas3 sub-plugins) and stage the packed
# tarball into services/trex/plugin-artifacts/ so the trex image bakes it in via the
# existing plugin-artifacts extract step. Reproducible counterpart to the CI atlas job.
#
# The five Sibyl plugins ship prebuilt on npmjs, including the viewer runtime.
# Only local Atlas plugins in plugins/atlas/scripts/builds.js need source builds.
#
# Requires a GitHub token with read:packages (public @ohdsi/atlas3, @ohdsi/atlas-ui,
# @ohdsi/pythia-* still need auth on GitHub Packages). Reads GITHUB_TOKEN or, locally,
# falls back to `gh auth token`.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

ATLAS_DIR="plugins/atlas"
ARTIFACTS_DIR="services/trex/plugin-artifacts"

: "${GITHUB_TOKEN:=$(gh auth token 2>/dev/null || true)}"
if [ -z "${GITHUB_TOKEN}" ]; then
  echo "[build-atlas] ERROR: GITHUB_TOKEN not set and 'gh auth token' unavailable." >&2
  echo "[build-atlas] A token with read:packages is required for @ohdsi GitHub Packages." >&2
  exit 1
fi
export GITHUB_TOKEN
export NODE_AUTH_TOKEN="$GITHUB_TOKEN"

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
