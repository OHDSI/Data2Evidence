import { WEBAPI_DATAMART_DATASET_TYPE } from "../_shared/dataset-types.ts";
import { NO_CDM_RESPONSE } from "../_shared/no-cdm.ts";
import express, { NextFunction, Request, Response } from "npm:express";
import { Buffer } from "node:buffer";
import fs from "node:fs/promises";
import path from "node:path";
import { v4 as uuidv4 } from "npm:uuid";
import { AnalyticsSvcAPI } from "./api/AnalyticsSvcAPI.ts";
import { DbCredentialsAPI } from "./api/DbCredentialsAPI.ts";
import { FhirGatewayAPI } from "./api/FhirGatewayAPI.ts";
import { JobPluginsAPI } from "./api/JobpluginsAPI.ts";
import { PortalAPI } from "./api/PortalAPI.ts";
import {
  CDMSchemaTypes,
  DbDialect,
  NON_WEBAPI_DATASET_TYPES,
  SourceDatasetType,
} from "./const.ts";
import { env } from "./env.ts";
import { generateDatasetSchema } from "./GenerateDatasetSchema.ts";
import { ShinyLiveService } from "./services/shinylive.service.ts";
import { getDatamartCreationError } from "./utils.ts";
import { getSnapshotConfigError } from "../_shared/webapi-datamart-config.ts";

// Any value the portal's uuid column accepts, whatever its UUID version.
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface DashboardCode {
  id: number;
  datasetId: string;
  name: string;
  type: string;
  code: string;
  language?: string;
}

export class DatasetRouter {
  public router = express.Router();
  private readonly logger = console;
  private readonly shinyLiveService: ShinyLiveService;

  constructor() {
    this.shinyLiveService = new ShinyLiveService();
    this.registerRoutes();
  }

  private schemaCase(schemaName: string, dialect: DbDialect) {
    switch (dialect) {
      case DbDialect.Hana:
        return schemaName.toUpperCase();
      case DbDialect.Postgres:
        return schemaName.toLowerCase();
      default:
        return schemaName.toLowerCase();
    }
  }

  private registerRoutes() {
    this.router.get(
      "/cdm-schema/snapshot/metadata",
      async (req: Request, res: Response) => {
        const { datasetId } = req.query || {};

        if (!datasetId) {
          return res.status(400).send(`datasetId is required`);
        } else if (typeof datasetId !== "string") {
          return res.status(400).send(`datasetId query param is invalid`);
        }

        const token = req.headers.authorization!;
        const analyticsSvcAPI = new AnalyticsSvcAPI(token);

        try {
          const metadata =
            await analyticsSvcAPI.getCdmSchemaSnapshotMetadata(datasetId);
          return res.status(200).json(metadata);
        } catch (error: any) {
          if (error?.status === 400 && error.response?.data?.code === NO_CDM_RESPONSE.code) {
            return res.status(400).send(NO_CDM_RESPONSE.message);
          }
          // Keep other client errors' status, but not analytics-svc's body.
          if (error?.status >= 400 && error.status < 500) {
            return res
              .status(error.status)
              .send("Request rejected by analytics-svc");
          }
          this.logger.error(
            `Error when getting CDM schema snapshot metadata: ${JSON.stringify(
              error,
            )}`,
          );
          res
            .status(500)
            .send("Error when getting CDM schema snapshot metadata");
        }
      },
    );

    this.router.get("/cohorts", async (req: Request, res: Response) => {
      const { datasetId } = req.query || {};

      if (!datasetId) {
        return res.status(400).send(`datasetId is required`);
      } else if (typeof datasetId !== "string") {
        return res.status(400).send(`datasetId query param is invalid`);
      }

      try {
        const analyticsSvcAPI = new AnalyticsSvcAPI(req.headers.authorization!);
        const result = await analyticsSvcAPI.getAllCohorts(datasetId);
        return res.status(200).json(result);
      } catch (error) {
        this.logger.error(
          `Error when getting cohorts: ${JSON.stringify(error)}`,
        );
        res.status(500).send("Error when getting cohorts");
      }
    });

    this.router.post(
      "/",
      generateDatasetSchema,
      async (req: Request, res: Response) => {
        const token = req.headers.authorization!;
        const portalAPI = new PortalAPI(token);
        const jobpluginsAPI = new JobPluginsAPI(token);

        const id = uuidv4();

        const {
          type,
          tokenStudyCode,
          tenantId,
          schemaOption,
          vocabSchemaValue,
          resultsSchemaValue,
          dialect,
          databaseCode,
          schemaName,
          dataModel,
          plugin,
          paConfigId,
          visibilityStatus,
          detail,
          dashboards,
          attributes,
          tags,
          cacheDatasetName,
          cacheDatasetType,
          webApiManaged,
          loadCsvs,
        } = req.body;

        // Token study code validation
        const tokenFormat = /^[a-zA-Z0-9_]{1,80}$/;
        if (!tokenStudyCode.match(tokenFormat)) {
          this.logger.error(
            `Token dataset code ${tokenStudyCode} has invalid format`,
          );
          return res.status(400).send("Token dataset code format is invalid");
        } else if (await portalAPI.hasDataset(tokenStudyCode)) {
          this.logger.error(
            `Provided token dataset code ${tokenStudyCode} is already used`,
          );
          return res.status(400).send("Token dataset code is already used");
        }

        let vocabSchema: string | undefined;
        let resultsSchemaName: string | undefined;
        let fhirSchemaName: string | undefined;
        let fhirDatasetId: string | undefined;
        let flowRunId: string | undefined;

        const isOmopDataModel =
          typeof dataModel === "string" &&
          dataModel.toLowerCase().startsWith("omop");

        const isFhirDataset = type === SourceDatasetType.FHIR;
        const isNoCdm = schemaOption === CDMSchemaTypes.NoCDM;
        const isWebApiManaged = isNoCdm
          ? false
          : typeof webApiManaged === "boolean"
            ? webApiManaged
            : isOmopDataModel;

        if (isWebApiManaged && !isOmopDataModel) {
          return res
            .status(400)
            .send("WebAPI-managed datasets require an OMOP data model");
        }

        if (cacheDatasetName || cacheDatasetType) {
          return res
            .status(400)
            .send("Creating cache datasets is no longer supported");
        }

        if (
          !isNoCdm &&
          !isWebApiManaged &&
          !NON_WEBAPI_DATASET_TYPES.includes(type)
        ) {
          return res
            .status(400)
            .send(
              `Dataset type '${type}' is not supported; create a WebAPI-managed dataset instead`,
            );
        }

        // Incoming dataset type is either SourceDatasetType.FHIR or SourceDatasetType.SOURCE
        if (isNoCdm) {
          vocabSchema = undefined;
          resultsSchemaName = undefined;
        } else if (isFhirDataset) {
          // Resolve fhirDatasetId here
          // Fail portal dataset creation if fhir dataset creation fails
          try {
            this.logger.info(
              `Attempting to create FHIR dataset for portal dataset '${tokenStudyCode}'..`,
            );

            const fhirGatewayAPI = new FhirGatewayAPI(token);

            fhirDatasetId = await fhirGatewayAPI.createFhirDataset(
              id,
              tokenStudyCode,
            );

            this.logger.info(
              `FHIR dataset created with id '${fhirDatasetId}' for portal dataset '${tokenStudyCode}'`,
            );
          } catch (error) {
            this.logger.error(
              `Failed to create FHIR dataset for portal dataset '${tokenStudyCode}'! ${error}`,
            );
            return res.status(500).send("Failed to create FHIR dataset");
          }

          fhirSchemaName = fhirDatasetId.replace(/-/g, "_");
          vocabSchema = fhirSchemaName;
          resultsSchemaName = fhirSchemaName;
        } else {
          vocabSchema = vocabSchemaValue ? vocabSchemaValue : schemaName;
          resultsSchemaName = resultsSchemaValue
            ? resultsSchemaValue
            : `${schemaName}_results`;

          if (schemaOption === CDMSchemaTypes.ExistingCDM) {
            const dbAPI = new DbCredentialsAPI(token);
            const dbList = await dbAPI.getDbList();
            const db = dbList.find((d) => d.code === databaseCode);

            if (!db) {
              this.logger.error(
                `Database with code ${databaseCode} does not exist`,
              );
              return res.status(400).send("Database does not exist");
            }

            if (!db.vocab_schemas.includes(schemaName)) {
              this.logger.info(
                `Vocab schema ${schemaName} does not exist in database ${databaseCode}. Appending it to the database`,
              );

              await dbAPI.updateDbDetails({
                id: databaseCode,
                vocabSchemas: [...db.vocab_schemas, schemaName],
              });
            }
          }
        }

        try {
          this.logger.info(`Creating new dataset in Portal with id ${id}`);
          const newDatasetInput = {
            id,
            type: isNoCdm ? undefined : isWebApiManaged ? "webapi" : type,
            tokenDatasetCode: tokenStudyCode,
            schemaOption,
            dialect: isNoCdm
              ? null
              : isFhirDataset
                ? DbDialect.Duckdb
                : (dialect as DbDialect),
            databaseCode: isNoCdm
              ? null
              : isFhirDataset
                ? env.FHIR_DATABASE_CODE
                : databaseCode,
            schemaName: isNoCdm
              ? null
              : isFhirDataset
                ? fhirSchemaName
                : schemaName,
            vocabSchemaName: isNoCdm ? null : vocabSchema,
            resultsSchemaName: isNoCdm ? null : resultsSchemaName,
            dataModel: isNoCdm ? null : dataModel,
            plugin: isNoCdm ? null : plugin,
            tenantId,
            paConfigId: isNoCdm ? null : paConfigId,
            visibilityStatus: isWebApiManaged ? "DEFAULT" : visibilityStatus,
            detail,
            dashboards,
            attributes,
            tags,
            fhirDatasetId: isFhirDataset ? fhirDatasetId : undefined,
          };

          let newDataset;
          try {
            newDataset = await portalAPI.createDataset(newDatasetInput);
          } catch (createError: any) {
            const status = createError.status || createError.response?.status;
            const responseData = createError.response?.data;
            this.logger.error(
              `Error creating dataset: ${createError.message}, status: ${status}, data: ${JSON.stringify(responseData)}`,
            );

            if (isFhirDataset && fhirDatasetId) {
              this.logger.info(
                `Cleaning up FHIR dataset with id '${fhirDatasetId}' due to portal dataset creation failure`,
              );
              try {
                const fhirGatewayAPI = new FhirGatewayAPI(token);
                await fhirGatewayAPI.deleteFhirDataset(fhirDatasetId);
                this.logger.info(
                  `Successfully cleaned up FHIR dataset with id '${fhirDatasetId}'`,
                );
              } catch (deleteError) {
                this.logger.error(
                  `Failed to clean up FHIR dataset with id '${fhirDatasetId}'! It must be manually deleted. ${deleteError}`,
                );
              }
            }

            // Return 400 for client errors, 500 for server errors
            const httpStatus = status >= 400 && status < 500 ? status : 500;
            return res
              .status(httpStatus)
              .json(responseData || { error: createError.message });
          }

          // Create CDM & Custom schemas. Runs after the portal dataset exists so the
          // flow can target the portal-assigned cache_id (and trex has attached
          // <cache_id>.db during dataset creation).
          if (
            !isFhirDataset &&
            schemaName &&
            (schemaOption == CDMSchemaTypes.CreateCDM ||
              schemaOption == CDMSchemaTypes.CustomCDM)
          ) {
            try {
              this.logger.info(
                `Create CDM schema ${schemaName} with ${dataModel} on ${databaseCode}`,
              );

              const { cacheId } = (await portalAPI.getDataset(id)) as {
                cacheId?: string;
              };

              const options = {
                options: {
                  flow_action_type: "create_datamodel",
                  database_code: databaseCode,
                  cache_id: cacheId ?? databaseCode,
                  data_model: dataModel,
                  schema_name: schemaName,
                  cache_schema_name: this.schemaCase(
                    schemaName,
                    dialect as DbDialect,
                  ),
                  vocab_schema: vocabSchema,
                  results_schema: resultsSchemaName,
                  plugin: plugin,
                  ...(typeof loadCsvs === "boolean" && { load_csvs: loadCsvs }),
                },
              };
              const datamodelFlowRunDto = {
                flowRunName: `datamodel-create-${schemaName}`,
                options: options,
              };

              flowRunId =
                await jobpluginsAPI.createDatamodelFlowRun(datamodelFlowRunDto);
            } catch (error) {
              this.logger.error(
                `Error while creating new CDM schema! ${error}`,
              );
              try {
                await portalAPI.deleteDataset(id);
              } catch (deleteError) {
                this.logger.error(
                  `Failed to clean up dataset '${id}' after CDM schema flow failure! It must be manually deleted. ${deleteError}`,
                );
              }
              return res.status(500).send("Error while creating CDM schema");
            }
          }

          return res.status(200).json({
            id: newDataset.id,
            flowRunId,
          });
        } catch (error) {
          this.logger.error(
            `Error while creating dataset: ${JSON.stringify(error)}`,
          );
          res.status(500).send("Error while creating dataset");
        }
      },
    );

    this.router.post("/snapshot", async (req: Request, res: Response) => {
      const token = req.headers.authorization!;
      const portalAPI = new PortalAPI(token);
      const jobpluginsAPI = new JobPluginsAPI(token);

      const {
        sourceStudyId,
        newStudyName,
        type,
      } = req.body;
      // null means "no config", as a missing field does.
      let snapshotCopyConfig = req.body.snapshotCopyConfig ?? undefined;
      const parent = await portalAPI.getDataset(sourceStudyId);
      const { dialect, schemaName, resultsSchemaName } = parent;

      if (parent.type === SourceDatasetType.SOURCE) {
        return res
          .status(400)
          .send("Creating new versions of source datasets is no longer supported");
      }
      // Checked first: such a dataset has no type, so the data mart check below
      // would refuse it with a less helpful message.
      if (parent.schemaOption === CDMSchemaTypes.NoCDM) {
        return res.status(400).send(NO_CDM_RESPONSE.message);
      }
      // Without one, the copy takes the parent's configuration.
      const paConfigId = req.body.paConfigId ?? undefined;
      if (
        paConfigId !== undefined &&
        (typeof paConfigId !== "string" || !UUID_PATTERN.test(paConfigId))
      ) {
        return res.status(400).send("paConfigId must be a UUID");
      }
      const datamartError = getDatamartCreationError(
        parent,
        snapshotCopyConfig,
        type,
      );
      if (datamartError) {
        return res.status(400).send(datamartError);
      }

      // The dialog names a cohort; its patients are resolved here so the flow
      // and the stored config only ever hold the resolved list.
      if (snapshotCopyConfig?.cohortDefinitionId != null) {
        const { cohortDefinitionId, ...rest } = snapshotCopyConfig;
        let patientIds: (number | string)[] | null;
        try {
          patientIds = await new AnalyticsSvcAPI(token).getCohortPatientIds(
            sourceStudyId,
            cohortDefinitionId,
          );
        } catch (error) {
          this.logger.error(
            `Error when resolving cohort ${cohortDefinitionId}: ${error}`,
          );
          return res.status(502).send("Error when resolving the cohort's patients");
        }
        if (patientIds === null) {
          return res.status(400).send(
            `Cohort ${cohortDefinitionId} was not found in the dataset`,
          );
        }
        if (patientIds.length === 0) {
          return res.status(400).send(
            `Cohort ${cohortDefinitionId} has no patients to copy`,
          );
        }
        snapshotCopyConfig = {
          ...rest,
          patientsToBeCopied: [...new Set(patientIds)],
        };
        // Config problems were already returned as 400 above, so a failure
        // here means the resolved ids themselves are invalid: a server-side
        // data fault, not something the caller can fix.
        const resolvedError = getSnapshotConfigError(snapshotCopyConfig);
        if (resolvedError) {
          this.logger.error(
            `Resolved patient list for cohort ${cohortDefinitionId} is invalid: ${resolvedError}`,
          );
          return res.status(502).send("Error when resolving the cohort's patients");
        }
      }

      const id = uuidv4();
      const newSchemaName = this.schemaCase(
        `CDM${id}`.replace(/-/g, ""),
        dialect as DbDialect,
      );

      try {
        // The data-mart flow writes the vocabulary into the new CDM schema and
        // keeps the parent's results schema name, so the row must say the same
        // whatever the request sent: WebAPI's daimons are built from it.
        const snapshotRequest = {
          id,
          sourceDatasetId: sourceStudyId,
          newDatasetName: newStudyName,
          schemaName: newSchemaName,
          vocabSchemaName: newSchemaName,
          resultsSchemaName,
          timestamp: new Date(),
          // Set here, not copied from the request, which may omit it: services recognise a data mart by this type.
          type: WEBAPI_DATAMART_DATASET_TYPE,
          flowParameters: snapshotCopyConfig
            ? { snapshotCopyConfig }
            : undefined,
          paConfigId,
        };

        this.logger.info("Copying dataset in Portal");
        const newDataset = await portalAPI.copyDataset(snapshotRequest);

        this.logger.info(
          `Copy CDM schema from ${schemaName} to ${newSchemaName} with config: (${JSON.stringify(
            snapshotCopyConfig,
          )})`,
        );
        let flowRunId: string | undefined;
        try {
          const datamartResult =
            await jobpluginsAPI.createDatamartCacheFlowRun(
              sourceStudyId,
              newDataset.id,
              snapshotCopyConfig,
              undefined,
              `datamart-snapshot-${schemaName}`,
            );
          flowRunId = datamartResult?.flowRunId;
        } catch (error) {
          this.logger.error(`Error copying CDM schema! ${error}`);
          throw new Error(`Error copying CDM schema! ${error}`);
        }

        // Registered only after the build has started, so a failed start
        // leaves no WebAPI source behind. A failed registration does not fail
        // the request: the data mart exists and its build is running.
        const registration = await portalAPI.syncWebApiSource(newDataset.id);
        if (!registration.synced) {
          this.logger.error(
            `Data mart ${newDataset.id} was created, but its WebAPI source was not registered: ${registration.reason}. ` +
              `Retry with POST /system-portal/dataset/${newDataset.id}/sync-webapi-source`,
          );
        }

        return res.status(200).json({ ...newDataset, flowRunId });
      } catch (error) {
        this.logger.error(
          `Error when copying dataset: ${JSON.stringify(error)}`,
        );
        res.status(500).send(`Error when copying dataset: ${error}`);
      }
    });

    this.router.get("/info", async (req: Request, res: Response) => {
      const { datasetId } = req.query || {};

      if (!datasetId || typeof datasetId !== "string") {
        return res.status(400).send("datasetId is required");
      }

      try {
        const token = req.headers.authorization!;
        const portalAPI = new PortalAPI(token);
        const dataset = await portalAPI.getDataset(datasetId);
        return res.status(200).json({
          type: dataset.type,
          tokenStudyCode: dataset.tokenStudyCode,
        });
      } catch (error) {
        this.logger.error(
          `Error when getting dataset info: ${JSON.stringify(error)}`,
        );
        res.status(500).send("Error when getting dataset info");
      }
    });

    this.router.get("/dashboard/list", async (req: Request, res: Response) => {
      const { datasetId } = req.query || {};

      if (!datasetId) {
        return res.status(400).send(`datasetId is required`);
      } else if (typeof datasetId !== "string") {
        return res.status(400).send(`datasetId query param is invalid`);
      }

      try {
        const token = req.headers.authorization!;
        const portalAPI = new PortalAPI(token);
        const dashboards = await portalAPI.getDatasetDashboards(datasetId);

        // Map to return id, datasetId, name, and language
        const mapped = dashboards.map((dashboard: DashboardCode) => ({
          id: dashboard.id,
          datasetId: dashboard.datasetId,
          name: dashboard.name,
          language: dashboard.language,
        }));

        this.logger.info(
          `Found ${mapped.length} dashboards for dataset ${datasetId}`,
        );

        return res.status(200).json(mapped);
      } catch (error) {
        this.logger.error(
          `Error when getting dashboards: ${JSON.stringify(error)}`,
        );
        res.status(500).send("Error when getting dashboards");
      }
    });

    this.router.use(
      "/shiny-live/:resourceId",
      async (req: Request, res: Response, next: NextFunction) => {
        const resourceId = req.params.resourceId;
        const [datasetId, type, name, language] = resourceId.split("_");

        if (!datasetId || !type || !name || !language) {
          return res
            .status(400)
            .send(
              "Invalid resource ID format. Expected: datasetId_type_name_language",
            );
        }

        try {
          const staticDir = await this.shinyLiveService.getStaticFilesDir(
            datasetId,
            type,
            name,
            language,
          );

          if (!staticDir) {
            return res.status(404).send("Shinylive application not found");
          }

          express.static(staticDir, {
            index: "index.html",
            fallthrough: true,
          })(req, res, async () => {
            const requestedPath =
              req.path === "/" ? "index.html" : req.path.substring(1);
            const encodedSubPath = requestedPath
              .split("/")
              .map(encodeURIComponent)
              .join("/");
            const url = this.shinyLiveService.getPublicUrl(
              datasetId,
              type,
              name,
              language,
              encodedSubPath,
            );

            try {
              const response = await fetch(url);

              if (!response.ok) {
                return res.status(response.status).send("Resource not found");
              }

              const buffer = Buffer.from(await response.arrayBuffer());
              const contentType =
                response.headers.get("content-type") ||
                "application/octet-stream";

              res.set("Content-Type", contentType);
              res.send(buffer);

              const localFilePath = path.join(staticDir, requestedPath);
              try {
                await fs.mkdir(path.dirname(localFilePath), {
                  recursive: true,
                });
                await fs.writeFile(localFilePath, buffer);
              } catch (e) {}
            } catch (err) {
              this.logger.error("[ShinyLive] Proxy error:", err);
              return res.status(502).send("Error fetching resource");
            }
          });
        } catch (error) {
          this.logger.error("[ShinyLive] Error:", { resourceId, error });
          res.status(500).send("Error loading shiny-live application");
        }
      },
    );

    // resourceId format: datasetId_type_name_language
    this.router.delete(
      "/shiny-live/:resourceId",
      async (req: Request, res: Response) => {
        const resourceId = req.params.resourceId;
        const [datasetId, type, name, language] = resourceId.split("_");
        this.logger.info(`Deleting shiny-live resources for ${resourceId}`);

        try {
          await this.shinyLiveService.deleteDatasetShinyLiveResources(
            datasetId,
            type,
            name,
            language,
          );
          return res.status(200).send("Resource deleted successfully");
        } catch (error) {
          this.logger.error(
            `Error deleting shiny-live resources: ${JSON.stringify(error)}`,
          );
          res.status(500).send("Error deleting shiny-live resources");
        }
      },
    );
  }
}
