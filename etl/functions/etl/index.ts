import express from "npm:express";
import { ConceptMappingSuggestionController } from "./src/controllers/ConceptMappingSuggestionController.ts";
import { DataTransformationController } from "./src/controllers/DataTransformationController.ts";
import { EtlRunController } from "./src/controllers/EtlRunController.ts";
import { PerseusController } from "./src/controllers/PerseusController.ts";
import { WhiteRabbitController } from "./src/controllers/WhiteRabbitController.ts";
import extractUsernameFromJwt from "./src/middlewares/extractUsernameFromJwt.ts";
import dataSource from "./src/db/datasource.ts";

// jobplugins-init owns the schema. An unavailable store must fail startup.
await dataSource.initialize();
// Resolve every mapped column, including on an empty database.
for (const entity of dataSource.entityMetadatas) {
  await dataSource.getRepository(entity.target).createQueryBuilder("record").limit(0).getMany();
}
const app = express();
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));
app.use(extractUsernameFromJwt);
app.use("/etl-api/dataflow", new DataTransformationController().router);
app.use("/etl-api/concept-mapping-suggestions", new ConceptMappingSuggestionController().router);
app.use("/etl-api/white-rabbit", new WhiteRabbitController().router);
app.use("/etl-api/perseus", new PerseusController().router);
app.use("/etl-api/runs", new EtlRunController().router);
app.listen(8000);
