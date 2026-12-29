import express, { Request, Response } from "express";
import { validationResult } from "express-validator";

import {
  createFhirDataset,
  deleteFhirDataset,
  getFhirDatasets,
  ingestBundle,
  checkFhirServerHealth,
  forwardFhirRequest,
} from "./services.ts";
import {
  validateCreateFhirDatasetDto,
  validateDeleteFhirDatasetDto,
  validateProxyDto,
  validateBundle,
} from "./middleware.ts";

export class FhirRouter {
  public router = express.Router();

  constructor() {
    this.registerRoutes();
  }

  private requireToken(req: Request, res: Response): string | null {
    const token = req.headers.authorization;
    if (!token) {
      res
        .status(401)
        .json({ error: true, message: "Authorization header is required" });
      return null;
    }
    return token;
  }

  private registerRoutes() {
    this.router.get("/healthcheck", async (req: Request, res: Response) => {
      try {
        const response = await checkFhirServerHealth();
        return res.status(200).json(response);
      } catch (error: any) {
        return res.status(500).json({
          connected: false,
          healthy: false,
        });
      }
    });

    this.router.get("/datasets/list", async (req: Request, res: Response) => {
      const token = this.requireToken(req, res);
      if (!token) return;
      try {
        const response = await getFhirDatasets(token);
        return res.status(200).json(response);
      } catch (error: any) {
        console.error(`Error fetching datasets:`, error.message);
        res.status(500).json({
          error: true,
          message: error.message,
        });
      }
    });

    this.router.post(
      "/createDataset",
      validateCreateFhirDatasetDto(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({
            error: true,
            errors: errors.array(),
          });
        }

        const token = this.requireToken(req, res);
        if (!token) return;

        try {
          const result = await createFhirDataset(req.body, token);
          return res.status(200).json({
            error: false,
            fhirDatasetId: result.id,
            fhirDatasetName: result.name,
            message: `FHIR dataset created successfully`,
          });
        } catch (error: any) {
          console.error(error.message);
          return res.status(500).json({
            error: true,
            message: error.message,
          });
        }
      },
    );

    this.router.delete(
      "/deleteDataset/:id",
      validateDeleteFhirDatasetDto(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }

        const datasetId = req.params.id;
        const token = this.requireToken(req, res);
        if (!token) return;

        try {
          await deleteFhirDataset(datasetId, token);
          // FHIR server returns 204 No Content on successful delete
          return res.status(204).send();
        } catch (error: any) {
          console.error(`Error deleting FHIR dataset:`, error.message);
          return res.status(500).json({
            error: true,
            message: error.message,
          });
        }
      },
    );

    this.router.post(
      "/dataset/:studyToken",
      validateBundle(),
      async (req: Request, res: Response) => {
        // this endpoint should only allow posting of bundles
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }

        const token = this.requireToken(req, res);
        if (!token) return;
        const { studyToken } = req.params;
        const bundle = req.body;

        try {
          const response = await ingestBundle(studyToken, bundle, token);
          return res.status(response.status).json(response.data);
        } catch (error: any) {
          console.error(`Error posting bundle:`, error.message);
          res.status(500).json({
            error: true,
            message: error.message,
          });
        }
      },
    );

    this.router.all(
      "/dataset/:studyToken/*",
      validateProxyDto(),
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) {
          return res.status(400).json({ errors: errors.array() });
        }

        const token = this.requireToken(req, res);
        if (!token) return;
        const { "0": resourcePath, studyToken } = req.params;
        const method = req.method;
        const queryParams = req.query ? req.query : {};
        const body = req.body ? req.body : {};

        try {
          const response = await forwardFhirRequest(
            studyToken,
            method,
            resourcePath,
            queryParams,
            body,
            req.headers,
            token,
          );
          return res.status(response.status).json(response.data);
        } catch (error: any) {
          console.error(`Error forwarding request:`, error.message);
          const statusCode = error.response?.status || error.status || 500;
          const errorMessage = error.response?.data?.message || error.message || 'Unknown error';
          res.status(statusCode).json({
            error: true,
            message: errorMessage,
            details: error.response?.data || null,
          });
        }
      },
    );
  }
}
