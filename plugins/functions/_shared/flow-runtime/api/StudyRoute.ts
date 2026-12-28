// The site is scoped by the Trex installation. Use only the canonical ID from
// Portal, never a caller-selected deployment, token alias or database code.
export const candidateName = "sibyl_strategus_plugin";
export interface Candidate {
  deploymentId: string;
  sha256: string;
}

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function studyRoute(
  setting: string,
  datasetId: string,
  legacy: string,
  image = "",
): string | Candidate {
  if (setting === "canonical" || setting === "legacy") return legacy;
  const [mode, dataset, deploymentId, sha256, ...extra] = setting.split(":");
  const paused = mode === "paused" && deploymentId === undefined;
  const enabled = mode === "sibyl" && uuid.test(deploymentId) &&
    /^[a-f0-9]{64}$/.test(sha256) && !extra.length;
  if ((!paused && !enabled) || !uuid.test(dataset) || !uuid.test(datasetId)) {
    throw new Error("Invalid Strategus route or unresolved dataset");
  }
  if (dataset.toLowerCase() !== datasetId.toLowerCase()) return legacy;
  if (paused) throw new Error("Study dispatch paused for maintenance");
  if (
    !/^ghcr\.io\/ohdsi\/(?:d2e-dataflow-gen-worker-studies-sibyl|sibyl-d2e-studies-worker)@sha256:[a-f0-9]{64}$/
      .test(image)
  ) {
    throw new Error("A pinned Sibyl studies worker image is required");
  }
  return { deploymentId, sha256 };
}

interface Deployment {
  id: string;
  work_queue_name: string;
  work_pool_name: string;
  paused: boolean;
  schedules: { active: boolean }[];
  job_variables?: {
    command?: string;
    env?: { SIBYL_FLOW_SHA256?: string };
    plugin_artifact?: unknown;
  };
}

export function verifyStudyDeployment(target: Candidate, found: Deployment) {
  const job = found.job_variables;
  if (
    found.id !== target.deploymentId || found.work_queue_name !== "studies" ||
    found.work_pool_name !== "process-pool" || !found.paused ||
    !Array.isArray(found.schedules) ||
    found.schedules.length !== 0 ||
    job?.command !== "/app/run-flow.sh sibyl-hades-flow" ||
    job.env?.SIBYL_FLOW_SHA256 !== target.sha256 || job.plugin_artifact
  ) {
    throw new Error("Sibyl deployment differs from approved study route");
  }
}
