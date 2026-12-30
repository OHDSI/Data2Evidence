import { Logger } from "@alp/alp-base-utils";
import { translateHanaToDuckdb } from "../../../_shared/alp-base-utils/src/helpers/hanaTranslation";
const logger = Logger.CreateLogger("cdw-svc: trexConnection");
const readyDestinations = new Set<string>();
const destinationLocks = new Map<string, Promise<void>>();

const parseSql = (
  temp: string,
  schemaName: string,
  vocabSchemaName: string,
  resultsSchemaName: string,
  parameters: any
): string => {
  // Specifically for cdw-config-svc, duckdb does not require direct connection to database.
  // $$$$SCHEMA$$$$ is the replacement, but will appear in the string as $$SCHEMA$$
  temp = temp.replace(/\$\$SCHEMA_DIRECT_CONN\$\$./g, "$$$$SCHEMA$$$$.");

  return translateHanaToDuckdb(
    temp,
    schemaName,
    vocabSchemaName,
    resultsSchemaName,
    parameters
  );
};

const getDestinationKey = (
  trexAlias: string,
  schemaName: string,
  vocabSchemaName: string,
  resultsSchemaName: string
) => [trexAlias, schemaName, vocabSchemaName, resultsSchemaName].join("|");

const acquireDestinationLock = async (key: string) => {
  const previous = destinationLocks.get(key) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  const next = previous.catch(() => undefined).then(() => current);
  destinationLocks.set(key, next);

  await previous.catch(() => undefined);

  return () => {
    releaseCurrent();
    if (destinationLocks.get(key) === next) {
      destinationLocks.delete(key);
    }
  };
};

const openTrexConnection = (
  dbm: any,
  trexAlias: string,
  schemaName: string,
  vocabSchemaName: string,
  resultsSchemaName: string
) =>
  dbm.getConnection(
    trexAlias,
    schemaName,
    vocabSchemaName,
    resultsSchemaName,
    {
      duckdb: parseSql,
    }
  );

const getConnectionWithAttachGuard = async (
  dbm: any,
  trexAlias: string,
  schemaName: string,
  vocabSchemaName: string,
  resultsSchemaName: string
) => {
  const key = getDestinationKey(
    trexAlias,
    schemaName,
    vocabSchemaName,
    resultsSchemaName
  );

  // Trex lazily attaches DuckDB aliases during the first connection for a
  // destination. Cold parallel requests can race that attach and fail with
  // "validation_schema already exists", so serialize the first successful open
  // per destination in this worker. Once ready, skip the lock so later opens
  // for the same destination can run in parallel on the normal fast path.
  if (readyDestinations.has(key)) {
    try {
      return await openTrexConnection(
        dbm,
        trexAlias,
        schemaName,
        vocabSchemaName,
        resultsSchemaName
      );
    } catch (err) {
      readyDestinations.delete(key);
      throw err;
    }
  }

  const releaseLock = await acquireDestinationLock(key);
  if (readyDestinations.has(key)) {
    releaseLock();
    try {
      return await openTrexConnection(
        dbm,
        trexAlias,
        schemaName,
        vocabSchemaName,
        resultsSchemaName
      );
    } catch (err) {
      readyDestinations.delete(key);
      throw err;
    }
  }

  try {
    const conn = await openTrexConnection(
      dbm,
      trexAlias,
      schemaName,
      vocabSchemaName,
      resultsSchemaName
    );
    readyDestinations.add(key);
    return conn;
  } catch (err) {
    readyDestinations.delete(key);
    throw err;
  } finally {
    releaseLock();
  }
};

export const getTrexConnection = async (
  trexAlias: string,
  schemaName: string,
  vocabSchemaName: string,
  resultsSchemaName: string = schemaName
) => {
  const dbm = Trex.databaseManager();
  logger.info(
    `Connecting to: trexAlias:${trexAlias}, schemaName:${schemaName}, vocabSchemaName:${vocabSchemaName}, resultsSchemaName:${resultsSchemaName}`
  );
  const conn = await getConnectionWithAttachGuard(
    dbm,
    trexAlias,
    schemaName,
    vocabSchemaName,
    resultsSchemaName
  );
  return conn;
};
