import { Request, Response, Router } from "express";
import {
  PrefectService,
  StrategusFlowRunConflictError,
  StrategusFlowRunNotFoundError,
} from "../services/PrefectService.ts";
import { validateFlowrunId } from "../middlewares/PrefectValidatorMiddlewares.ts";
import { WorkerUnavailableError } from "../api/WorkerUnavailableError.ts";

export class PrefectController {
  private prefectService: PrefectService;
  public router = Router();

  constructor() {
    this.registerRoutes();
    this.prefectService = new PrefectService();
  }

  private async createFlowrun(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const token = this.getToken(req);
      const flowrunId = await this.prefectService.createFlowrun(id, token);
      return res.status(200).send(flowrunId);
    } catch (error) {
      if (error instanceof WorkerUnavailableError) {
        return res.status(error.status).send({ message: error.message });
      }
      console.log(`createFlowrun: ${error}`);
      return res.status(500).send({ message: "Internal error occurred" });
    }
  }

  private async createAnalysisRun(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const { datasetId, tokenStudyCode, uploadResults } = req.body;
      const token = this.getToken(req);

      if (!datasetId) {
        return res
          .status(400)
          .send({ message: "Missing required field: datasetId" });
      }

      if (!tokenStudyCode) {
        return res
          .status(400)
          .send({ message: "Missing required field: tokenStudyCode" });
      }

      const flowrunId = await this.prefectService.createAnalysisFlowRun(
        id,
        datasetId,
        tokenStudyCode,
        uploadResults,
        token,
      );
      return res.status(200).send(flowrunId);
    } catch (error) {
      if (error instanceof WorkerUnavailableError) {
        return res.status(error.status).send({ message: error.message });
      }
      console.log(`createAnalysisRun: ${error}`);
      return res.status(500).send({ message: "Internal error occurred" });
    }
  }

  private async cancelFlowrun(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const token = this.getToken(req);
      await this.prefectService.cancelFlowRun(id, token);
      return res.status(200).send("Flow run cancelled");
    } catch (error) {
      console.log(`cancelFlowrun: ${error}`);
      return res.status(500).send({ message: "Internal error occurred" });
    }
  }

  private async getFlowrunState(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const token = this.getToken(req);
      const state = await this.prefectService.getFlowRunState(id, token);
      return res.status(200).send(state);
    } catch (error) {
      console.log(`getFlowrunState: ${error}`);
      return res.status(500).send({ message: "Internal error occurred" });
    }
  }

  private async createAnalaysisRunByJupyterKernel(req, res) {
    try {
      const { json_graph, options } = req.body;
      const token =
        req.headers["Authorization"] || req.headers["authorization"];

      if (!json_graph || !options) {
        return res
          .status(400)
          .send({ message: "Missing required fields: json_graph or options" });
      }
      // uncomment this line when notebookName is available in jupyter kernel
      // if(options['notebookName'] === undefined) {
      //   return res.status(400).send({ message: "Missing required field: notebookName in options" });
      // }
      // uploadResults gates only the legacy DB-write results path; default to
      // false so callers must opt in explicitly.
      options.uploadResults = options.uploadResults ?? false;

      const flowrunId =
        await this.prefectService.createAnalaysisRunByJupyterKernel(token, {
          json_graph,
          options,
        });
      return res
        .status(200)
        .send({ flowrunId, status: "Successfully created a flow run" });
    } catch (error: Error | any) {
      if (error instanceof WorkerUnavailableError) {
        return res.status(error.status).send({ message: error.message });
      }
      console.log(error);
      return res
        .status(500)
        .send({ message: `Failed to start network analaysis flow run with message: ${error.message}` });
    }
  }

  private async getStrategusFlowRunStatus(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const token = this.getToken(req);
      const status = await this.prefectService.getStrategusFlowRunStatus(
        id,
        token,
      );
      return res.status(200).send(status);
    } catch (error) {
      return this.sendStrategusFlowRunError("getStrategusFlowRunStatus", error, res);
    }
  }

  private async cancelStrategusFlowRun(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const token = this.getToken(req);
      const result = await this.prefectService.cancelStrategusFlowRun(
        id,
        token,
      );
      return res.status(200).send(result);
    } catch (error) {
      return this.sendStrategusFlowRunError("cancelStrategusFlowRun", error, res);
    }
  }

  private sendStrategusFlowRunError(
    handler: string,
    error: unknown,
    res: Response,
  ) {
    if (error instanceof StrategusFlowRunNotFoundError) {
      return res.status(404).send({ message: error.message });
    }
    if (error instanceof StrategusFlowRunConflictError) {
      return res.status(409).send({ message: error.message });
    }
    console.log(`${handler}: ${error}`);
    return res.status(500).send({ message: "Internal error occurred" });
  }

  private async removeAnalysisResultsSchema(req: Request, res: Response) {
    try {
      const { id: tokenStudyCode } = req.params;
      const token =
        req.headers["Authorization"] || req.headers["authorization"];
      const flowrunId = await this.prefectService.removeAnalysisResultsSchema(
        token,
        { tokenStudyCode },
      );
      return res
        .status(200)
        .send({ flowrunId, status: "Successfully created a flow run" });
    } catch (error) {
      if (error instanceof WorkerUnavailableError) {
        return res.status(error.status).send({ message: error.message });
      }
      console.log(`removeResultsSchema: ${error}`);
      return res.status(500).send({ message: "Internal error occurred" });
    }
  }

  private async uploadResultsFromStorage(req: Request, res: Response) {
    try {
      const { tokenStudyCode, datasetId, analysisSpec } = req.body;
      const token =
        req.headers["Authorization"] || req.headers["authorization"];

      if (!tokenStudyCode || !datasetId) {
        return res
          .status(400)
          .send({ message: "Missing required fields: tokenStudyCode or datasetId" });
      }

      const flowrunId = await this.prefectService.uploadResultsFromStorage(
        token,
        { tokenStudyCode, datasetId, analysisSpec },
      );
      return res
        .status(200)
        .send({ flowrunId, status: "Successfully started upload flow" });
    } catch (error) {
      if (error instanceof WorkerUnavailableError) {
        return res.status(error.status).send({ message: error.message });
      }
      console.log(`uploadResultsFromStorage: ${error}`);
      return res.status(500).send({ message: "Internal error occurred" });
    }
  }

  private async dropResultsFromStorage(req: Request, res: Response) {
    try {
      const { id: tokenStudyCode, datasetid: datasetId } = req.params;
      const token =
        req.headers["Authorization"] || req.headers["authorization"];

      const flowrunId = await this.prefectService.dropResultsFromStorage(
        token,
        { tokenStudyCode, datasetId },
      );
      return res
        .status(200)
        .send({ flowrunId, status: "Successfully started drop flow" });
    } catch (error) {
      if (error instanceof WorkerUnavailableError) {
        return res.status(error.status).send({ message: error.message });
      }
      console.log(`dropResultsFromStorage: ${error}`);
      return res.status(500).send({ message: "Internal error occurred" });
    }
  }

  private async createPrefectInputAuthToken(req: Request, res: Response) {
    try {
      const { id: flowrunId } = req.params;
      const token =
        req.headers["Authorization"] || req.headers["authorization"];
      await this.prefectService.createInputAuthToken(flowrunId, token);
      return res.status(200).send({ status: "Successfully created input auth token" });
    } catch (error) {
      console.log(`createPrefectInputAuthToken: ${error}`);
      return res.status(500).send({ message: "Internal error occurred" });
    }
  }

  private async deletePrefectInputAuthToken(req: Request, res: Response) {
    try {
      const { id: flowrunId } = req.params;
      const token =
        req.headers["Authorization"] || req.headers["authorization"];
      await this.prefectService.deleteInputAuthToken(flowrunId, token);
      return res.status(200).send({ status: "Successfully deleted input auth token" });
    } catch (error) {
      console.log(`deletePrefectInputAuthToken: ${error}`);
      return res.status(500).send({ message: "Internal error occurred" });
    }
  }


  private registerRoutes() {
    this.router.post("/flow-run/:id", this.createFlowrun.bind(this));
    this.router.post("/analysis-run/:id", this.createAnalysisRun.bind(this));
    this.router.post(
      "/flow-run/:id/cancellation",
      this.cancelFlowrun.bind(this),
    );
    this.router.post(
      "/jupyter-kernel/flow-run/strategus",
      this.createAnalaysisRunByJupyterKernel.bind(this),
    );
    this.router.get(
      "/jupyter-kernel/flow-run/:id/status",
      validateFlowrunId,
      this.getStrategusFlowRunStatus.bind(this),
    );
    this.router.post(
      "/jupyter-kernel/flow-run/:id/cancellation",
      validateFlowrunId,
      this.cancelStrategusFlowRun.bind(this),
    );
    this.router.delete(
      "/flow-run/strategus/remove-results-schema/:id",
      this.removeAnalysisResultsSchema.bind(this),
    );
    this.router.post(
      "/flow-run/:id/input-auth-token",
      validateFlowrunId,
      this.createPrefectInputAuthToken.bind(this),
    );
    this.router.delete(
      "/flow-run/:id/input-auth-token",
      validateFlowrunId,
      this.deletePrefectInputAuthToken.bind(this),
     );
    // Admin-only endpoints for uploading/dropping results from storage
    this.router.post(
      "/strategus-results/upload",
      this.uploadResultsFromStorage.bind(this),
    );
    this.router.delete(
      "/strategus-results/drop/:id/:datasetid",
      this.dropResultsFromStorage.bind(this),
    );
    this.router.get("/flow-run/:id/state", this.getFlowrunState.bind(this));
  }

  private getToken(req: Request) {
    return req.headers["authorization"];
  }

}
