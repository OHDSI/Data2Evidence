#!/usr/bin/env bash
# Build the Atlas plugin (and its in-repo Atlas3 sub-plugins) and stage the packed
# tarball into services/trex/plugin-artifacts/ so the trex image bakes it in via the
# existing plugin-artifacts extract step. Reproducible counterpart to the CI atlas job.
#
# The sub-plugins (network, notebook-plugin, strategus, studies) live in the
# trex-notebook submodule (plugins/atlas/trex-notebook) and are not published, so
# they are built from source; plugins/atlas references them via file: deps.
# The build list is plugins/atlas/scripts/builds.js.
# results-viewer is consumed prebuilt from GitHub Packages (@ohdsi/results-viewer)
# with its WebR/shinylive runtime included, so no R toolchain is needed here.
#
# Requires a GitHub token with read:packages (public @ohdsi/atlas3, @ohdsi/atlas-ui,
# @ohdsi/pythia-* still need auth on GitHub Packages). Reads GITHUB_TOKEN or, locally,
# falls back to `gh auth token`.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

# The Atlas3 sub-plugins come from the trex-notebook submodule pinned here. It is a
# SECOND checkout of that repo: plugins/ui/libs/react-notebook stays on the older,
# single-package commit that the portal's webr-notebook builds against, while this one
# tracks the restructured monorepo. Keeping it out of plugins/ui also keeps its deps
# out of that bun workspace.
SUBMODULE="plugins/atlas/trex-notebook"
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

echo "[build-atlas] Ensuring trex-notebook submodule is checked out..."
git submodule update --init --recursive "$SUBMODULE"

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
