import { Request, Response, Router } from "express";
import { param, query, validationResult } from "express-validator";
import { decode, JwtPayload } from "jsonwebtoken";
import multer from "multer";
import {
  validateDataQualityDatasetId,
  validateDataQualityFlowRunDto,
} from "../middlewares/DqdRequestValidatorMiddlewares.ts";
import { DqdService } from "../services/DqdService.ts";
import {
  DQD_UPLOAD_ERRORS,
  DqdUploadError,
  DqdUploadService,
  maxDqdUploadBytes,
} from "../services/DqdUploadService.ts";

export class DqdController {
  private dqdService: DqdService;
  public router = Router();

  constructor(private dqdUploadService = new DqdUploadService()) {
    this.registerRoutes();
    this.dqdService = new DqdService();
  }

  private registerRoutes() {
    // POST /data-quality/upload?datasetId=${datasetId}&uploadId=${uploadId}, multipart field "file".
    // Same permission as running data quality: the gateway needs jobplugins.dqd.execute.
    const receiveFile = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: maxDqdUploadBytes, files: 1 },
    }).single("file");
    this.router.post(
      "/upload",
      validateDataQualityDatasetId(),
      query("uploadId").optional().isUUID().withMessage("uploadId must be a valid UUID"),
      (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        receiveFile(req, res, async (error: unknown) => {
          if (error) {
            // deno-lint-ignore no-explicit-any
            const code = (error as any)?.code === "LIMIT_FILE_SIZE" ? "size" : "type";
            return this.sendUploadError(res, new DqdUploadError(code));
          }
          await this.uploadDataQualityResult(req, res);
        });
      }
    );

    // POST /data-quality/upload/:uploadId/cancellation?datasetId=${datasetId}
    this.router.post(
      "/upload/:uploadId/cancellation",
      param("uploadId").isUUID().withMessage("uploadId must be a valid UUID"),
      validateDataQualityDatasetId(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.cancelDataQualityUpload(req, res);
      }
    );

    // GET /data-quality/flow-run/:flowRunId/results
    this.router.get(
      "/flow-run/:flowRunId/results",
      param("flowRunId").isUUID(),
      validateDataQualityDatasetId(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getDataQualityResults(req, res);
      }
    );

    // GET /data-quality/flow-run/:flowRunId/overview
    this.router.get(
      "/flow-run/:flowRunId/overview",
      param("flowRunId").isUUID(),
      validateDataQualityDatasetId(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getDataQualityOverview(req, res);
      }
    );

    // GET /data-quality/flow-run/latest?datasetId=${datasetId}
    this.router.get(
      "/flow-run/latest",
      validateDataQualityDatasetId(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getLatestFlowRunWithoutCohort(req, res);
      }
    );

    // GET /data-quality/cohort/:cohortDefinitionId/flow-run/latest?datasetId=${datasetId}
    this.router.get(
      "/cohort/:cohortDefinitionId/flow-run/latest",
      [param("cohortDefinitionId").isString(), validateDataQualityDatasetId()],
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getLatestFlowRunWithCohort(req, res);
      }
    );

    // GET /data-quality/release/:releaseId/flow-run?datasetId=${datasetId}
    this.router.get(
      "/release/:releaseId/flow-run",
      [param("releaseId").isInt(), validateDataQualityDatasetId()],
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getFlowRunByReleaseId(req, res);
      }
    );

    // POST /data-quality/flow-run
    this.router.post(
      "/flow-run",
      validateDataQualityFlowRunDto(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }

        await this.createDataQualityFlowRun(req, res);
      }
    );
    // GET /data-quality/dataset/:datasetId/category/history?datasetId=${datasetId}
    this.router.get(
      "/category/history",
      validateDataQualityDatasetId(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getDataQualityHistoryByCategory(req, res);
      }
    );

    // GET /data-quality/domain/history?datasetId=${datasetId}
    this.router.get(
      "/domain/history",
      validateDataQualityDatasetId(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getDataQualityHistoryByDomain(req, res);
      }
    );

    // GET /data-quality/history?datasetId=${datasetId}
    this.router.get(
      "/history",
      validateDataQualityDatasetId(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getDataQualityHistory(req, res);
      }
    );

    // GET /data-quality/domain/continuity?datasetId=${datasetId}
    this.router.get(
      "/domain/continuity",
      validateDataQualityDatasetId(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.getDatasetDomainContinuity(req, res);
      }
    );
  }

  private getUploader(req: Request) {
    const token = req.headers.authorization;
    const claims = token ? (decode(token.replace(/^bearer /i, "")) as JwtPayload | null) : null;
    if (!token || !req.username || !claims?.sub) return undefined;
    return { token, uploader: { username: req.username, id: claims.sub } };
  }

  private async cancelDataQualityUpload(req: Request, res: Response) {
    const caller = this.getUploader(req);
    if (!caller) return res.status(401).send("Authorization required");
    try {
      await this.dqdUploadService.cancel(
        req.query.datasetId as string,
        req.params.uploadId,
        caller.uploader,
        caller.token
      );
      res.status(204).send();
    } catch (error) {
      console.error(`Error cancelling DQD upload: ${error}`);
      res.status(500).send("Error cancelling DQD upload");
    }
  }

  private async uploadDataQualityResult(req: Request, res: Response) {
    const caller = this.getUploader(req);
    if (!caller) return res.status(401).send("Authorization required");
    try {
      const flowRunId = await this.dqdUploadService.upload(
        req.query.datasetId as string,
        req.file,
        caller.uploader,
        caller.token,
        req.query.uploadId as string | undefined
      );
      res.status(201).json({ flowRunId });
    } catch (error) {
      if (error instanceof DqdUploadError) return this.sendUploadError(res, error);
      console.error(`Error uploading DQD result: ${error}`);
      res.status(500).send("Error uploading DQD result");
    }
  }

  private sendUploadError(res: Response, error: DqdUploadError) {
    return res.status(error.status).json({ code: error.code, message: DQD_UPLOAD_ERRORS[error.code] });
  }

  private async getDataQualityResults(req: Request, res: Response) {
    try {
      const flowRunId = req.params.flowRunId;
      const token = req.headers.authorization!;
      const dqdResult = await this.dqdService.getDataQualityResult(
        flowRunId,
        token
      );

      if (dqdResult) {
        res.send(dqdResult);
      } else {
        res.status(404).send(`No DQD result found for flowRunId: ${flowRunId}`);
      }
    } catch (error) {
      console.error(`Error retrieving DQD result: ${error}`);
      res.status(500).send("Error retrieving DQD result");
    }
  }

  private async getDataQualityOverview(req: Request, res: Response) {
    try {
      const flowRunId = req.params.flowRunId;
      const token = req.headers.authorization!;
      const overview = await this.dqdService.getDataQualityOverview(
        flowRunId,
        token
      );

      if (overview) {
        res.send(overview);
      } else {
        res.status(404).send(`No overview found for flowRunId: ${flowRunId}`);
      }
    } catch (error) {
      console.error(`Error retrieving DQD overview: ${error}`);
      res.status(500).send("Error retrieving DQD overview");
    }
  }

  private async getLatestFlowRunWithoutCohort(req: Request, res: Response) {
    try {
      const datasetId = req.query.datasetId;
      const token = req.headers.authorization!;
      const flowRun = await this.dqdService.getLatestFlowRunWithoutCohort(
        datasetId,
        token
      );

      if (flowRun) {
        res.send(flowRun);
      } else {
        res.status(404).send(`No flow run found for datasetId: ${datasetId}`);
      }
    } catch (error) {
      console.error(`Error retrieving latest flow run: ${error}`);
      res.status(500).send("Error retrieving latest flow run");
    }
  }

  private async getLatestFlowRunWithCohort(req: Request, res: Response) {
    try {
      const datasetId = req.query.datasetId;
      const cohortDefinitionId = req.params.cohortDefinitionId;
      const token = req.headers.authorization!;
      const flowRun = await this.dqdService.getLatestFlowRunWithCohort(
        datasetId,
        cohortDefinitionId,
        token
      );

      if (flowRun) {
        res.send(flowRun);
      } else {
        res
          .status(404)
          .send(
            "No flow run found for the given datasetId and cohortDefinitionId"
          );
      }
    } catch (error) {
      console.error(`Error retrieving latest flow run with cohort: ${error}`);
      res.status(500).send("Error retrieving latest flow run with cohort");
    }
  }

  private async getFlowRunByReleaseId(req: Request, res: Response) {
    try {
      const datasetId = req.query.datasetId;
      const releaseId = req.params.releaseId;
      const token = req.headers.authorization!;
      const flowRun = await this.dqdService.getFlowRunByReleaseId(
        datasetId,
        releaseId,
        token
      );

      if (flowRun) {
        res.send(flowRun);
      } else {
        res
          .status(404)
          .send(
            "No flow run found for given datasetId and releaseId"
          );
      }
    } catch (error) {
      console.error(`Error retrieving flow run by release: ${error}`);
      res.status(500).send("Error retrieving flow run by release");
    }
  }

  private async createDataQualityFlowRun(req: Request, res: Response) {
    try {
      const token = req.headers.authorization!;
      const dataQualityFlowRunDto = req.body;
      const result = await this.dqdService.createDataQualityFlowRun(
        dataQualityFlowRunDto,
        token
      );
      res.send(result);
    } catch (error) {
      console.error(`Error creating DQD flow run: ${error}`);
      // Same convention as the data characterization controller: a service tags
      // a client error with statusCode, and only those messages are forwarded.
      // A missing prerequisite is the whole point of saying which one — the
      // generic text below named the flow and hid the table.
      const status =
        typeof (error as { statusCode?: number })?.statusCode === "number"
          ? (error as { statusCode: number }).statusCode
          : 500;
      res
        .status(status)
        .send(
          status === 500
            ? "Error occurred while creating DQD flow run"
            : { message: (error as Error).message }
        );
    }
  }

  private async getDataQualityHistoryByCategory(req: Request, res: Response) {
    try {
      const datasetId = req.query.datasetId;
      const token = req.headers.authorization!;
      const history = await this.dqdService.getDataQualityHistoryByCategory(
        datasetId,
        token
      );
      res.send(history);
    } catch (error) {
      console.error(`Error retrieving dataset history by category: ${error}`);
      res.status(500).send("Error retrieving dataset history by category");
    }
  }

  private async getDataQualityHistory(req: Request, res: Response) {
    try {
      const datasetId = req.query.datasetId;
      const token = req.headers.authorization!;
      const history = await this.dqdService.getDataQualityHistory(
        datasetId,
        token
      );
      res.send(history);
    } catch (error) {
      console.error(`Error retrieving dataset history: ${error}`);
      res.status(500).send("Error retrieving dataset history");
    }
  }

  private async getDataQualityHistoryByDomain(req: Request, res: Response) {
    try {
      const datasetId = req.query.datasetId;
      const token = req.headers.authorization!;
      const history = await this.dqdService.getDataQualityHistoryByDomain(
        datasetId,
        token
      );
      res.send(history);
    } catch (error) {
      console.error(`Error retrieving dataset history: ${error}`);
      res.status(500).send("Error retrieving dataset history");
    }
  }

  private async getDatasetDomainContinuity(req: Request, res: Response) {
    try {
      const datasetId = req.query.datasetId;
      const token = req.headers.authorization!;
      const history = await this.dqdService.getDatasetDomainContinuity(
        datasetId,
        token
      );
      res.send(history);
    } catch (error) {
      console.error(`Error retrieving dataset history: ${error}`);
      res.status(500).send("Error retrieving dataset history");
    }
  }
}
