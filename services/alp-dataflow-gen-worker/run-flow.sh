#!/usr/bin/env bash
# Per-flow-run launcher for the D2E process worker. The worker runs this
# directly as the flow run's command (argv[0]). On cancel, Prefect signals
# only this process, while the flow runs in child processes
# (pixi run -> prefect flow-run execute -> python -m prefect.engine).
# So the flow is started in its own process group, and SIGTERM/SIGINT are
# passed on to the whole group, followed by SIGKILL after a short grace time.
#
# Usage: run-flow.sh <plugin-short-name> [environment]
#   e.g. "run-flow.sh loyalty-score-flow", "run-flow.sh data-transformation-flow ner"
#
# Resolution order for the plugin's code+env:
#   1. The flow run's deployment carries job_variables.plugin_artifact
#      -> ensure that artifact is provisioned locally, run from its dir.
#   2. No artifact ref -> newest provisioned dir in the local cache
#      (baked release plugins land there at image build).
#
# Dev stacks only (inert unless D2E_FLOWS_DEV_DIR is set):
#   - Global overlay: $D2E_FLOWS_DEV_DIR/<plugin>/ is copied over the plugin dir
#     before EVERY run of that plugin (mutates the shared dir).
#   - Per-run overlay: a flow run whose env carries D2E_FLOWS_RUN_OVERLAY=runs/<id>
#     (set through the run's job_variables.env) runs from a private copy of the
#     plugin dir with $D2E_FLOWS_DEV_DIR/runs/<id>/<plugin>/ applied on top. The
#     copy reuses the provisioned pixi env and is removed when the run ends; the
#     shared plugin dir is never modified.
set -uo pipefail

name="${1:?usage: run-flow.sh <plugin-short-name> [environment]}"
env_override="${2:-}"
cache_root="${D2E_FLOWS_CACHE:-/var/lib/d2e-flows}"

dev_src=""
if [ -n "${D2E_FLOWS_DEV_DIR:-}" ] && [ -d "${D2E_FLOWS_DEV_DIR}/$name" ]; then
  dev_src="${D2E_FLOWS_DEV_DIR}/$name"
fi

# Per-run overlay request: validated up front, so a malformed or missing
# overlay fails the run instead of silently running the deployed code (which a
# test would mistake for its own edit).
run_id=""
run_src=""
if [ -n "${D2E_FLOWS_RUN_OVERLAY:-}" ]; then
  if [ -z "${D2E_FLOWS_DEV_DIR:-}" ]; then
    echo "ERROR: D2E_FLOWS_RUN_OVERLAY is set but this worker has no D2E_FLOWS_DEV_DIR (run overlays are dev-only)" >&2
    exit 1
  fi
  case "$D2E_FLOWS_RUN_OVERLAY" in
    runs/*) run_id="${D2E_FLOWS_RUN_OVERLAY#runs/}" ;;
  esac
  case "$run_id" in
    ""|.|*..*|*[!A-Za-z0-9._-]*) run_id="" ;;
  esac
  if [ -z "$run_id" ] || [ "${#run_id}" -gt 64 ]; then
    echo "ERROR: invalid D2E_FLOWS_RUN_OVERLAY (expected runs/<id>, id of 1-64 chars [A-Za-z0-9._-], no '..')" >&2
    exit 1
  fi
  run_src="${D2E_FLOWS_DEV_DIR}/runs/$run_id/$name"
  if [ ! -d "$run_src" ] || [ -L "$run_src" ]; then
    echo "ERROR: run overlay runs/$run_id has no directory for plugin '$name' under $D2E_FLOWS_DEV_DIR" >&2
    exit 1
  fi
fi

plugin_dir=""
artifact_json=""
if [ -n "${PREFECT__FLOW_RUN_ID:-}" ] && [ -n "${PREFECT_API_URL:-}" ]; then
  artifact_json="$(python3 - <<'EOF'
import json, os, urllib.request

def get(path):
    req = urllib.request.Request(os.environ["PREFECT_API_URL"] + path)
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.load(r)

try:
    run = get("/flow_runs/" + os.environ["PREFECT__FLOW_RUN_ID"])
    dep_id = run.get("deployment_id")
    if dep_id:
        dep = get("/deployments/" + dep_id)
        artifact = (dep.get("job_variables") or {}).get("plugin_artifact")
        if artifact:
            print(json.dumps(artifact))
except Exception as e:
    import sys
    print(f"run-flow: deployment lookup failed ({e}); using local cache", file=sys.stderr)
EOF
)"
fi

if [ -n "$artifact_json" ]; then
  if /app/provision-envs.sh --artifact "$artifact_json"; then
    sha="$(printf '%s' "$artifact_json" | python3 -c 'import json,sys; print(json.load(sys.stdin)["sha256"][:12])')"
    plugin_dir="$cache_root/$name/$sha"
  else
    echo "run-flow: artifact provisioning failed; falling back to local cache" >&2
  fi
fi

if [ -z "$plugin_dir" ] || [ ! -f "$plugin_dir/.d2e-env-ready" ]; then
  plugin_dir="$(ls -1dt "$cache_root/$name"/*/ 2>/dev/null | while read -r d; do
    [ -f "$d/.d2e-env-ready" ] && echo "${d%/}" && break
  done)"
fi

# Re-provision before running: a no-op when the ready-marker matches, but it
# applies stamp deltas — e.g. the HANA driver top-up when the image was baked
# without INSTALL_SQLALCHEMY_HANA and the worker runs with it enabled.
# The base stamp comes from the dir's own marker (artifact sha for artifact
# dirs, lockfile hash for baked dirs), minus any :hana suffix provision_dir
# re-derives from the current flag.
if [ -n "$plugin_dir" ] && [ -f "$plugin_dir/pyproject.toml" ] && [ -f "$plugin_dir/.d2e-env-ready" ]; then
  stamp="$(sed 's/:hana$//' "$plugin_dir/.d2e-env-ready")"
  /app/provision-envs.sh --dir "$plugin_dir" "$stamp" || {
    echo "ERROR: provisioning check failed for $plugin_dir" >&2; exit 1; }
fi

if [ -z "$plugin_dir" ]; then
  echo "ERROR: no provisioned environment found for plugin '$name' under $cache_root" >&2
  exit 1
fi

if [ -n "$dev_src" ]; then
  echo "run-flow: DEV OVERRIDE — overlaying $dev_src onto $plugin_dir" >&2
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --exclude '.pixi/' --exclude '.d2e-env-ready' "$dev_src"/ "$plugin_dir"/
  else
    (cd "$dev_src" && tar -cf - --exclude='.pixi' --exclude='.d2e-env-ready' .) | (cd "$plugin_dir" && tar -xf -)
  fi || { echo "ERROR: dev overlay from $dev_src failed" >&2; exit 1; }
fi

# --frozen re-checks the env against the lockfile (a no-op once provisioned).
pixi_mode="--frozen"

if [ -n "$run_src" ]; then
  # Private copy of the plugin dir on the cache filesystem. Source files are
  # copied (at most tens of MB); the heavy pixi env is not: the copy gets its
  # own .pixi/ whose envs/ is a symlink to the provisioned envs, and pixi runs
  # with --as-is (--frozen --no-install) so it never installs into, or
  # re-validates, the shared env through that link. Files pixi writes into
  # .pixi/ itself (.gitignore etc.) land in the private copy.
  runs_tmp="${D2E_FLOWS_RUN_TMP:-$cache_root/.runs}"
  mkdir -p "$runs_tmp" || { echo "ERROR: cannot create $runs_tmp" >&2; exit 1; }
  # Copies of runs whose launcher was killed outright (container stop) are not
  # reaped; drop any not touched for two days (live ones are touched below).
  find "$runs_tmp" -mindepth 1 -maxdepth 1 -mmin +2880 -exec rm -rf {} + 2>/dev/null || true
  run_root="$(mktemp -d "$runs_tmp/$run_id.XXXXXX")" || {
    echo "ERROR: cannot create a run directory under $runs_tmp" >&2; exit 1; }
  run_dir="$run_root/$name"
  run_fail() { echo "ERROR: $*" >&2; rm -rf "$run_root"; exit 1; }
  mkdir "$run_dir" || run_fail "cannot create $run_dir"
  (cd "$plugin_dir" && tar -cf - --exclude=./.pixi --exclude=./.d2e-env-ready \
      --exclude=./.d2e-provision.lock --exclude=__pycache__ .) | (cd "$run_dir" && tar -xf -) \
    || run_fail "copying $plugin_dir for the run overlay failed"
  mkdir "$run_dir/.pixi" && ln -s "$plugin_dir/.pixi/envs" "$run_dir/.pixi/envs" \
    || run_fail "linking the pixi env of $plugin_dir failed"
  # Source only: the manifest and lockfile stay those of the provisioned env.
  (cd "$run_src" && tar -cf - --exclude=./.pixi --exclude=./.d2e-env-ready \
      --exclude=./.d2e-provision.lock --exclude=./pyproject.toml --exclude=./pixi.lock .) \
    | (cd "$run_dir" && tar -xf -) \
    || run_fail "applying run overlay $run_src failed"
  echo "run-flow: RUN OVERLAY runs/$run_id applied to a private copy of $plugin_dir at $run_dir" >&2
  # The flow is started below exactly as in a normal run, so its signals and
  # exit status are those of a normal run (the worker kills this script's pid on
  # cancellation, escalating to SIGKILL). A detached watcher removes the copy
  # once this script's pid is gone, which also covers SIGKILL.
  launcher_pid=$$
  (
    trap '' HUP INT TERM
    while kill -0 "$launcher_pid" 2>/dev/null; do
      touch "$run_root" 2>/dev/null
      sleep 5
    done
    rm -rf "$run_root"
  ) </dev/null >/dev/null 2>&1 &
  plugin_dir="$run_dir"
  pixi_mode="--as-is"
fi

manifest="$plugin_dir/pyproject.toml"
# HANA support lives inside the default env (provision-envs pip-installs the
# driver there); named env overrides (e.g. ner) come from the deployment command.
env_name="${env_override:-default}"

cd "$plugin_dir"
# The dual-source studies image must support rollback to D2E Discovery too.
if [[ "$name" == cohort-discovery-flow && "$env_name" == default && -x /app/sibyl/run-studies.sh ]]; then
  exec /app/sibyl/run-studies.sh "$name" prefect flow-run execute
fi

# setsid makes the flow the leader of a new process group, so its pid is also
# the group id. The engine and anything it starts (R included) stay in that group.
setsid pixi run $pixi_mode -e "$env_name" --manifest-path "$manifest" prefect flow-run execute &
flow_pid=$!

# SIGTERM the whole group, then SIGKILL whatever is left after the grace time,
# which stays below Prefect's own 30 s before it kills this script.
# Prefect's flow engine turns SIGTERM into a Crashed state, so a cancelled run
# shows Crashed for a few seconds before Prefect marks it Cancelled. Flows busy
# in R code (Strategus, Data Characterization) only react once the R call
# returns, so they usually need the SIGKILL.
stopping=
stop_flow() {
  trap '' TERM INT
  stopping=1
  echo "run-flow: stopping flow process group $flow_pid" >&2
  kill -TERM -- "-$flow_pid" 2>/dev/null
  sleep 10
  kill -KILL -- "-$flow_pid" 2>/dev/null
}
trap stop_flow TERM INT

# A trapped signal interrupts wait, so wait again until the flow is reaped,
# then exit with the flow's own exit code.
while :; do
  wait "$flow_pid"
  rc=$?
  kill -0 "$flow_pid" 2>/dev/null || break
done
# If the flow ended while stop_flow was running, the wait above only saw the
# signal (143/130); bash still holds the flow's own status, so collect it.
if [ -n "$stopping" ]; then
  wait "$flow_pid" 2>/dev/null
  s=$?
  [ "$s" -ne 127 ] && rc=$s
fi
exit "$rc"
