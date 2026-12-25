// Opt-in: set TEST_PG_URL to run. CI supplies one (see trex-provision-tests.yml).
import { assertEquals } from "jsr:@std/assert";
import pg from "npm:pg@8.11.3";
const { Pool } = pg;
import { buildBootstrapStatements, type BootstrapConfig, runBootstrapStatements } from "./bootstrap.ts";

const url = Deno.env.get("TEST_PG_URL");

Deno.test({
  name: "bootstrap SQL is idempotent against a live Postgres",
  ignore: !url,
  fn: async () => {
    const pool = new Pool({ connectionString: url });
    try {
      const cfg: BootstrapConfig = {
        manageConfig: {
          databases: {
            "+postgres": { schemas: { "+portal": {}, "+usermgmt": {}, "+logto": {} } },
          },
        },
        manageUsers: {
          postgres: {
            manager: "it_admin_user",
            managerPassword: "m-pa$$w'ord",
            reader: "it_read_user",
            readerPassword: "r-pass",
            writer: "it_write_user",
            writerPassword: "w-pass",
            logtoManager: "it_logto_user",
            logtoManagerPassword: "l-pass",
          },
        },
        grantRolesUsers: {},
      };
      const statements = buildBootstrapStatements(cfg);

      // Two consecutive passes must both succeed — the second proves idempotency.
      for (let pass = 1; pass <= 2; pass++) {
        for (const sql of statements) {
          await pool.query(sql);
        }
      }

      const roles = await pool.query(
        `SELECT rolname FROM pg_roles WHERE rolname IN
           ('anon','authenticated','service_role','it_admin_user','it_read_user','it_write_user','it_logto_user')`,
      );
      assertEquals(roles.rowCount, 7);

      const schemas = await pool.query(
        "SELECT nspname FROM pg_namespace WHERE nspname IN ('portal','usermgmt','logto')",
      );
      assertEquals(schemas.rowCount, 3);

      // Schema-level grants actually landed. The logto manage role needs CREATE
      // on its own schema or alp-logto cannot migrate a fresh database.
      const schemaPrivs = await pool.query(
        `SELECT has_schema_privilege('it_admin_user','portal','CREATE') AS admin_create,
                has_schema_privilege('it_logto_user','logto','CREATE')  AS logto_create,
                has_schema_privilege('it_logto_user','logto','USAGE')   AS logto_usage,
                has_schema_privilege('it_write_user','portal','USAGE')  AS write_usage,
                has_schema_privilege('it_read_user','portal','USAGE')   AS read_usage`,
      );
      assertEquals(schemaPrivs.rows[0], {
        admin_create: true,
        logto_create: true,
        logto_usage: true,
        write_usage: true,
        read_usage: true,
      });

      // Table-level grants: create a probe table, re-apply (the ON ALL TABLES
      // grants only cover objects that already exist), then read the ACL back.
      await pool.query("CREATE TABLE IF NOT EXISTS portal.grant_probe (id int)");
      for (const sql of statements) await pool.query(sql);

      const tableGrants = await pool.query(
        `SELECT grantee, privilege_type FROM information_schema.role_table_grants
          WHERE table_schema = 'portal' AND table_name = 'grant_probe'
            AND grantee IN ('it_admin_user','it_logto_user','it_write_user','it_read_user')`,
      );
      const held = (grantee: string) =>
        tableGrants.rows.filter((r: { grantee: string }) => r.grantee === grantee)
          .map((r: { privilege_type: string }) => r.privilege_type).sort();

      assertEquals(held("it_write_user").includes("INSERT"), true);
      assertEquals(held("it_write_user").includes("SELECT"), true);
      assertEquals(held("it_admin_user").includes("INSERT"), true);
      assertEquals(held("it_logto_user").includes("INSERT"), true);
      // The reader gets SELECT only.
      assertEquals(held("it_read_user"), ["SELECT"]);
    } finally {
      await pool.end();
    }
  },
});

// analytics-svc takes cohort IDs from WebAPI's sequence as the write user.
// WebAPI creates the sequence after the bootstrap on a new database, and before
// it on a database that is older than this grant.
for (const [name, sequenceFirst] of [["new", false], ["existing", true]] as const) {
  Deno.test({
    name: `the writer can take cohort IDs from WebAPI's sequence on ${name} databases`,
    ignore: !url,
    fn: async () => {
      const su = new Pool({ connectionString: url });
      const writerUrl = new URL(url!);
      writerUrl.username = "it_seq_writer";
      writerUrl.password = "w-pass";
      const writer = new Pool({ connectionString: writerUrl.toString() });
      const cfg: BootstrapConfig = {
        manageConfig: { databases: { "+postgres": {} } },
        manageUsers: { postgres: { writer: "it_seq_writer", writerPassword: "w-pass" } },
        grantRolesUsers: {},
      };
      const createWebApi = async () => {
        await su.query("CREATE SCHEMA IF NOT EXISTS webapi");
        await su.query("CREATE SEQUENCE webapi.cohort_definition_sequence");
        await su.query("CREATE TABLE webapi.cohort_definition (id int)");
      };
      const fails = async (sql: string) =>
        await writer.query(sql).then(() => undefined, (e: { code?: string }) => e.code);
      try {
        await su.query("DROP SCHEMA IF EXISTS webapi CASCADE");
        if (sequenceFirst) await createWebApi();
        await runBootstrapStatements((sql) => su.query(sql), cfg);
        if (!sequenceFirst) await createWebApi();

        const ids = await writer.query("SELECT nextval('webapi.cohort_definition_sequence') AS id");
        assertEquals(ids.rows, [{ id: "1" }]);
        const denied = "42501";
        assertEquals(await fails("SELECT setval('webapi.cohort_definition_sequence', 1)"), denied);
        assertEquals(await fails("SELECT * FROM webapi.cohort_definition"), denied);
      } finally {
        await writer.end();
        await su.query("DROP SCHEMA IF EXISTS webapi CASCADE");
        await su.end();
      }
    },
  });
}

// Managed Postgres (Azure Flexible Server): the bootstrap role is a
// non-superuser CREATEROLE admin that inherits the manage roles. Once the
// migrations have created tables owned by both manage roles, the bulk
// `GRANT ... WITH GRANT OPTION` used to fail every later boot with 0LP01.
Deno.test({
  name: "bootstrap re-runs as a non-superuser admin that inherits the manage roles",
  ignore: !url,
  fn: async () => {
    const su = new Pool({ connectionString: url });
    const as = (user: string, password: string) => {
      const u = new URL(url!);
      u.username = user;
      u.password = password;
      return new Pool({ connectionString: u.toString() });
    };
    const manage = { it_az_manager: "m-pass", it_az_logto: "l-pass" };
    const pools: InstanceType<typeof Pool>[] = [su];
    try {
      const db = (await su.query("SELECT current_database() AS db")).rows[0].db as string;
      await su.query(`DROP SCHEMA IF EXISTS it_az_portal, it_az_logto CASCADE`);
      // Default ACLs and grants cross-reference these roles, so their owned
      // objects go in one statement before any role is dropped.
      await su.query(
        `DO $$ DECLARE roles text; BEGIN
           SELECT string_agg(quote_ident(rolname), ', ') INTO roles FROM pg_roles
            WHERE rolname IN ('it_az_manager', 'it_az_logto', 'it_az_read', 'it_az_write', 'it_az_admin');
           IF roles IS NOT NULL THEN
             EXECUTE 'DROP OWNED BY ' || roles || ' CASCADE';
             EXECUTE 'DROP ROLE ' || roles;
           END IF;
         END $$`,
      );
      await su.query(`CREATE ROLE it_az_admin LOGIN CREATEROLE NOSUPERUSER PASSWORD 'a-pass'`);
      await su.query(`GRANT CREATE ON DATABASE "${db}" TO it_az_admin WITH GRANT OPTION`);
      for (const role of ["anon", "authenticated", "service_role", "supabase_admin"]) {
        await su.query(
          `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN ` +
            `CREATE ROLE ${role} NOLOGIN; END IF; END $$`,
        );
        await su.query(`GRANT ${role} TO it_az_admin WITH ADMIN OPTION`);
      }
      for (const [role, password] of Object.entries(manage)) {
        await su.query(`CREATE ROLE ${role} LOGIN PASSWORD '${password}'`);
        await su.query(`GRANT ${role} TO it_az_admin WITH ADMIN OPTION`);
      }

      const cfg: BootstrapConfig = {
        manageConfig: {
          databases: { [`+${db}`]: { schemas: { "+it_az_portal": {}, "+it_az_logto": {} } } },
        },
        manageUsers: {
          [db]: {
            manager: "it_az_manager",
            managerPassword: manage.it_az_manager,
            reader: "it_az_read",
            readerPassword: "r-pass",
            writer: "it_az_write",
            writerPassword: "w-pass",
            logtoManager: "it_az_logto",
            logtoManagerPassword: manage.it_az_logto,
          },
        },
        grantRolesUsers: {},
      };
      const admin = as("it_az_admin", "a-pass");
      pools.push(admin);
      const boot = () => runBootstrapStatements((sql) => admin.query(sql), cfg);

      await boot();
      const manager = as("it_az_manager", manage.it_az_manager);
      const logto = as("it_az_logto", manage.it_az_logto);
      pools.push(manager, logto);
      for (const schema of ["it_az_portal", "it_az_logto"]) {
        await manager.query(`CREATE TABLE ${schema}.by_manager (id serial)`);
        await logto.query(`CREATE TABLE ${schema}.by_logto (id serial)`);
        await logto.query(`CREATE FUNCTION ${schema}.by_logto_fn() RETURNS int LANGUAGE sql AS 'SELECT 1'`);
      }
      await boot();
      await boot();

      const privs = await su.query(
        `SELECT n.nspname || '.' || c.relname AS obj,
                has_table_privilege('it_az_manager', c.oid, 'INSERT WITH GRANT OPTION') AS manager,
                has_table_privilege('it_az_logto', c.oid, 'INSERT WITH GRANT OPTION') AS logto
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname IN ('it_az_portal', 'it_az_logto') AND c.relkind = 'r'`,
      );
      assertEquals(privs.rowCount, 4);
      for (const row of privs.rows) {
        assertEquals({ ...row, manager: true, logto: true }, row, `missing grant option on ${row.obj}`);
      }
    } finally {
      for (const p of pools.reverse()) await p.end();
    }
  },
});
