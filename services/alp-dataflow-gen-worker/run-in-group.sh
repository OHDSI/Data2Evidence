#!/usr/bin/env bash
# Runs a flow run's command so that cancelling the run stops all of it (#3870).
#
# Prefect cancels a flow run by signalling only the run's command (SIGTERM,
# then SIGKILL), while the flow itself runs further down:
#   pixi run -> prefect flow-run execute -> python -m prefect.engine (-> R ...)
# pixi exits on SIGTERM without passing it on, and since Prefect 3.9
# `prefect flow-run execute` starts the engine in a session of its own. So
# neither a signal to the command's pid nor one to a single process group
# reaches the engine, which then keeps running after the run shows Cancelled.
#
# This script starts the command in a new process group and, on SIGTERM or
# SIGINT, sends SIGTERM to every process group in the command's process tree,
# waits a short grace time, then sends SIGKILL to those groups. The tree is
# read before anything is signalled: once pixi exits, its children are
# re-parented to PID 1 and can no longer be traced back to this run.
#
# Callers exec this script, so it keeps their pid and gets Prefect's signals.
#
# Usage: run-in-group.sh <command> [args...]
# Exits with the command's own status.
set -uo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: run-in-group.sh <command> [args...]" >&2
  exit 2
fi

# Fields of /proc/<pid>/stat after the command name, which may contain spaces.
stat_fields() {
  local s
  s="$(cat "/proc/$1/stat" 2>/dev/null)" || return 1
  printf '%s\n' "${s##*) }"
}

# This script's own process group: the worker's, which must never be signalled.
read -r _ _ own_pgid _ <<< "$(stat_fields $$)"

setsid "$@" &
flow_pid=$!

# Process groups of the command and of every process below it. Read from /proc,
# as the worker images have no ps.
flow_groups() {
  local -A children=() groups=()
  local d pid ppid pgid fields
  for d in /proc/[0-9]*; do
    pid="${d#/proc/}"
    fields="$(stat_fields "$pid")" || continue
    read -r _ ppid _ <<< "$fields"
    children[$ppid]+=" $pid"
  done
  local queue=("$flow_pid") next=()
  while [ "${#queue[@]}" -gt 0 ]; do
    next=()
    for pid in "${queue[@]}"; do
      fields="$(stat_fields "$pid")" || continue
      read -r _ _ pgid _ <<< "$fields"
      if [ "$pgid" -gt 1 ] && [ "$pgid" != "$own_pgid" ]; then
        groups[$pgid]=1
      fi
      for d in ${children[$pid]:-}; do next+=("$d"); done
    done
    queue=("${next[@]+"${next[@]}"}")
  done
  echo "${!groups[@]}"
}

# The grace time stays below Prefect's own 30 s before it kills this script.
# Prefect's engine turns SIGTERM into a Crashed state, so a cancelled run shows
# Crashed for a few seconds before Prefect marks it Cancelled. Flows busy in R
# code (Strategus, Data Characterization) only react once the R call returns,
# so they usually need the SIGKILL.
stopping=
stop_flow() {
  trap '' TERM INT
  stopping=1
  local g groups
  groups="$(flow_groups)"
  echo "run-in-group: stopping process groups ${groups:-none} of flow process $flow_pid" >&2
  for g in $groups; do kill -TERM -- "-$g" 2>/dev/null; done
  sleep 10
  # Also any group started during the grace time that can still be traced.
  for g in $groups $(flow_groups); do kill -KILL -- "-$g" 2>/dev/null; done
}
trap stop_flow TERM INT

# A trapped signal interrupts wait, so wait again until the command is reaped,
# then exit with the command's own exit code.
while :; do
  wait "$flow_pid"
  rc=$?
  kill -0 "$flow_pid" 2>/dev/null || break
done
# If the command ended while stop_flow was running, the wait above only saw the
# signal (143/130); bash still holds the command's own status, so collect it.
if [ -n "$stopping" ]; then
  wait "$flow_pid" 2>/dev/null
  s=$?
  [ "$s" -ne 127 ] && rc=$s
fi
exit "$rc"
