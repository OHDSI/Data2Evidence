import { assertEquals } from "@std/assert";
import { DBDAO } from "./DBDAO";

// DBDAO picks its SQL by `connection.constructor.name`, so the fake must be called TrexConnection.
class TrexConnection {
    calls: { sql: string; params: { value: string }[] }[] = [];
    executeQuery(
        sql: string,
        params: { value: string }[],
        cb: (err: unknown, rows: unknown[]) => void
    ) {
        this.calls.push({ sql, params });
        // The table listing is the first query; the column metadata query comes second.
        cb(null, this.calls.length === 1 ? [{ TABLE_NAME: "person" }] : []);
    }
}

Deno.test("the snapshot table listing reads the source catalog, like the column metadata does", async () => {
    const conn = new TrexConnection();
    // deno-lint-ignore no-explicit-any
    await new DBDAO(conn as any).getSnapshotSchemaMetadata("alpdev_pg", "cdmdefault");

    assertEquals(conn.calls.length, 2);
    assertEquals(conn.calls[0].params, [
        { value: "alpdev_pg__srcdb" },
        { value: "cdmdefault" },
    ]);
    assertEquals(conn.calls[1].params[0], { value: "alpdev_pg__srcdb" });
});

Deno.test("the prerequisite check keeps listing tables under the catalog it is given (the cache alias)", async () => {
    const conn = new TrexConnection();
    // deno-lint-ignore no-explicit-any
    const dao = new DBDAO(conn as any);
    // The cache-clearing call is not what is under test; short-circuit it.
    // deno-lint-ignore no-explicit-any
    (dao as any)._clearTrexSchemaCache = () => Promise.resolve();
    await dao.getSchemaTableNames("_98123555_9d11_4608_a78c_40ba3742cb67", "cdmdefault", "postgresql");

    assertEquals(conn.calls[0].params, [
        { value: "_98123555_9d11_4608_a78c_40ba3742cb67" },
        { value: "cdmdefault" },
    ]);
});
