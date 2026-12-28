# Sibyl studies execution

Compose and Helm use the Sibyl-published studies worker when the
`studies` profile or `dataflowWorker.studies.enabled` is enabled. Its version
is independent of the D2E tag. Compose mirrors must include
`sibyl-d2e-studies-worker` under `DOCKER_IMAGE_PREFIX`. For a custom registry
or rollback, set the full image reference in `SIBYL_STUDIES_WORKER_IMAGE`
(Compose) or `sibylStudiesWorkerImage` (Helm).

Use the canonical queue and existing TREX deployments. Keep optional alias
registration disabled. The Sibyl release's `studies-worker.json` records the
image digest and private flow hashes. The [npm pins](pins.json) still serve
TREX packaging and the retained D2E worker builds. They do not select code
in the Sibyl image.

Before switching, save the previous image by digest, pause scheduling and
submissions, and drain the studies queue. Replace all studies pollers
together. Check worker health and deployment history before resuming. To
roll back, repeat the drain and set the image override to the saved digest.
Clearing the override selects the Sibyl default.

## Retained D2E worker builds and historical pilot

The `worker-studies` and `worker-studies-sibyl` targets remain available
during the transition. The following pilot instructions concern those
D2E-built images.

## Discovery runtime

Discovery pins Prefect 3.9.9 and omits the database dependencies that
D2E loads when resolving credentials. The studies launcher runs the Discovery
parent with HADES' pinned Prefect 3.9.9 and Ibis. It keeps the current package
directory and its manifest, so the child still runs in the isolated Python
3.13 Bunny environment. The offline image check uses the same launcher to
load the DAO and compare Prefect versions with the process worker.

## Build and verify

Use a normal D2E checkout, Python 3.12 or 3.13, and Docker BuildKit. The
preparation step needs HTTPS access to registry.npmjs.org. No Sibyl checkout
or registry credentials are required for these downloads. From the repository root run

```sh
worker=services/alp-dataflow-gen-worker
candidate="$worker/sibyl"
python3 "$candidate/artifacts.py"
python3 "$candidate/test_candidate.py"
python3 "$candidate/deployment.py"
image=ghcr.io/ohdsi/d2e-dataflow-gen-worker-studies-sibyl
tag="$image:$(git rev-parse --short=12 HEAD)"
docker buildx build . -f "$worker/Dockerfile" --target worker-studies-sibyl \
  --secret id=github_pat,env=GITHUB_PAT --load -t "$tag"
docker run --rm --network none --entrypoint python3 "$tag" /app/sibyl/deployment.py --smoke
```

The builder downloads the two npm tarballs, verifies both digests and checks
the embedded names, versions, commands and flow inventories before staging.
The deployment version is the npm version. The tests compare the old request schemas and verify that only the
launch commands differ. The image inherits both locked runtimes. Its offline smoke
test checks each runtime input against the corresponding baked environment and
imports all three candidate entry points. A mismatch requires a reviewed pin or
runtime update. Do not bypass it by regenerating hashes from a failing build.

The [CI workflow](../../../.github/workflows/sibyl-studies-candidate.yml)
repeats the digest and compatibility checks. Manual dispatch with
`build_worker` also builds the full image without publishing it. On relevant pushes to develop, CI publishes a sha-<commit> tag to GHCR after the offline smoke test. Record the
registry digest from the job summary and pass the full immutable reference
`ghcr.io/ohdsi/d2e-dataflow-gen-worker-studies-sibyl@sha256:<digest>` to the
separate worker rollout. The image digest and npm package digests have
different purposes. Never use a floating image tag for the rollout.

## Isolated registration and rollback

Leave production routing unchanged. Use an isolated Prefect process pool with
the existing legacy deployments. Ensure **every** worker polling its studies
queue runs the verified candidate image before registering a candidate. Legacy
images cannot execute the candidate command. Do not set any development overlay.

The plan command above is offline. To create a candidate only after approval,
set PREFECT_API_URL and the authentication environment for that isolated Prefect
server, then run the following from the same verified build directory. Serialize
registration operations since Prefect uses an upsert API.

```sh
python3 "$candidate/deployment.py" --register strategus_plugin --pool process-pool
```

The script reuses the legacy flow ID and creates a separate paused deployment
with no schedules. It verifies the readback and prints the deployment UUID.
It refuses a conflicting existing candidate. Registration is per flow. Keep
discovery unregistered until its own review, so Relay polling stays with its
current owner.

| Deployment | Archive |
| --- | --- |
| strategus_plugin/sibyl_strategus_plugin | sibyl-hades-flow |
| cohort_generator_plugin/sibyl_cohort_generator_plugin | sibyl-hades-flow |
| cohort_discovery_plugin/sibyl_cohort_discovery_plugin | sibyl-cohort-discovery-flow |

For the separate D02 route use the verified Strategus deployment UUID and
`packages["sibyl-hades-flow"].sha256` in pins.json. The launcher checks
`job_variables.env.SIBYL_FLOW_SHA256`, the actual run's deployment, command,
queue, pool, pin, entry point and scheduling state before execution. A nonempty
`PREFECT__FLOW_ENTRYPOINT` must match the selected flow exactly. It verifies
the archive again, runs from a private extraction with the matching baked Pixi
environment and refuses cache fallback. No plugin_artifact download or worker
pre-warming is needed. Other commands still use the unchanged D2E launcher.

Before any route approval compare synthetic outputs with the legacy job,
exercise cancellation and confirm that a wrong digest fails. To roll back,
stop new candidate dispatch and let existing runs finish on their original
worker. Restore the legacy route and image. Keep historical deployment IDs,
artifacts and results available. Do not replay jobs or transfer schedules.

## Startup registration

After selecting the candidate image, set `SIBYL_REGISTER_ALL=true` in Compose
or `--set sibylRegisterAll=true` in Helm. Enable on one studies worker first.
Startup waits for TREX registration and creates missing paused deployments.
An incompatible existing deployment or exhausted retries stop startup.
Turning this off leaves existing deployments intact and creates no schedules.

## Compare execution and rollback

Run only against a disposable D2E instance with the candidate image, all three
paused candidates, the original deployments and synthetic data. Disable
schedules in the fixture. Each case runs three times and writes results.
For normal Strategus mode, inject a short-lived synthetic user's Authorization
header via `D2E_AUTHORIZATION` and, when applicable, `D2E_THIRD_PARTY_TOKEN`
and `D2E_THIRD_PARTY_REFRESH_TOKEN`. Use only a trusted isolated Prefect
endpoint. The harness uses the jobplugins input format and cleans it up after
five minutes or earlier on exit. No credentials belong in the fixture.
Use a fixed existing cohortDefinitionId and deterministic study inputs.
Provide a JSON object mapping each original flow name to its Prefect parameters.
Use an executable snapshot reader accepting the original flow name and run UUID.
It must verify fresh output for that run and emit a nonempty JSON object or
array of sorted scientific results (Strategus) or cohort membership and dates
(cohort generator). Do not return a success flag or reuse an earlier table.
The reader is site specific because result stores and credentials differ.
Discovery reads the run's Prefect artifact directly, ignoring only generatedAt.

```sh
python3 "$candidate/parity.py" --isolated-synthetic \
  --parameters /fixtures/parameters.json --snapshot /fixtures/read-results
```

The harness checks all three deployment pairs before dispatch, then compares
baseline, candidate and rollback outputs and re-reads the original deployment.
Keep the nine run IDs as evidence. Failure stops further submissions. A timeout
does not cancel a running job. Check it before rerunning. This validates routing
back to the original deployment while the candidate image still supports both
implementations. Use the pre-cutover worker for this test. Supply three equivalent synthetic
Relay tasks with distinct IDs on a dedicated test endpoint. Never poll live Relay.

## Standard worker cutover

1. Require successful synthetic comparisons for all three flows and a saved
   previous image by digest. Reconcile open Relay tasks, pause submissions and
   scheduling, drain running and queued jobs, and record IDs, schedule settings,
   next fire times and historical result counts.
2. Replace every studies poller together. Clear the pilot image override and
   select the standard release or pin its digest explicitly. Use the canonical
   route, with registration disabled. No deployment upserts, schedule copies
   or Relay ownership changes are necessary. Existing TREX plugin_artifact
   metadata no longer selects executable code for these three deployments.
   The worker checks identity and entrypoint before launching a private copy.
3. Submit one synthetic run per canonical deployment. Confirm its original ID,
   expected package SHA in worker logs, result visibility and unchanged history.
   Restore scheduling and submissions. Verify exactly one next fire per schedule.
4. On drift, pause and drain again, restore all previous worker digests and
   configuration together and reconcile results before resuming. Do not replay
   any run automatically. The legacy route alias alone cannot restore old code.
