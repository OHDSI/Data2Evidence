import { withConfigDbClient } from "./configDbClient.ts";

type QueryClient = {
    query(sql: string): Promise<{ rows: Record<string, unknown>[] }>;
};

type WithClient = <T>(run: (client: QueryClient) => Promise<T>) => Promise<T>;

/** The sequence that WebAPI takes the ID of each Atlas cohort from. */
export class CohortIdSequenceDAO {
    constructor(
        private withClient: WithClient = withConfigDbClient as WithClient
    ) {}

    public next = async (): Promise<number> => {
        const result = await this.withClient((client) =>
            client.query(
                "SELECT nextval('webapi.cohort_definition_sequence') AS id"
            )
        );
        return Number(result.rows[0].id);
    };
}
