# Single-site Strategus pilot

This pilot requires the saved pre-cutover dual-package validation image by digest. Both current image targets use Sibyl for all studies. Do not switch production traffic. A pilot requires an approved Sibyl release and a D2E dual-package studies worker built and verified by D01. A checkout, an image tag or a successful render alone cannot qualify a site.

The switch controls new Portal graph and Jupyter kernel submissions for one canonical Portal dataset UUID in one Trex installation. Dataset tokens are resolved before selection. Upload, drop and schema administration remain on their existing routes. Atlas loads the five prebuilt Sibyl plugins from npmjs. The routing switch leaves result handling, cohort generation, discovery, Relay and schedules unchanged. This pilot is on demand only. Sites using Strategus schedules must wait for a separate reviewed schedule migration.

| Compose setting | Helm value on d2e-services | Purpose |
|---|---|---|
| SIBYL_STRATEGUS_ROUTE | sibylStrategusRoute | Default `canonical` (`legacy` remains an alias for the same deployment), maintenance `paused:<dataset-uuid>`, pilot `sibyl:<dataset-uuid>:<deployment-uuid>:<package-sha256>` |
| SIBYL_STUDIES_WORKER_IMAGE | sibylStudiesWorkerImage | Empty by default. Use the approved repository and image index digest below |

For an isolated validation stack, Compose and Helm also accept
`ghcr.io/ohdsi/sibyl-d2e-studies-worker@sha256:<image-digest>`. Pin the
multi-platform index from the Sibyl release. Use the private
`sibyl-hades-flow` hash in the worker’s `/app/sibyl/pins.json` for any
alias deployment. The npm archive has different contents. Verify that the
deployment matches the installed hash before dispatch. Existing aliases
are create-only and cannot be silently updated. Test in an isolated stack
with fresh aliases. Switching the dataset route alone cannot roll back
the worker or isolate other consumers of the studies queue.

The following historical dual-package pilot uses
`ghcr.io/ohdsi/d2e-dataflow-gen-worker-studies-sibyl@sha256:<image-digest>`.
Keep the old image and matching configuration for rollback.


Use the Compose `studies` profile or enable Helm `dataflowWorker.studies.enabled`. Set these values only on the consenting isolated installation. Keep a copy of the previous rendered configuration, immutable image digests, deployment IDs, schedules, active and scheduled run IDs, and historical result counts under the site's change record.

The standard studies worker runs the pinned Sibyl package on the original
deployment. Switching the route alone does not switch implementation.
Rollback requires the previous image digest. See the
[worker cutover](../../../../services/alp-dataflow-gen-worker/sibyl/README.md).

## Before dispatch

1. Confirm site and dataset approval, D01 launcher, runtime, driver and package verification, and compatibility with the pinned client. Record the approved image digest and the **package** digest from the reviewed [`sibyl-hades-flow` pin](../../../../services/alp-dataflow-gen-worker/sibyl/pins.json) separately.
2. Quiesce all submitters to the studies queue, including direct Prefect clients. Set the route to `paused:<dataset-uuid>` on Trex and confirm new requests for this dataset are rejected. This switch alone does not stop other clients. Wait for all scheduled, queued, running, retrying, cancelling and publishing work to settle on the original workers. Reconcile run IDs and late results. Keep the queue drained throughout worker replacement.
3. Replace the single studies worker in place with the dual-package image, leaving dispatch paused. Do not create another worker or queue. No dev overlay or local build override is permitted. Check the actual running image digest in Docker or Kubernetes, the verified package digest inside the worker and the Prefect pollers for `process-pool/studies`. Block unscoped pool pollers and legacy workers from joining this queue. Freeze autoscaling and deployment edits. The gateway checks queue readiness on every submission but Prefect readiness alone cannot identify the polling image.
4. Use D01's create-only registration for `strategus_plugin/sibyl_strategus_plugin`. Confirm it is paused and has no schedules. Independently record its approved ID. Export the deployment from Prefect by ID. Supply the following local JSON inventory to the read-only gate. Insert the deployment object in full, omitting any unrelated private fields. Never commit the inventory.

```json
{
  "site": "<site>", "datasetId": "<canonical UUID>", "approval": "<change record>",
  "deployment": {},
  "previous": {"id": "<legacy deployment>", "image": "<original digest>", "schedules": [], "resultCount": 0},
  "activeRunIds": [],
  "onlineStudiesWorkers": ["<only worker name>"],
  "workers": [{"name": "<only worker name>", "image": "<running image with digest>", "installedSha256": "<verified package digest>"}],
  "queueStatus": "READY"
}
```

From this directory run the following with the independently approved route and image.

```sh
deno run --no-config --allow-read=inventory.json check-study-switch.ts inventory.json "$SITE" "$ROUTE" "$IMAGE"
```

The gate checks the supplied inventory offline. Verify its freshness and completeness against Prefect and the actual orchestrator before changing the route. On any discrepancy remain paused.

## Observation and rollback

Change only the route to the approved pilot value. Confirm a synthetic kernel request and a graph request produce exactly one run ID each on the pinned deployment, with the expected permissions, module outputs, counts and estimates. Check cancellation, result viewing, storage reimport, existing client access and historical counts. Confirm another dataset still selects the original deployment. Watch worker identity continuously. Do not expand on a missing result, mixed worker fleet, duplicate submission, permission change or unexplained scientific difference.

To roll back, quiesce submitters again and set the pilot dataset to paused. Retain the dual-package image until every existing run finishes on its original version. Reconcile responses lost after dispatch against Prefect IDs and uploaded results before any manual decision. Never automatically replay a run or Relay task. Verify the original deployment and image pins, restore the saved worker configuration and finally set the route to legacy. Verify a new synthetic submission targets the original ID and historical results are readable. Compare schedules with the original inventory. No candidate schedules should ever have been enabled. Retain both releases and the audit record.
