import { MigrationInterface, QueryRunner } from "npm:typeorm";

export class AddDatasetSchemaOption17969472000000 implements MigrationInterface {
  name = "AddDatasetSchemaOption17969472000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "portal"."dataset"
      ADD COLUMN IF NOT EXISTS "schema_option" varchar NOT NULL DEFAULT 'existing_cdm'
    `);
    await queryRunner.query(`
      UPDATE "portal"."dataset"
      SET "schema_option" = 'fhir'
      WHERE "fhir_dataset_id" IS NOT NULL
    `);
    // The 'existing_cdm' default stays: raw SQL inserts (CI and local http-test
    // scripts) don't set schema_option, and every pre-No CDM dataset was existing_cdm.
    await queryRunner.query(`
      ALTER TABLE "portal"."dataset"
      ALTER COLUMN "dialect" DROP NOT NULL,
      ALTER COLUMN "database_code" DROP NOT NULL,
      ALTER COLUMN "result_schema_name" DROP NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "portal"."dataset"
      SET "dialect" = COALESCE("dialect", 'postgres'),
          "database_code" = COALESCE("database_code", ''),
          "result_schema_name" = COALESCE("result_schema_name", '')
      WHERE "schema_option" = 'no_cdm'
    `);
    await queryRunner.query(`
      ALTER TABLE "portal"."dataset"
      ALTER COLUMN "dialect" SET NOT NULL,
      ALTER COLUMN "database_code" SET NOT NULL,
      ALTER COLUMN "result_schema_name" SET NOT NULL,
      DROP COLUMN IF EXISTS "schema_option"
    `);
  }
}
