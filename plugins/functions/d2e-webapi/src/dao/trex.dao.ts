import {
  IWebapiConcept,
  IAncestorsLookup,
  IDomain,
  IVocabulary,
  IRelatedConceptsFromIdentifier,
  IConceptRecordCount,
  IConcept,
  IConceptRecommended,
} from "./types.ts";
import { PortalServerAPI } from "../api/PortalServerAPI.ts";
import { assertHasCdm } from "../../../_shared/no-cdm.ts";
import TrexConnection from "./TrexConnection.ts";
import { ICohortExpression } from "../types.ts";
import { ICohortDefinitionCheckV2ResponseDto } from "../dto/cohortdefinition.ts";

export class TrexDAO {
  private readonly conn: TrexConnection;

  private readonly databaseCode: string;
  private readonly cacheId: string;
  private readonly vocabSchemaName: string;
  private readonly resultsSchemaName: string;

  constructor(
    databaseCode: string,
    cacheId: string,
    schemaName: string,
    vocabSchemaName: string,
    resultsSchemaName: string,
    private readonly dialect = "duckdb"
  ) {
    try {
      this.conn = new TrexConnection(
        databaseCode,
        cacheId,
        schemaName,
        vocabSchemaName,
        resultsSchemaName
      );

      this.databaseCode = databaseCode;
      this.cacheId = cacheId;
      this.vocabSchemaName = vocabSchemaName;
      this.resultsSchemaName = resultsSchemaName;
    } catch (err) {
      console.error("Error getting trex connection, ", err);
      throw err;
    }
  }

  public static async getTrexDao(token: string, datasetId: string) {
    const portalServerApi = new PortalServerAPI(token);
    const dataset = await portalServerApi.getDataset(datasetId);
    assertHasCdm(dataset);
    const {
      databaseCode,
      schemaName,
      vocabSchemaName,
      resultsSchemaName,
    } = dataset;

    return new TrexDAO(
      databaseCode,
      dataset.cacheId ?? dataset.databaseCode,
      schemaName,
      vocabSchemaName,
      resultsSchemaName,
      dataset.dialect
    );
  }

  // Trex binds lists on DuckDB. Its HANA scan wraps SQL in a string and
  // rejects array parameters, so only emit validated integer literals there.
  private conceptLists(...lists: number[][]) {
    if (this.dialect.toLowerCase() !== "hana") {
      return {
        predicates: lists.map((_, i) => `= ANY($${i + 1})`),
        params: lists,
      };
    }

    const predicates = lists.map((ids) => {
      for (const id of ids) {
        if (!Number.isSafeInteger(id)) {
          throw new TypeError("Expected a safe integer concept ID");
        }
      }
      return ids.length ? `IN (${ids.join(", ")})` : "IN (NULL)";
    });
    return { predicates, params: [] };
  }

  private conceptParam(id: number) {
    if (this.dialect.toLowerCase() !== "hana") {
      return { ref: "$1", params: [id] };
    }
    if (!Number.isSafeInteger(id)) {
      throw new TypeError("Expected a safe integer concept ID");
    }
    return { ref: String(id), params: [] };
  }

  // HANA folds unquoted aliases to uppercase while DuckDB keeps them as
  // written, so normalize rows read through lowercase interfaces.
  // deno-lint-ignore no-explicit-any
  private async queryLowercase<T>(sql: string, params: any[] = []): Promise<T[]> {
    const rows: Record<string, unknown>[] = await this.conn.query(sql, params);
    return rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [key.toLowerCase(), value]),
      ) as T
    );
  }

  async getConceptsFromIdentifiers(
    searchConceptIds: number[]
  ): Promise<IWebapiConcept[]> {
    try {
      const { predicates: [list], params } = this.conceptLists(searchConceptIds);
      const sql = `
                select
                      CONCEPT_ID AS CONCEPT_ID,
                      CONCEPT_NAME AS CONCEPT_NAME,
                      COALESCE (STANDARD_CONCEPT, 'N') AS STANDARD_CONCEPT,
                      COALESCE (INVALID_REASON, 'V') AS INVALID_REASON,
                      CONCEPT_CODE AS CONCEPT_CODE,
                      CONCEPT_CLASS_ID AS CONCEPT_CLASS_ID,
                      DOMAIN_ID AS DOMAIN_ID,
                      VOCABULARY_ID AS VOCABULARY_ID,
                      VALID_START_DATE AS VALID_START_DATE,
                      VALID_END_DATE AS VALID_END_DATE
                from
                      ${this.vocabSchemaName}.concept
                where
                      CONCEPT_ID ${list}
                order by
                      CONCEPT_NAME ASC
            `;
      const result = await this.conn.query(sql, params);
      return result;
    } catch (error) {
      console.error(error);
      throw error;
    }
  }

  async getAncestorsFromIdentifiers(
    ancestors: number[],
    descendants: number[]
  ): Promise<IAncestorsLookup[]> {
    try {
      const { predicates: [ancestorList, descendantList], params } = this.conceptLists(ancestors, descendants);
      const sql = `
            select distinct ancestor_concept_id ancestor_id, descendant_concept_id descendant_id
            from ${this.vocabSchemaName}.concept_ancestor
            where ancestor_concept_id ${ancestorList} and descendant_concept_id ${descendantList};
            `;
      const result = await this.queryLowercase<IAncestorsLookup>(sql, params);
      return result;
    } catch (error) {
      console.error(error);
      throw error;
    }
  }

  async getExactConceptRecommended(
    searchConceptIds: number[]
  ): Promise<IConceptRecommended[]> {
    try {
      const { predicates: [list], params } = this.conceptLists(searchConceptIds);
      const sql = `
          select concept_id_1, concept_id_2, relationship_id from ${
            this.vocabSchemaName
          }.concept_recommended WHERE concept_id_1 ${list};
              `;
      const result = await this.queryLowercase<IConceptRecommended>(sql, params);
      return result;
    } catch (error) {
      console.error(error);
      throw error;
    }
  }

  async getMultipleExactConcepts(
    conceptIds: number[],
    includeInvalid = true
  ): Promise<IConcept[]> {
    try {
      const invalidReasonWhereClause = includeInvalid
        ? ""
        : `AND invalid_reason = '' `;
      const { predicates: [list], params } = this.conceptLists(conceptIds);
      const sql = `
          select *
          from ${this.vocabSchemaName}.concept
          WHERE
          concept_id ${list}
          ${invalidReasonWhereClause}
          `;

      return await this.queryLowercase<IConcept>(sql, params);
    } catch (error) {
      console.error(error);
      throw error;
    }
  }

  async getMappedConceptsLookup(conceptIds: number[]): Promise<IConcept[]> {
    try {
      // Sql referenced from OHDSI WebAPI getMappedSourcecodes.sql
      const { predicates: [list], params } = this.conceptLists(conceptIds);
      const sql = `
        -- get all of the concepts that were part of the list of concepts provided
        Select concept_id, concept_name, COALESCE(standard_concept, 'N') standard_concept, COALESCE(invalid_reason, 'V') invalid_reason,
        CONCEPT_CODE, CONCEPT_CLASS_ID, DOMAIN_ID, VOCABULARY_ID, VALID_START_DATE, VALID_END_DATE
        from ${this.vocabSchemaName}.concept
        where concept_id ${list}

        UNION

        --get all source codes that map to the list of concepts provided
        select CONCEPT_ID, CONCEPT_NAME, COALESCE(STANDARD_CONCEPT,'N') STANDARD_CONCEPT, COALESCE(c.INVALID_REASON,'V') invalid_reason, CONCEPT_CODE, CONCEPT_CLASS_ID, DOMAIN_ID, VOCABULARY_ID, c.VALID_START_DATE, c.VALID_END_DATE
        from ${this.vocabSchemaName}.concept_relationship cr
        join ${this.vocabSchemaName}.concept c on c.concept_id = cr.concept_id_1
        where cr.concept_id_2 ${list}
        and cr.INVALID_REASON is null
        and relationship_id in ('Maps to')

        UNION

        --get anything that may be stashed in the source-to-concept-map table
        select 0 as CONCEPT_ID, SOURCE_CODE_DESCRIPTION as CONCEPT_NAME, 'N' as STANDARD_CONCEPT, COALESCE(INVALID_REASON,'V') invalid_reason,
        SOURCE_CODE as CONCEPT_CODE, NULL as CONCEPT_CLASS_ID, NULL as DOMAIN_ID, SOURCE_VOCABULARY_ID as VOCABULARY_ID, VALID_START_DATE, VALID_END_DATE
        from ${this.vocabSchemaName}.SOURCE_TO_CONCEPT_MAP
        where TARGET_CONCEPT_ID ${list}
        and INVALID_REASON is null
        order by domain_id, vocabulary_id;
      `;

      return await this.queryLowercase<IConcept>(sql, params);
    } catch (error) {
      console.error(error);
      throw error;
    }
  }

  async getDomains(): Promise<IDomain[]> {
    try {
      // Sql referenced from OHDSI WebAPI getDomains.sql
      const sql = `
        select domain_id as domain_id, domain_name as domain_name, domain_concept_id as domain_concept_id
        from ${this.vocabSchemaName}.domain
        order by DOMAIN_NAME asc
      `;

      return await this.queryLowercase<IDomain>(sql);
    } catch (error) {
      console.error(error);
      throw error;
    }
  }

  async getVocabularies(): Promise<IVocabulary[]> {
    try {
      // Sql referenced from OHDSI WebAPI getVocabularies.sql
      const sql = `
        select vocabulary_id as vocabulary_id, vocabulary_name as vocabulary_name, vocabulary_reference as vocabulary_reference,
          vocabulary_version as vocabulary_version, vocabulary_concept_id as vocabulary_concept_id
        from ${this.vocabSchemaName}.vocabulary
        order by VOCABULARY_NAME asc
      `;

      return await this.queryLowercase<IVocabulary>(sql);
    } catch (error) {
      console.error(error);
      throw error;
    }
  }

  async getRelatedConceptsFromIdentifier(
    conceptId: number
  ): Promise<IRelatedConceptsFromIdentifier[]> {
    try {
      const { ref, params } = this.conceptParam(conceptId);
      // Sql referenced from OHDSI WebAPI getRelatedConcepts.sql
      const sql = `
        select distinct * from (
            select c.CONCEPT_ID as concept_id, CONCEPT_NAME as concept_name, COALESCE(STANDARD_CONCEPT,'N') as standard_concept, COALESCE(c.INVALID_REASON,'V') as invalid_reason, CONCEPT_CODE as concept_code, CONCEPT_CLASS_ID as concept_class_id, DOMAIN_ID as domain_id, c.VOCABULARY_ID as vocabulary_id, c.VALID_START_DATE as valid_start_date, c.VALID_END_DATE as valid_end_date, RELATIONSHIP_NAME as relationship_name, 1 as relationship_distance
            from ${this.vocabSchemaName}.concept_relationship cr
            join ${this.vocabSchemaName}.concept c on cr.CONCEPT_ID_2 = c.CONCEPT_ID
            join ${this.vocabSchemaName}.relationship r on cr.RELATIONSHIP_ID = r.RELATIONSHIP_ID
            where cr.CONCEPT_ID_1 = ${ref} and cr.INVALID_REASON IS NULL
            union
            select ANCESTOR_CONCEPT_ID, CONCEPT_NAME, COALESCE(STANDARD_CONCEPT,'N') standard_concept, COALESCE(c.INVALID_REASON,'V') invalid_reason, CONCEPT_CODE, CONCEPT_CLASS_ID, DOMAIN_ID, c.VOCABULARY_ID, c.VALID_START_DATE, c.VALID_END_DATE, 'Has ancestor of' , MIN_LEVELS_OF_SEPARATION relationship_distance
            from ${this.vocabSchemaName}.concept_ancestor ca
            join ${this.vocabSchemaName}.concept c on c.CONCEPT_ID = ca.ANCESTOR_CONCEPT_ID
            where DESCENDANT_CONCEPT_ID = ${ref}
            and ANCESTOR_CONCEPT_ID <> ${ref}
            union 
            select DESCENDANT_CONCEPT_ID, CONCEPT_NAME, COALESCE(STANDARD_CONCEPT,'N') standard_concept, COALESCE(c.INVALID_REASON,'V') invalid_reason, CONCEPT_CODE, CONCEPT_CLASS_ID, DOMAIN_ID, c.VOCABULARY_ID, c.VALID_START_DATE, c.VALID_END_DATE, 'Has descendant of' , MIN_LEVELS_OF_SEPARATION relationship_distance
            from ${this.vocabSchemaName}.concept_ancestor ca
            join ${this.vocabSchemaName}.concept c on c.CONCEPT_ID = ca.DESCENDANT_CONCEPT_ID
            where ANCESTOR_CONCEPT_ID = ${ref}
            and DESCENDANT_CONCEPT_ID <> ${ref}
            union
            select distinct c3.CONCEPT_ID, c3.CONCEPT_NAME,COALESCE(c3.standard_concept,'N') standard_concept, COALESCE(c3.INVALID_REASON,'V') invalid_reason, c3.CONCEPT_CODE, c3.CONCEPT_CLASS_ID, c3.DOMAIN_ID, c3.VOCABULARY_ID, c3.VALID_START_DATE, c3.VALID_END_DATE, CONCAT('Has relation to descendant of : ', RELATIONSHIP_NAME) RELATIONSHIP_NAME, min_levels_of_separation relationship_distance
            from (
                    select * from ${this.vocabSchemaName}.concept where concept_id = ${ref}
            ) c1
            join ${this.vocabSchemaName}.concept_ancestor ca1 on c1.concept_id = ca1.ancestor_concept_id
            join ${this.vocabSchemaName}.concept_relationship cr1 on ca1.descendant_concept_id = cr1.concept_id_2 and cr1.relationship_id = 'Maps to' and cr1.invalid_reason IS NULL
            join ${this.vocabSchemaName}.relationship r on r.relationship_id = cr1.relationship_id
            join ${this.vocabSchemaName}.concept c3 on cr1.concept_id_1 = c3.concept_id
        ) ALL_RELATED 
        order by relationship_distance ASC;
      `;

      return await this.queryLowercase<IRelatedConceptsFromIdentifier>(sql, params);
    } catch (error) {
      console.error(error);
      throw error;
    }
  }

  async getConceptRecordCount(
    conceptIds: number[],
    dcResultsSchemaName: string
  ): Promise<IConceptRecordCount[]> {
    if (conceptIds.length === 0) {
      return [];
    }
    if (dcResultsSchemaName === "") {
      return [];
    }

    // Validate all IDs are finite integers
    for (const id of conceptIds) {
      if (!Number.isFinite(id) || !Number.isInteger(id)) {
        throw new Error(
          `getConceptRecordCount: invalid concept ID "${id}" — must be a finite integer`
        );
      }
    }

    try {
      // Sql referenced from OHDSI WebAPI CDMCacheRepository.java
      const { predicates: [list], params } = this.conceptLists(conceptIds);
      const sql = `
        select concept_id AS CONCEPT_ID, record_count AS RECORD_COUNT, descendant_record_count AS DESCENDANT_RECORD_COUNT, person_count AS PERSON_COUNT, descendant_person_count AS DESCENDANT_PERSON_COUNT
        from ${dcResultsSchemaName}.achilles_result_concept_count
        where concept_id ${list}
      `;

      const result = await this.conn.query(sql, params);
      return result as IConceptRecordCount[];
    } catch (error) {
      // Degrade gracefully when the Data Characterization concept-count table
      // hasn't been built (DC not run, or run without executeConceptRecordCount):
      // return empty so the caller fills zero counts instead of 500-ing concept
      // browsing. Only swallow the specific "table absent" error.
      const msg = String((error as { message?: string })?.message ?? error);
      if (
        /achilles_result_concept_count/i.test(msg) &&
        /(could not find table|does not exist|invalid table name|not found)/i.test(
          msg,
        )
      ) {
        console.warn(
          `getConceptRecordCount: ${dcResultsSchemaName}.achilles_result_concept_count not found; returning empty (DC record counts not generated)`,
        );
        return [];
      }
      console.error(error);
      throw error;
    }
  }

  async validateCohortJsonExpression(
    cohortJsonExpression: ICohortExpression | string
  ): Promise<ICohortDefinitionCheckV2ResponseDto> {
    try {
      const result = await this.conn.validateCohortJsonExpression(
        cohortJsonExpression
      );
      return result;
    } catch (error) {
      console.error(error);
      throw error;
    }
  }
}
