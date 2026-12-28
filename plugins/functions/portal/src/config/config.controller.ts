import {
  Body,
  Controller,
  Get,
  HttpException,
  Middleware,
  Param,
  Put,
  Query,
} from "@danet/core";
import { RequestContextMiddleware } from "../common/request-context.middleware.ts";
import { ConfigService } from "./config.service.ts";
import { ConfigUpdateDto } from "./dto/config.update.dto.ts";

export const parseTypes = (types: string | undefined): string[] => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(types ?? "");
  } catch {
    throw new HttpException(400, "Invalid types");
  }
  if (!Array.isArray(parsed) || !parsed.every((t) => typeof t === "string")) {
    throw new HttpException(400, "Invalid types");
  }
  return parsed;
};

@Middleware(RequestContextMiddleware)
@Controller("system-portal/config")
export class ConfigController {
  constructor(private readonly configService: ConfigService) {}

  @Get("types")
  async getConfigValuesByTypes(@Query("types") types: string) {
    return await this.configService.getRedactedConfigValuesByTypes(
      parseTypes(types)
    );
  }

  @Get("public/types")
  async getPublicConfigValuesByTypes(@Query("types") types: string) {
    return await this.configService.getPublicConfigValuesByTypes(
      parseTypes(types)
    );
  }

  @Get("public/:type")
  async getPublicConfigByType(@Param("type") type: string) {
    const config = await this.configService.getPublicConfigValuesByTypes([
      type,
    ]);
    return { type, value: config[type] || null };
  }

  @Get("secret/types")
  async getSecretConfigValuesByTypes(@Query("types") types: string) {
    return await this.configService.getConfigValuesByTypes(parseTypes(types));
  }

  @Get("secret/:type")
  async getSecretConfigByType(@Param("type") type: string) {
    const config = await this.configService.getConfigValuesByTypes([type]);
    return { type, value: config[type] || null };
  }

  @Get(":type")
  async getConfigByType(@Param("type") type: string) {
    const config = await this.configService.getRedactedConfigValuesByTypes([
      type,
    ]);
    return { type, value: config[type] || null };
  }

  @Put()
  async insertOrUpdateConfigs(@Body() configUpdateDtos: ConfigUpdateDto[]) {
    return await this.configService.insertOrUpdateConfigs(configUpdateDtos);
  }
}
