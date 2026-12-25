import { Transform, Type } from 'npm:class-transformer'
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNotEmptyObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Validate,
  ValidateIf,
  ValidateNested
} from 'npm:class-validator'
import { CDM_SCHEMA_OPTION, CDM_SCHEMA_OPTIONS, DATABASE_DIALECTS, VISIBILITY_STATUS } from '../../common/const.ts'
import {
  type CdmSchemaOption,
  type DatabaseDialect,
  IDatasetAttribute,
  IDatasetDashboardBaseDto,
  IDatasetDetailBaseDto,
  IDatasetDto,
  type VisibilityStatus
} from '../../types.d.ts'
import { IsDatasetAttributeValueValid } from '../validator/dataset-attribute.validator.ts'

// No CDM datasets carry metadata only: database, schema, data model and PA config fields do not apply.
const requiresCdmConfig = (o: { schemaOption?: string }) => o.schemaOption !== CDM_SCHEMA_OPTION.NO_CDM

export class DatasetDetailDto implements IDatasetDetailBaseDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  name: string

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(200)
  summary: string

  description: string

  @IsBoolean()
  showRequestAccess: boolean
}

export class DatasetDashboardBaseDto implements IDatasetDashboardBaseDto {
  @IsString()
  @IsNotEmpty()
  name: string

  @IsString()
  @IsNotEmpty()
  url: string

  @IsString()
  @IsNotEmpty()
  basePath: string
}

export class DatasetCustomAttribute implements IDatasetAttribute {
  @IsNotEmpty()
  attributeId: string

  @IsNotEmpty()
  @Validate(IsDatasetAttributeValueValid)
  value: string
}

export class DatasetDto implements IDatasetDto {
  @IsNotEmpty()
  @IsUUID()
  id: string

  type?: string

  @IsNotEmpty()
  tokenDatasetCode: string

  @IsNotEmpty()
  @IsUUID()
  tenantId: string

  @IsNotEmpty()
  @IsIn(CDM_SCHEMA_OPTIONS)
  schemaOption: CdmSchemaOption

  @ValidateIf(requiresCdmConfig)
  @IsNotEmpty()
  @IsIn(DATABASE_DIALECTS)
  dialect?: DatabaseDialect | null

  @ValidateIf(requiresCdmConfig)
  @IsNotEmpty()
  databaseCode?: string | null

  @IsOptional()
  @IsString()
  @MaxLength(128)
  @Matches(/^[a-zA-Z_][a-zA-Z0-9_]*$/, {
    message: 'cacheId must be a SQL identifier: letters/digits/underscore, starting with a letter or underscore',
  })
  cacheId: string | null

  @ValidateIf(o => ['custom_cdm', 'existing_cdm'].includes(o.schemaOption))
  @IsNotEmpty()
  schemaName?: string | null

  @ValidateIf(o => ['custom_cdm', 'existing_cdm'].includes(o.schemaOption))
  @IsNotEmpty()
  vocabSchemaName?: string | null

  @ValidateIf(requiresCdmConfig)
  @IsNotEmpty()
  resultsSchemaName?: string | null

  @ValidateIf(requiresCdmConfig)
  @IsNotEmpty()
  dataModel?: string | null

  @IsOptional()
  plugin?: string | null

  @ValidateIf(requiresCdmConfig)
  @IsNotEmpty()
  @IsUUID()
  paConfigId?: string | null

  @IsNotEmpty()
  @IsIn(VISIBILITY_STATUS)
  visibilityStatus: VisibilityStatus

  @ValidateNested()
  @IsNotEmptyObject()
  @Type(() => DatasetDetailDto)
  detail: DatasetDetailDto

  @ValidateNested()
  @Type(() => DatasetDashboardBaseDto)
  @IsArray()
  dashboards: DatasetDashboardBaseDto[]

  @ValidateNested()
  @Type(() => DatasetCustomAttribute)
  @IsArray()
  attributes: DatasetCustomAttribute[]

  @IsArray()
  tags: string[]
}
