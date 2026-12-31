import { Request, Response, Router } from "express";
import { param, query, validationResult } from "express-validator";
import { validateDataCharacterizationFlowRunDto } from "../middlewares/DataCharacterizationValidatorMiddlewares.ts";
import multer from "multer";
import { DataCharacterizationService } from "../services/DataCharacterizationService.ts";
import { DcUploadError, maxDcUploadBytes } from "../services/DcUploadFiles.ts";
import { DcUploadService } from "../services/DcUploadService.ts";

export class DataCharacterizationController {
  private datacharacterizationService: DataCharacterizationService;
  public router = Router();

  constructor(private dcUploadService = new DcUploadService()) {
    this.registerRoutes();
    this.datacharacterizationService = new DataCharacterizationService();
  }

  private registerRoutes() {
    // POST /data-characterization/upload?datasetId=${datasetId}&uploadId=${uploadId}, multipart field "files".
    // System admins only: the gateway's ^/jobplugins(.*) rule needs the jobplugins scope.
    const receiveFiles = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: maxDcUploadBytes, files: 3 },
    }).array("files");
    this.router.post(
      "/upload",
      [query("datasetId").isUUID(), query("uploadId").optional().isUUID()],
      (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        receiveFiles(req, res, async (error: unknown) => {
          if (error) {
            // deno-lint-ignore no-explicit-any
            const code = (error as any)?.code === "LIMIT_FILE_SIZE" ? "size" : "type";
            return this.sendUploadError(res, new DcUploadError(code));
          }
          await this.runUpload(req, res, (datasetId, token) =>
            this.dcUploadService.upload(datasetId, req.files, req.username, token, req.query.uploadId));
        });
      }
    );

    // POST /data-characterization/upload/:uploadId/cancellation?datasetId=${datasetId}
    this.router.post(
      "/upload/:uploadId/cancellation",
      [param("uploadId").isUUID(), query("datasetId").isUUID()],
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.cancelUpload(req, res);
      }
    );

    // POST /data-characterization/upload/vocabulary?datasetId=${datasetId}
    this.router.post(
      "/upload/vocabulary",
      query("datasetId").isUUID(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }
        await this.runUpload(req, res, (datasetId, token) =>
          this.dcUploadService.rebuildVocabulary(datasetId, token));
      }
    );

    // GET /data-characterization/flow-run/:flowRunId/results/:sourceKey
    this.router.get(
      "/flow-run/:flowRunId/results/:sourceKey",
      [param("flowRunId").isUUID(), param("sourceKey").isString()],
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          res.status(400).json({ errors: errors.array() });
        }
        await this.getDataCharacterizationResults(req, res);
      }
    );

    // GET /data-characterization/flow-run/:flowRunId/results/:sourceKey/:conceptId
    this.router.get(
      "/flow-run/:flowRunId/results/:sourceKey/:conceptId",
      [
        param("flowRunId").isUUID(),
        param("sourceKey").isString(),
        param("conceptId").isString(),
      ],
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          res.status(400).json({ errors: errors.array() });
        }
        await this.getDataCharacterizationResultsDrilldown(req, res);
      }
    );

    // GET /data-characterization/dataset/:datasetId/flow-run/latest
    this.router.get(
      "/flow-run/latest",
      query("datasetId").isUUID(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          res.status(400).json({ errors: errors.array() });
        }
        await this.getLatestDataCharacterizationFlowRun(req, res);
      }
    );

    // GET /data-characterization/release/:releaseId/flow-run?datasetId[${datasetId}
    this.router.get(
      "/release/:releaseId/flow-run",
      [query("datasetId").isUUID(), param("releaseId").isNumeric()],
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          res.status(400).json({ errors: errors.array() });
        }
        await this.getReleaseFlowRun(req, res);
      }
    );

    // POST /data-characterization/flow-run
    this.router.post(
      "/flow-run",
      validateDataCharacterizationFlowRunDto(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          res.status(400).json({ errors: errors.array() });
        }
        await this.createDataCharacterizationFlowRun(req, res);
      }
    );

    // GET /data-characterization/dataset/:datasetId/flow-run/latest
    this.router.get(
      "/schema-mapping/list",
      async (req: Request, res: Response) => {
        await this.getSchemaMappingList(req, res);
      }
    );
  }

  private async runUpload(
    req: Request,
    res: Response,
    start: (datasetId: string, token: string) => Promise<string>
  ) {
    const token = req.headers.authorization;
    if (!token || !req.username) {
      return res.status(401).send("Authorization required");
    }
    try {
      const flowRunId = await start(req.query.datasetId as string, token);
      res.status(201).json({ flowRunId });
    } catch (error) {
      if (error instanceof DcUploadError) return this.sendUploadError(res, error);
      console.error(`Error uploading DC results: ${error}`);
      res.status(500).send("Error uploading DC results");
    }
  }

  private async cancelUpload(req: Request, res: Response) {
    const token = req.headers.authorization;
    if (!token) return res.status(401).send("Authorization required");
    try {
      await this.dcUploadService.cancel(req.query.datasetId as string, req.params.uploadId, token);
      res.status(204).send();
    } catch (error) {
      console.error(`Error cancelling DC upload: ${error}`);
      res.status(500).send("Error cancelling DC upload");
    }
  }

  private sendUploadError(res: Response, error: DcUploadError) {
    return res.status(error.status).json({ code: error.code, message: error.message, missing: error.missing });
  }

  private async getDataCharacterizationResults(req: Request, res: Response) {
    try {
      const flowRunId = req.params.flowRunId;
      const sourceKey = req.params.sourceKey;
      const token = req.headers.authorization!;
      const dcResult =
        await this.datacharacterizationService.getDataCharacterizationResults(
          flowRunId,
          sourceKey,
          token
        );

      if (dcResult) {
        res.send(dcResult);
      } else {
        res
          .status(404)
          .send(
            "No Data Characterization result found for for given flowRunId"
          );
      }
    } catch (error) {
      console.error(`Error retrieving Data Characterization result: ${error}`);
      res.status(500).send("Error retrieving Data Characterization result");
    }
  }

  private async getDataCharacterizationResultsDrilldown(
    req: Request,
    res: Response
  ) {
    try {
      const flowRunId = req.params.flowRunId;
      const sourceKey = req.params.sourceKey;
      const conceptId = req.params.conceptId;
      const token = req.headers.authorization!;
      const dcResult =
        await this.datacharacterizationService.getDataCharacterizationResultsDrilldown(
          flowRunId,
          sourceKey,
          conceptId,
          token
        );

      if (dcResult) {
        res.send(dcResult);
      } else {
        res
          .status(404)
          .send(
            "No Data Characterization result drill down found for for given flowRunId"
          );
      }
    } catch (error) {
      console.error(`Error retrieving DC result drill down: ${error}`);
      res.status(500).send("Error retrieving DC result drill down");
    }
  }

  private async getLatestDataCharacterizationFlowRun(
    req: Request,
    res: Response
  ) {
    try {
      const datasetId = req.query.datasetId;
      const token = req.headers.authorization!;
      const dcResult =
        await this.datacharacterizationService.getLatestDataCharacterizationFlowRun(
          datasetId,
          token
        );

      if (dcResult) {
        res.send(dcResult);
      } else {
        res
          .status(404)
          .send(
            "No Data Characterization result found for given datasetId"
          );
      }
    } catch (error) {
      console.error(`Error retrieving DC result: ${error}`);
      res.status(500).send("Error retrieving DC result");
    }
  }

  private async getReleaseFlowRun(req: Request, res: Response) {
    try {
      const datasetId = req.query.datasetId;
      const releaseId = req.params.releaseId;
      const token = req.headers.authorization!;
      const dcResult = await this.datacharacterizationService.getReleaseFlowRun(
        datasetId,
        releaseId,
        token
      );

      if (dcResult) {
        res.send(dcResult);
      } else {
        res
          .status(404)
          .send(
            "No Data Characterization result found for given datasetId"
          );
      }
    } catch (error) {
      console.error(`Error retrieving DC result: ${error}`);
      res.status(500).send("Error retrieving DC result");
    }
  }

  private async createDataCharacterizationFlowRun(req: Request, res: Response) {
    try {
      const dataCharacterizationFlowRunDto = req.body;
      const token = req.headers.authorization!;
      const dcResult =
        await this.datacharacterizationService.createDataCharacterizationFlowRun(
          dataCharacterizationFlowRunDto,
          token
        );

      res.send(dcResult);
    } catch (error) {
      console.error(`Error creating DC flow run: ${error}`);
      // Services tag client errors (e.g. a webapi dataset with no results schema
      // registered) with statusCode; everything else stays a 500.
      const status =
        typeof (error as { statusCode?: number })?.statusCode === "number"
          ? (error as { statusCode: number }).statusCode
          : 500;
      res
        .status(status)
        .send(
          status === 500
            ? "Error retrieving DC result"
            : { message: (error as Error).message }
        );
    }
  }

  private async getSchemaMappingList(req: Request, res: Response) {
    try {
      const token = req.headers.authorization!;
      const dcResult =
        await this.datacharacterizationService.getSchemaMappingList(token);

      res.send(dcResult);
    } catch (error) {
      console.error(`Error retrieving DC result: ${error}`);
      res.status(500).send("Error retrieving DC result");
    }
  }
}
