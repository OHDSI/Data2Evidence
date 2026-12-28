#!/usr/bin/env bash
# End-to-end test of run-flow.sh's per-run overlay (D2E_FLOWS_RUN_OVERLAY).
# Runs INSIDE a throwaway container of the worker image, against this checkout's
# run-flow.sh: a real Prefect server and process worker run a probe flow that
# exists only in the overlay, using the baked d2e-flows env.
#
#   docker run --rm -v "$PWD/services/alp-dataflow-gen-worker:/src:ro" \
#     --entrypoint bash ghcr.io/ohdsi/d2e-dataflow-gen-worker:develop \
#     /src/test-run-flow-overlay.sh
#
# Checks: request validation; the overlaid code runs (new module + an
# overridden existing file) from a private copy; the baked dir is unchanged;
# the copy is removed after the run and after a cancellation; a run without
# the variable runs the baked code exactly as before.
set -uo pipefail

src="$(cd "$(dirname "$0")" && pwd)"
baked=/var/lib/d2e-flows/d2e-flows/baked
if [ ! -d /opt/worker ] || [ ! -d "$baked" ]; then
  echo "run this inside the d2e-dataflow-gen-worker image (see header)" >&2
  exit 2
fi
install -m 0755 "$src/run-flow.sh" /app/run-flow.sh

fails=0
ok() { echo "ok   - $1"; }
nok() { echo "FAIL - $1"; fails=$((fails + 1)); }
check() { local d="$1"; shift; if "$@"; then ok "$d"; else nok "$d"; fi; }

dev="$(mktemp -d)"
runs_tmp=/var/lib/d2e-flows/.runs

# --- 1. request validation (fails before any provisioning or pixi call) -----
expect_refusal() { # $1 = D2E_FLOWS_RUN_OVERLAY value, $2 = expected message, [$3 = dev dir]
  local out rc
  out="$(env -u PREFECT__FLOW_RUN_ID -u PREFECT_API_URL D2E_FLOWS_DEV_DIR="${3-$dev}" \
    D2E_FLOWS_RUN_OVERLAY="$1" /app/run-flow.sh d2e-flows 2>&1)"; rc=$?
  [ "$rc" -ne 0 ] && printf '%s' "$out" | grep -q "$2"
}
long_id="$(printf 'a%.0s' $(seq 65))"
for bad in "runs/../x" "runs/.." "runs/." "runs/" "foo/bar" "runs/a/b" "runs/a b" \
           "runs/x;id" "../runs/x" "runs/$long_id" "/runs/x"; do
  check "rejects D2E_FLOWS_RUN_OVERLAY='$bad'" expect_refusal "$bad" "invalid D2E_FLOWS_RUN_OVERLAY"
done
check "rejects a run overlay without a directory for the plugin" \
  expect_refusal "runs/absent-1" "has no directory for plugin"
check "rejects a run overlay on a worker without D2E_FLOWS_DEV_DIR" \
  expect_refusal "runs/x" "no D2E_FLOWS_DEV_DIR" ""

# --- 2. real Prefect server + process worker --------------------------------
export PREFECT_HOME="$(mktemp -d)"
export PREFECT_API_URL=http://127.0.0.1:4200/api
export PREFECT_SERVER_ANALYTICS_ENABLED=false
P="pixi run --manifest-path /opt/worker/pyproject.toml"
logs="$(mktemp -d)"
$P prefect server start --host 127.0.0.1 --port 4200 >"$logs/server.log" 2>&1 &
for _ in $(seq 90); do curl -fs "$PREFECT_API_URL/health" >/dev/null 2>&1 && break; sleep 1; done
curl -fs "$PREFECT_API_URL/health" >/dev/null || { echo "prefect server did not start"; tail -20 "$logs/server.log"; exit 1; }
$P prefect work-pool create process-pool --type process >/dev/null
D2E_FLOWS_DEV_DIR="$dev" $P prefect worker start --pool process-pool --type process \
  --name overlay-test >"$logs/worker.log" 2>&1 &

api() { # METHOD PATH [JSON]
  curl -fsS -X "$1" "$PREFECT_API_URL$2" -H 'content-type: application/json' ${3:+-d "$3"}
}
jget() { python3 -c 'import json,sys; v=json.load(sys.stdin)
for k in sys.argv[1].split("."): v=v[k] if not k.isdigit() else v[int(k)]
print(v)' "$1"; }

# /health answers before the API does; retry the first write.
flow_id=""
for _ in $(seq 30); do
  flow_id="$(api POST /flows/ '{"name":"overlay_probe"}' 2>/dev/null | jget id 2>/dev/null)" && break
  sleep 2
done
[ -n "$flow_id" ] || { echo "cannot create a flow on the test server"; exit 1; }
dep_id="$(api POST /deployments/ "{\"name\":\"overlay_probe\",\"flow_id\":\"$flow_id\",
  \"entrypoint\":\"flows.overlay_probe.flow.probe\",\"work_pool_name\":\"process-pool\",
  \"enforce_parameter_schema\":false,
  \"job_variables\":{\"command\":\"/app/run-flow.sh d2e-flows\"}}" | jget id)"
[ -n "$dep_id" ] || { echo "cannot create the test deployment"; exit 1; }

# Overlay: a module the baked plugin does not have, plus an override of an
# existing baked file (_shared_flow_utils/__init__.py) the probe reads.
ov="$dev/runs/t1/d2e-flows"
mkdir -p "$ov/flows/overlay_probe" "$ov/_shared_flow_utils"
cp "$baked/_shared_flow_utils/__init__.py" "$ov/_shared_flow_utils/__init__.py"
echo 'RUN_OVERLAY_MARKER = "overridden-by-run-overlay"' >>"$ov/_shared_flow_utils/__init__.py"
cat >"$ov/flows/overlay_probe/flow.py" <<'EOF'
import time

from prefect import flow

import _shared_flow_utils


@flow(log_prints=True)
def probe(sleep_s: int = 0):
    print(f"OVERLAY_PROBE file={__file__} "
          f"marker={getattr(_shared_flow_utils, 'RUN_OVERLAY_MARKER', None)}")
    time.sleep(sleep_s)
EOF
# Overlay entries that must never reach the copy.
mkdir -p "$ov/.pixi/envs/default"; echo poison >"$ov/.pixi/envs/default/POISON"
echo poison >"$ov/pyproject.toml"

snapshot() { # content of every baked file outside the env, and the env list
  # (the env itself gets interpreter .pyc writes on any run, overlay or not;
  # link counts/sizes of dirs change with overlayfs copy-up, so compare content)
  (cd "$baked" && find . -path ./.pixi/envs -prune -o -type f -print0 | sort -z | xargs -0 sha256sum
   find . -type l -print | sort; ls -A .pixi/envs; [ ! -e .pixi/envs/default/POISON ] && echo clean)
}
before="$(snapshot)"

run_flow() { # $1 = job_variables JSON, [$2 = parameters JSON] -> prints run id
  local params="${2:-}"; [ -n "$params" ] || params='{}'
  api POST "/deployments/$dep_id/create_flow_run" \
    "{\"name\":\"t-$RANDOM\",\"parameters\":$params,\"job_variables\":$1}" | jget id
}
no_flow_procs() { # no process is running `prefect flow-run execute`
  python3 - <<'EOF'
import os, sys
needle = b"flow-run\0" + b"execute"
for pid in filter(str.isdigit, os.listdir("/proc")):
    try:
        if needle in open(f"/proc/{pid}/cmdline", "rb").read():
            sys.exit(1)
    except OSError:
        pass
EOF
}
wait_state() { # $1 = run id, $2 = timeout s -> prints final state type
  local s=""
  for _ in $(seq "$2"); do
    s="$(api GET "/flow_runs/$1" | jget state.type)"
    case "$s" in COMPLETED|FAILED|CRASHED|CANCELLED) break ;; esac
    sleep 1
  done
  echo "$s"
}
run_logs() { api POST /logs/filter "{\"logs\":{\"flow_run_id\":{\"any_\":[\"$1\"]}},\"limit\":200}" \
  | python3 -c 'import json,sys; [print(l["message"]) for l in json.load(sys.stdin)]'; }
copies_gone() { # the watcher polls every 5s
  for _ in $(seq 20); do [ -z "$(ls -A "$runs_tmp" 2>/dev/null)" ] && return 0; sleep 1; done
  return 1
}

# 2a. overlay run
r1="$(run_flow '{"env":{"D2E_FLOWS_RUN_OVERLAY":"runs/t1"}}')"
s1="$(wait_state "$r1" 240)"
l1="$(run_logs "$r1")"
check "overlay run COMPLETED (got $s1)" [ "$s1" = COMPLETED ]
check "probe log line comes from the private copy" \
  grep -q "OVERLAY_PROBE file=$runs_tmp/t1\.[A-Za-z0-9]*/d2e-flows/flows/overlay_probe/flow.py" <<<"$l1"
check "overridden existing file is the one imported" grep -q "marker=overridden-by-run-overlay" <<<"$l1"
check "worker logged the RUN OVERLAY line" grep -q "run-flow: RUN OVERLAY runs/t1 applied" "$logs/worker.log"
check "private copy removed after the run" copies_gone
baked_unchanged() {
  local now; now="$(snapshot)"
  [ "$before" = "$now" ] && return 0
  diff <(printf '%s\n' "$before") <(printf '%s\n' "$now") | head -20
  return 1
}
check "baked dir unchanged (no overlay files, no poison)" baked_unchanged
check "baked dir has no overlay_probe" [ ! -e "$baked/flows/overlay_probe" ]
check "overlay source left in place for its owner to remove" [ -f "$ov/flows/overlay_probe/flow.py" ]

# 2b. no variable: exactly today's path -> the probe only exists in the overlay
r2="$(run_flow '{}')"
s2="$(wait_state "$r2" 240)"
check "run without D2E_FLOWS_RUN_OVERLAY uses the baked code (probe missing -> $s2)" \
  [ "$s2" = CRASHED ] || [ "$s2" = FAILED ]
check "no private copy made for it" [ -z "$(ls -A "$runs_tmp" 2>/dev/null)" ]

# 2c. a missing overlay fails the run instead of silently running baked code
r3="$(run_flow '{"env":{"D2E_FLOWS_RUN_OVERLAY":"runs/missing"}}')"
s3="$(wait_state "$r3" 120)"
check "run with a missing overlay does not complete ($s3)" [ "$s3" = CRASHED ] || [ "$s3" = FAILED ]

# 2d. cancellation: the worker signals the run's pid; the flow stops and the
# copy is removed.
r4="$(run_flow '{"env":{"D2E_FLOWS_RUN_OVERLAY":"runs/t1"}}' '{"sleep_s":600}')"
for _ in $(seq 120); do run_logs "$r4" | grep -q OVERLAY_PROBE && break; sleep 1; done
api POST "/flow_runs/$r4/set_state" '{"state":{"type":"CANCELLING"},"force":true}' >/dev/null
s4="$(wait_state "$r4" 90)"
check "cancelled overlay run ends CANCELLED ($s4)" [ "$s4" = CANCELLED ]
check "no flow process left running" no_flow_procs
check "private copy removed after cancellation" copies_gone
check "baked dir still unchanged" baked_unchanged

echo "--- worker log (run-flow lines)"; grep "run-flow" "$logs/worker.log" || true
if [ "$fails" -ne 0 ]; then
  echo "$fails check(s) failed"; tail -40 "$logs/worker.log"; exit 1
fi
echo "all checks passed"
