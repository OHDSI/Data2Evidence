// Offline only. The operator supplies a fresh, independently reviewed inventory
// for the isolated site. This program never writes to Prefect or changes a site.
import {
  candidateName,
  studyRoute,
  verifyStudyDeployment,
} from "../src/api/StudyRoute.ts";

interface Inventory {
  site: string;
  datasetId: string;
  approval: string;
  deployment: Parameters<typeof verifyStudyDeployment>[1] & { name: string };
  previous: {
    id: string;
    image: string;
    schedules: unknown[];
    resultCount: number;
  };
  activeRunIds: string[];
  onlineStudiesWorkers: string[];
  workers: { name: string; image: string; installedSha256: string }[];
  queueStatus: string;
}

export function checkSwitch(
  inventory: Inventory,
  site: string,
  route: string,
  image: string,
) {
  const { deployment, previous, workers, onlineStudiesWorkers } = inventory;
  if (!site || site !== inventory.site || !inventory.approval?.trim()) {
    throw Error("Site or change approval mismatch");
  }
  const target = studyRoute(
    route,
    inventory.datasetId,
    "strategus_plugin",
    image,
  );
  if (typeof target === "string" || deployment.name !== candidateName) {
    throw Error("Unexpected deployment or dataset");
  }
  verifyStudyDeployment(target, deployment);
  if (
    !previous.id || previous.id === deployment.id || !previous.image ||
    !Number.isSafeInteger(previous.resultCount) || previous.resultCount < 0 ||
    !Array.isArray(previous.schedules) || previous.schedules.length !== 0 ||
    !Array.isArray(inventory.activeRunIds) ||
    inventory.activeRunIds.length !== 0
  ) {
    throw Error("Require a rollback record, no schedules and a drained queue");
  }
  if (
    inventory.queueStatus !== "READY" || !Array.isArray(workers) ||
    workers.length !== 1 ||
    !Array.isArray(onlineStudiesWorkers) || onlineStudiesWorkers.length !== 1 ||
    !workers[0].name || workers[0].name !== onlineStudiesWorkers[0] ||
    workers[0].image !== image || workers[0].installedSha256 !== target.sha256
  ) {
    throw Error(
      "Require one verified dual-package worker and no other studies poller",
    );
  }
  return {
    site,
    datasetId: inventory.datasetId,
    deploymentId: deployment.id,
    rollbackId: previous.id,
  };
}

if (import.meta.main) {
  const [file, site, route, image] = Deno.args;
  console.log(
    JSON.stringify(
      checkSwitch(
        JSON.parse(await Deno.readTextFile(file)),
        site,
        route,
        image,
      ),
    ),
  );
}
