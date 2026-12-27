import { Injectable, SCOPE } from "@danet/core";
import axios, { AxiosRequestConfig } from "../../../_shared/_axios.ts";
import { services } from "../env.ts";
import {
  IDatabaseSchemaFilterResult,
  IDatasetFilterParamsDto,
  IDatasetFilterScopesResult,
} from "../types.d.ts";
import { RequestContextService } from "../common/request-context.service.ts";
import { createLogger } from "../logger.ts";
// import { Agent } from "node:https";

@Injectable({ scope: SCOPE.REQUEST })
export class AnalyticsApi {
  private readonly url: string;
  private readonly requestContextService: RequestContextService;
  private readonly jwt: string;
  private readonly channel;
  private readonly logger = createLogger(this.constructor.name);
  // private readonly httpsAgent: Agent

  constructor(requestContextService: RequestContextService) {
    this.requestContextService = requestContextService;
    this.jwt = this.requestContextService.getOriginalToken() || "";
    if (services.analytics) {
      this.url = services.analytics;
      this.channel = Trex.tokioChannel("d2e-functions/analytics-svc");
      // this.httpsAgent = new Agent({
      //   rejectUnauthorized: true,
      //   ca: env.SSL_CA_CERT
      // })
    } else {
      throw new Error("No url is set for AnalyticsApi");
    }
  }

  async getFilterScopes(
    datasetsWithSchema: object[]
  ): Promise<IDatasetFilterScopesResult> {
    const url = `${this.url}/analytics-svc/api/services/dataset-filter/filter-scopes`;
    return await this.post(
      url,
      { datasetsWithSchema },
      "Failed to get dataset filter scopes"
    );
  }

  async getDatabaseSchemaFilter(
    datasetsWithSchema: { databaseCode: string; cacheId: string | null; schemaName: string }[],
    filterParams: IDatasetFilterParamsDto
  ): Promise<IDatabaseSchemaFilterResult> {
    const url = `${this.url}/analytics-svc/api/services/dataset-filter/database-schema-filter`;
    return await this.post(
      url,
      { datasetsWithSchema, filterParams },
      "Failed to get dataset filter results"
    );
  }

  private async post(url: string, body: object, failureMessage: string) {
    try {
      const result = await this.channel.post(url, body, this.getRequestConfig());
      return result.data;
    } catch (error) {
      this.handleError(error, failureMessage);
    }
  }

  // Danet serializes a thrown error's own properties into the response, so rethrow a plain Error.
  private handleError(error, failureMessage: string): never {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    this.logger.error(`${failureMessage}: status ${status}, ${error?.message}`);
    throw new Error(failureMessage);
  }

  private getRequestConfig(): AxiosRequestConfig {
    return {
      headers: {
        Authorization: this.jwt,
      },
      // httpsAgent: this.httpsAgent,
    };
  }
}
