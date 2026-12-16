import express from "npm:express";
import { noCdmErrorHandler } from "../_shared/no-cdm.ts";
import { DatasetRouter } from "./router.ts";

const app = express();

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb" }));
app.use("/gateway/api/dataset", new DatasetRouter().router);
app.use(noCdmErrorHandler);
app.listen(8000);
