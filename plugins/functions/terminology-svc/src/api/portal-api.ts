// @ts-types="npm:@types/express"
import { Request } from "express";
import { Agent } from "http";
import { env } from "../env.ts";
import { assertHasCdm } from "../../../_shared/no-cdm.ts";
import { ConceptSet } from "../types.ts";

interface CreateConceptSetDto {
  serviceArtifact: any;
}
interface UpdateConceptSetDto {
  id: number;
  serviceArtifact: any;
}

export class SystemPortalAPI {
  private readonly token: string;
  private readonly url: string;
  private readonly agent: Agent;
  private portalapi: any;

  constructor(request: Request) {
    this.token = request.headers["authorization"]!;
    this.agent = new Agent({ keepAlive: true });
    if (env.SERVICE_ROUTES.portalServer) {
      this.url = env.SERVICE_ROUTES.portalServer;
      // this.httpsAgent = new Agent({
      //   rejectUnauthorized: true,
      //   ca: env.TLS__INTERNAL__CA_CRT,
      // });
    } else {
      throw new Error("No url is set for PortalAPI");
    }
    this.portalapi = Trex.tokioChannel("d2e-functions/portal");
  }

  private async getDataset(datasetId: string): Promise<{
    databaseCode: string;
    dialect: string;
    schemaName: string;
    vocabSchemaName: string;
  }> {
    console.info(`Portal request to get dataset info for id : ${datasetId}`);
    const errorMessage = `Error while getting dataset info for id : ${datasetId}`;
    try {
      const options = await this.createOptions();
      const url = `${this.url}/dataset?datasetId=${encodeURIComponent(
        datasetId
      )}`;
      const result = await this.portalapi.get(url, options);
      return result.data;
    } catch (error) {
      console.error(`${errorMessage}: ${error}`);
      throw new Error(errorMessage);
    }
  }

  async getDatasetDetails(datasetId: string) {
    const dataset = await this.getDataset(datasetId);
    if (!dataset) {
      throw new Error(`Could not find dataset with datasetId: ${datasetId}`);
    }

    assertHasCdm(dataset);

    if (!dataset.databaseCode) {
      throw new Error(
        `Database code does not exist for datasetId: ${datasetId}`
      );
    }

    if (!dataset.schemaName) {
      throw new Error(`schemaName does not exist for datasetId: ${datasetId}`);
    }

    if (!dataset.vocabSchemaName) {
      throw new Error(
        `vocabSchemaName does not exist for datasetId: ${datasetId}`
      );
    }

    return {
      databaseCode: dataset.databaseCode,
      // webapi-managed datasets attach the DuckDB cache under their cache_id
      // (UUID-derived, leading-underscore for digit-prefixed ids). Fall back to
      // databaseCode for legacy rows that pre-date cache_id alignment.
      cacheId: dataset.cacheId ?? dataset.databaseCode,
      schemaName: dataset.schemaName,
      vocabSchemaName: dataset.vocabSchemaName,
      dialect: dataset.dialect,
    };
  }

  async getUserConceptSets(userId: string, datasetId: string): Promise<any> {
    console.info("Portal request to get concept sets");
    const errorMessage = "Error while getting concept sets";
    try {
      const options = await this.createOptions();
      const url = `${
        this.url
      }/user-artifact/${userId}/concept_sets/shared/list?datasetId=${encodeURIComponent(
        datasetId
      )}`;
      const result = await this.portalapi.get(url, options);
      return result.data;
    } catch (error) {
      console.error(`${errorMessage}: ${error}`);
      throw new Error(errorMessage);
    }
  }

  async getConceptSetById(id: number, datasetId: string): Promise<ConceptSet> {
    console.info(`Portal request to get concept set for id ${id}`);
    const errorMessage = `Error while getting concept set for id ${id}`;
    try {
      const options = await this.createOptions();
      const url = `${
        this.url
      }/user-artifact/concept_sets/${id}?datasetId=${encodeURIComponent(
        datasetId
      )}`;
      const result = await this.portalapi.get(url, options);
      return result.data as ConceptSet;
    } catch (error) {
      console.error(`${errorMessage}: ${error}`);
      throw new Error(errorMessage);
    }
  }

  async createConceptSet(
    input: CreateConceptSetDto,
    datasetId: string
  ): Promise<any> {
    console.info("Portal request to create concept set");
    const errorMessage = "Error while creating concept set";
    try {
      const options = await this.createOptions();
      const url = `${
        this.url
      }/user-artifact/concept_sets?datasetId=${encodeURIComponent(datasetId)}`;
      const result = await this.portalapi.post(url, input, options);
      return result.data;
    } catch (error) {
      console.error(`${errorMessage}: ${error}`);
      throw new Error(errorMessage);
    }
  }

  async updateConceptSet(
    input: UpdateConceptSetDto,
    datasetId: string
  ): Promise<any> {
    console.info(`Portal request to update concept set for id: ${input.id}`);
    const errorMessage = `Error while updating concept set for id: ${input.id}`;
    try {
      const options = await this.createOptions();
      const url = `${
        this.url
      }/user-artifact/concept_sets?datasetId=${encodeURIComponent(datasetId)}`;
      const result = await this.portalapi.put(url, input, options);
      return result.data;
    } catch (error) {
      console.error(`${errorMessage}: ${error}`);
      throw new Error(errorMessage);
    }
  }

  async deleteConceptSet(
    userId: string,
    id: number,
    datasetId: string
  ): Promise<any> {
    console.info(`Portal request to delete concept set for id: ${id}`);
    const errorMessage = `Error while deleting concept set for id: ${id}`;
    try {
      const options = await this.createOptions();
      const url = `${
        this.url
      }/user-artifact/${userId}/concept_sets/${id}?datasetId=${encodeURIComponent(
        datasetId
      )}`;
      const result = await this.portalapi.delete(url, options);
      return result.data;
    } catch (error) {
      console.error(`${errorMessage}: ${error}`);
      throw new Error(errorMessage);
    }
  }

  async getConceptSetSequenceNextval(datasetId: string) {
    console.info(`Portal request to get concept set sequence nextval`);
    const errorMessage = `Error getting concept set sequence nextval`;
    try {
      const options = await this.createOptions();
      const url = `${this.url}/user-artifact/concept_sets/sequence/nextval`;

      const params = new URLSearchParams();
      params.append("datasetId", datasetId);

      const result = await this.portalapi.get(url, {
        params,
        ...options,
      });
      return result.data;
    } catch (error) {
      console.error(`${errorMessage}: ${error}`);
      throw new Error(errorMessage);
    }
  }

  private async createOptions() {
    let options = {};

    options = {
      headers: {
        Authorization: this.token,
      },
      timeout: 30000,
      httpAgent: this.agent,
    };
    return options;
  }

  async getHybridSearchConfig() {
    const errorMessage = `Error getting hybrid search config`;
    try {
      const options = await this.createOptions();
      const url = `${this.url}/config/hybrid-search`;
      const result = await this.portalapi.get(url, options);
      return result.data;
    } catch (error) {
      console.error(`${errorMessage}: ${error}`);
      throw new Error(errorMessage);
    }
  }
}
