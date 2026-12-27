#!/usr/bin/env bash
# Run from the selected package so its imports and Bunny manifest stay local.
set -euo pipefail
package="${1#sibyl-}"
program="$2"
shift 2
case "$package" in
  cohort-discovery-flow)
    # Discovery beta.1 lacks the D2E DAO dependencies and uses a newer
    # Prefect event protocol. Share the worker's pinned HADES interpreter
    # for the parent only. The child still selects Discovery's Bunny env.
    program="/var/lib/d2e-flows/hades-flow/baked/.pixi/envs/default/bin/$program"
    ;;
  hades-flow) ;;
  *) echo "Unknown studies package: $package" >&2; exit 1 ;;
esac
exec pixi run --as-is -e default --manifest-path "$PWD/pyproject.toml" "$program" "$@"
