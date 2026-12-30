import { Request, Response, Router } from "express";
import { param, validationResult } from "express-validator";
import { validateCreateCachedbFileFlowRunDto } from "../middlewares/CachedbValidatorMiddlewares.ts";
import { CachedbService } from "../services/CachedbService.ts";
import { PortalServerAPI } from "../api/PortalServerAPI.ts";
import { WEBAPI_DATAMART_DATASET_TYPE } from "../../../_shared/dataset-types.ts";
import { getSnapshotConfigError } from "../../../_shared/webapi-datamart-config.ts";
import { resolveCacheWriteTarget } from "../utils/cacheWriteTarget.ts";

export class CachedbController {
  private cachedbService: CachedbService;
  public router = Router();

  constructor() {
    this.registerRoutes();
    this.cachedbService = new CachedbService();
  }

  private registerRoutes() {
    // POST /cachedb/create-file
    this.router.post("/create-file", async (req: Request, res: Response) => {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }
      await this.createCachedbFileFlowRun(req, res);
    });

    // GET /cachedb/latest/:cacheId
    this.router.get("/latest/:cacheId", async (req: Request, res: Response) => {
      await this.getLatestFlowRun(req, res);
    });

    // GET /cachedb/results/:flowRunId
    this.router.get(
      "/results/:flowRunId",
      param("flowRunId").isUUID(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getFlowRunResults(req, res);
      }
    );

    // GET /cachedb/completed/:flowRunId
    this.router.get(
      "/completed/:flowRunId",
      param("flowRunId").isUUID(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getCompletedFlowRunId(req, res);
      }
    );
  }

  private async createCachedbFileFlowRun(req: Request, res: Response) {
    try {
      const token = req.headers.authorization!;
      const params = req.body;

      const portalServerApi = new PortalServerAPI(token);
      const flowActionType = "create_datamart_cache";
      const dataset = await portalServerApi.getDataset(params.datasetId);
      const { databaseCode, schemaName, resultsSchemaName, vocabSchemaName } =
        dataset;

      // Read side comes from the source dataset; the cache file is WRITTEN to the cache
      // dataset's own catalog. See resolveCacheWriteTarget for why these differ.
      const cacheDatasetId = params?.cacheDatasetId;
      let snapshotSchemaName;
      let cacheDataset;

      // A data mart's cache is built from its parent (datasetId = parent,
      // cacheDatasetId = data mart). Built on its own id it would get a copy of
      // the parent's results data. The portal response names the parent
      // sourceStudyId, not sourceDatasetId.
      if (!cacheDatasetId && dataset.sourceStudyId) {
        return res.status(400).json({
          message:
            "This dataset is a data mart. Rebuild it with Create cache, which builds it from its source dataset.",
        });
      }

      if (cacheDatasetId) {
        cacheDataset = await portalServerApi.getDataset(cacheDatasetId);
        snapshotSchemaName = cacheDataset.schemaName;
      }

      // A data mart of a WebAPI dataset gets the parent's results tables empty:
      // Atlas, Data Characterization and Patient Analytics fill them, and a
      // rebuild must keep what they wrote.
      const resultsStructureOnly =
        cacheDataset?.type === WEBAPI_DATAMART_DATASET_TYPE;

      const configError = resultsStructureOnly
        ? getSnapshotConfigError(params.snapshotCopyConfig)
        : null;
      if (configError) {
        return res.status(400).json({ message: configError });
      }

      // params.cacheId, when present, overrides the derived write target. Portal sends it
      // explicitly for a webapi dataset: bao's cohort handlers in trex (execute-circe-handler,
      // count-patients-handler, count-inclusion-handler) hardcode the cache catalog to
      // sanitizeIdForCacheId(dataset.id) with no override, but the row's stored cache_id does
      // not always equal that (e.g. a dataset transformed from type 'source', or any legacy
      // row) — so deriving the target here would write to the wrong catalog. See fix for the
      // Critical naming defect found in whole-branch review of #2877's follow-through.
      const cacheId = params?.cacheId || resolveCacheWriteTarget(dataset, cacheDataset);

      let snapshotCopyConfig;
      if (params.snapshotCopyConfig) {
        snapshotCopyConfig = params.snapshotCopyConfig;
      }

      const result = await this.cachedbService.createCachedbFileFlowRun(
        {
          flowActionType,
          databaseCode,
          cacheId,
          schemaName,
          resultsSchemaName,
          snapshotSchemaName,
          snapshotCopyConfig,
          vocabSchemaName,
          resultsStructureOnly,
        },
        token,
        params.previousFlowRunId
      );
      res.send(result);
    } catch (error) {
      console.error(`Error creating cachedb file flow run: ${error}`);
      res.status(500).send("Error creating cachedb file flow run");
    }
  }

  private async createFhirCacheFileFlowRun(req: Request, res: Response) {
    try {
      const token = req.headers.authorization!;
      const result = await this.cachedbService.createFhirCacheFileFlowRun(
        req.body,
        token
      );
      res.send(result);
    } catch (error) {
      console.error(`Error creating fhir cache file flow run: ${error}`);
      res.status(500).send("Error creating fhir cache file flow run");
    }
  }

  private async getLatestFlowRun(req: Request, res: Response) {
    try {
      const flowRun = await this.cachedbService.getLatestFlowRun(
        req.params.cacheId,
        req.headers.authorization!
      );
      res.json({ flowRun });
    } catch (error) {
      console.error(`Error getting latest cachedb flow run: ${error}`);
      res.status(500).send("Error getting latest cachedb flow run");
    }
  }

  private async getFlowRunResults(req: Request, res: Response) {
    try {
      const token = req.headers.authorization!;
      const flowRunId = req.params.flowRunId;
      const result = await this.cachedbService.getFlowRunResults(
        flowRunId,
        token
      );
      res.send(result);
    } catch (error) {
      console.error(`Error getting cachedb file results: ${error}`);
      res.status(500).send("Error getting cachedb file results");
    }
  }

  private async getCompletedFlowRunId(req: Request, res: Response) {
    try {
      const token = req.headers.authorization!;
      const flowRunId = req.params.flowRunId;
      const result = await this.cachedbService.getCompletedFlowRunId(
        flowRunId,
        token
      );
      res.send(result);
    } catch (error) {
      console.error(`Error getting completed flow run id: ${error}`);
      res.status(500).send("Error getting completed flow run id");
    }
  }
}
