import { Request, Response, Router } from "express";
import { WorkerUnavailableError } from "../api/WorkerUnavailableError.ts";
import { EtlRunService, MissingRevisionError } from "../services/EtlRunService.ts";

export class EtlRunController {
  readonly router = Router();
  private readonly runs = new EtlRunService();

  constructor() {
    this.router.post("/test", this.createFlowrun.bind(this));
    this.router.post("/:id", this.createFlowrun.bind(this));
  }

  private async createFlowrun(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const token = req.headers.authorization;
      if (!token) return res.sendStatus(401);
      if (!id && (!Array.isArray(req.body?.dataflow?.nodes) || !Array.isArray(req.body?.dataflow?.edges))) {
        return res.status(400).json({ message: "Missing ETL graph" });
      }
      const flowrunId = id
        ? await this.runs.createFlowrun(id, token)
        : await this.runs.testRun(req.body.dataflow, token);
      return res.status(200).send(flowrunId);
    } catch (error) {
      if (error instanceof MissingRevisionError) return res.sendStatus(404);
      if (error instanceof WorkerUnavailableError) {
        return res.status(error.status).send({ message: error.message });
      }
      console.log(`createFlowrun: ${error}`);
      return res.status(500).send({ message: "Internal error occurred" });
    }
  }
}
