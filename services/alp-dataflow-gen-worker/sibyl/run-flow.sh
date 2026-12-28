#!/usr/bin/env bash
# The worker image selects the implementation, never a caller-supplied flag.
set -euo pipefail
app="$(dirname "$0")"
mode=--stage-run
case "${1:-}" in
  hades-flow|cohort-discovery-flow)
    if [[ -f "$app/sibyl/canonical" ]]; then
      set -- "sibyl-$1" "${@:2}"
      mode=--stage-canonical
    fi ;;
esac
case "${1:-}" in
  sibyl-hades-flow|sibyl-cohort-discovery-flow) ;;
  sibyl-* ) echo "Unknown Sibyl package" >&2; exit 1 ;;
  *)
    if [[ -n "${SIBYL_FLOW_SHA256:-}" ]]; then
      echo "Cannot launch a legacy command with a candidate digest" >&2
      exit 1
    fi
    exec "$app/run-flow-legacy.sh" "$@" ;;

esac
if [[ $# != 1 || -n "${D2E_FLOWS_DEV_DIR:-}${D2E_FLOWS_RUN_OVERLAY:-}" ]]; then
  echo 'Sibyl candidates cannot use overlays or environment overrides' >&2
  exit 1
fi

# Private source, shared locked pixi env, same exec and cancellation semantics
# as the D2E per-run overlay. Candidate code never enters the mutable cache.
run_root="$(mktemp -d)"
launcher_pid=$$
(
  trap '' HUP INT TERM
  while kill -0 "$launcher_pid" 2>/dev/null; do sleep 5; done
  rm -rf -- "$run_root"
) </dev/null >/dev/null 2>&1 &
python3 -E "$app/sibyl/deployment.py" "$mode" "$1" "$run_root"
cd "$run_root/package"
# run-in-group.sh stops every process of the run when Prefect cancels it (#3870).
exec "$app/run-in-group.sh" "$app/sibyl/run-studies.sh" "$1" prefect flow-run execute
