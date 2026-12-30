import pg from "pg";
import { Logger } from "@alp/alp-base-utils";
import { env } from "../env.ts";

const { Client } = pg;
const logger = Logger.CreateLogger("analytics-log");

const toNumber = (value: unknown, fallback: number): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const getSslConfig = ():
    | boolean
    | { rejectUnauthorized: boolean; ca: string } => {
    const sslEnabled = String(env.PG__SSL ?? "false").toLowerCase() === "true";
    if (!sslEnabled) {
        return false;
    }
    if (env.PG_CA_ROOT_CERT) {
        return { rejectUnauthorized: true, ca: env.PG_CA_ROOT_CERT };
    }
    return true;
};

/**
 * Opens a client on the D2E config database, runs `run` against it, and
 * always closes the client.
 */
export const withConfigDbClient = async <T>(
    run: (client: pg.Client) => Promise<T>
): Promise<T> => {
    const client = new Client({
        host: env.PG__HOST,
        port: toNumber(env.PG__PORT, 5432),
        database: env.PG__DB_NAME,
        user: env.PG_USER,
        password: env.PG_PASSWORD,
        ssl: getSslConfig(),
    });
    await client.connect();
    try {
        return await run(client);
    } finally {
        try {
            await client.end();
        } catch (err) {
            logger.error(
                `Failed to close config database connection: ${
                    err instanceof Error ? err.message : String(err)
                }`
            );
        }
    }
};
