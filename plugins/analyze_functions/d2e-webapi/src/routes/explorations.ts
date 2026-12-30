import { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { ExplorationListResponseDto } from "../dto/explorations.ts";
import { getExplorationList } from "../services/cohortdefinition.service.ts";

// deno-lint-ignore require-await
export const explorations: FastifyPluginAsyncZod = async function (app) {
  app.get(
    "/",
    {
      schema: {
        description:
          "Returns the Patient Analytics explorations of the dataset, each with its materialized cohort, and whether the dataset can materialize cohorts",
        tags: ["explorations"],
        response: { 200: ExplorationListResponseDto },
        security: [{ bearerAuth: [], datasetid: [] }],
      },
    },
    async (req, res) => {
      const result = await getExplorationList(req.token, req.datasetId);
      res.send(result);
    },
  );
};
