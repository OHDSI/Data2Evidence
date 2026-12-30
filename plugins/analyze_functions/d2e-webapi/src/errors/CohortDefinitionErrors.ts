/**
 * Thrown when WebAPI answers HTTP 404 for a cohort definition id. Fastify's
 * error handler uses `statusCode` for the response, so a missing cohort
 * definition reaches the caller as 404 Not Found instead of a generic 500.
 */
export class CohortDefinitionNotFoundError extends Error {
  readonly statusCode = 404;

  constructor(public readonly cohortDefinitionId: number) {
    super(`Cohort definition ${cohortDefinitionId} was not found`);
    this.name = "CohortDefinitionNotFoundError";
  }
}

/**
 * Thrown when a cohort definition name is already taken. WebAPI enforces a
 * unique name and otherwise fails the insert with a 500.
 */
export class CohortDefinitionNameConflictError extends Error {
  readonly statusCode = 409;

  constructor(public readonly cohortDefinitionName: string) {
    super(`A cohort definition named "${cohortDefinitionName}" already exists`);
    this.name = "CohortDefinitionNameConflictError";
  }
}
