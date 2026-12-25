# Optional Sibyl studies worker

This is an opt-in candidate for isolated synthetic validation. Building it creates
no Prefect deployments or schedules and changes no routes. Keep the default
`worker-studies` target and the legacy registrations available for rollback.
The pins refer to source candidates from [Sibyl #67](https://github.com/OHDSI/Sibyl/pull/67).
They do not represent an approved production release.

## Build and verify

Use a normal D2E checkout, Python 3.12 or 3.13, Git, Docker BuildKit and a Sibyl
checkout containing the commit in [pins.json](pins.json). The D2E checkout must
contain the pinned adapter commit too. Use `git fetch origin <commit>` in the
corresponding checkout if an object is missing. From the D2E repository root run

```sh
worker=services/alp-dataflow-gen-worker
candidate="$worker/sibyl"
python3 "$candidate/artifacts.py" --sibyl ../Sibyl --d2e .
python3 "$candidate/test_candidate.py"
python3 "$candidate/deployment.py"
image=ghcr.io/ohdsi/d2e-dataflow-gen-worker-studies-sibyl
tag="$image:$(git rev-parse --short=12 HEAD)"
docker buildx build . -f "$worker/Dockerfile" --target worker-studies-sibyl \
  --secret id=github_pat,env=GITHUB_PAT --load -t "$tag"
docker run --rm --network none --entrypoint python3 "$tag" /app/sibyl/deployment.py --smoke
```

The builder reads committed Git objects, invokes Sibyl's own packager and verifies
the resulting scoped package names, versions, entry points and full archive
digests. The tests compare the old request schemas and verify that only the
launch commands differ. The image inherits both legacy groups. Its offline smoke
test checks each runtime input against the corresponding baked environment and
imports all three candidate entry points. A mismatch requires a reviewed pin or
runtime update. Do not bypass it by regenerating hashes from a failing build.

The [CI workflow](../../../.github/workflows/sibyl-studies-candidate.yml)
reproduces the source and compatibility checks. Manual dispatch with
`build_worker` also builds the full image without publishing it. After release
approval only, publish the tested tag with `docker push "$tag"`. Record the
returned registry digest and pass the full immutable reference
`ghcr.io/ohdsi/d2e-dataflow-gen-worker-studies-sibyl@sha256:<digest>` to the
separate worker rollout. The image digest and scoped package digests have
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
| strategus_plugin/sibyl_strategus_plugin | @ohdsi/sibyl-hades-flow |
| cohort_generator_plugin/sibyl_cohort_generator_plugin | @ohdsi/sibyl-hades-flow |
| cohort_discovery_plugin/sibyl_cohort_discovery_plugin | @ohdsi/sibyl-cohort-discovery-flow |

For the separate D02 route use the verified Strategus deployment UUID and
`packages["sibyl-hades-flow"].sha256` in pins.json. The launcher checks
`job_variables.env.SIBYL_FLOW_SHA256`, the actual run's deployment, command,
queue, pool, pin, entry point and scheduling state before execution. It verifies
the archive again, runs from a private extraction with the matching baked Pixi
environment and refuses cache fallback. No plugin_artifact download or worker
pre-warming is needed. Other commands still use the unchanged D2E launcher.

Before any route approval compare synthetic outputs with the legacy job,
exercise cancellation and confirm that a wrong digest fails. To roll back,
stop new candidate dispatch and let existing runs finish on their original
worker. Restore the legacy route and image. Keep historical deployment IDs,
artifacts and results available. Do not replay jobs or transfer schedules.
