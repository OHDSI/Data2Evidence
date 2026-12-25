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
