// Provision the login the devx tooling uses for signed-in UI tests.
//
// Runs as the devx-ui-test-account one-shot job in docker-compose-devx.yml,
// after trex is healthy, on every start. It creates (or re-passwords) one
// account, gives it researcher-level D2E access copied from the installation's
// admin (or the admin's full access with D2E_UI_TEST_ACCESS=admin), and publishes
// the username and a freshly generated password as root-only files in the
// devx-ui-test volume, which trex mounts read-only at /run/secrets/d2e-ui-test.
// The tooling finds them through D2E_UI_TEST_USERNAME_FILE and
// D2E_UI_TEST_PASSWORD_FILE.
//
// Nothing has to be typed into or pasted through a chat to run a signed-in
// test, the password exists only in that volume (never in a log or in git), and
// it rotates on every start.
// Pinned: this job holds the database superuser password, so it does not
// resolve whatever 8.x is newest at run time.
import pg from "npm:pg@8.16.3";

const env = (k: string, d?: string) => Deno.env.get(k) ?? d;
const TREX = env("TREX_URL")!;
const KEY = env("TREX__SERVICE_ROLE_KEY");
const EMAIL = env("D2E_UI_TEST_EMAIL", "ui-test@d2e.local")!;
const ROLES_FROM = env("D2E_UI_TEST_ROLES_FROM", "admin@d2e.local")!;
const OUT = env("D2E_UI_TEST_OUT", "/out")!;
const ACCESS = env("D2E_UI_TEST_ACCESS", "researcher")!;
if (ACCESS !== "researcher" && ACCESS !== "admin") {
  console.error(`devx-ui-test-account: D2E_UI_TEST_ACCESS must be "researcher" or "admin", not "${ACCESS}"`);
  Deno.exit(1);
}

// What "researcher" access copies from the admin. Everything else the admin
// holds (system and user administration, ETL mapping, job running, trex's own
// platform admin) is left out, and removed if an earlier run granted it.
const RESEARCHER_GROUPS = ["TENANT_VIEWER", "RESEARCHER", "ALP_DASHBOARD_VIEWER", "STUDY_RESULTS_READ_RESEARCHER"];
const RESEARCHER_ROLE_SQL =
  `(r.name IN ('anonymous', 'cohort creator', 'cohort reader', 'concept set creator', 'role.viewer', ` +
  `'role.dashboardviewer', 'role.studyresultsreader') OR r.name LIKE 'role.researcher.%')`;
const roleFilter = ACCESS === "admin" ? "true" : RESEARCHER_ROLE_SQL;
const AUTH = `${TREX}/trex/auth/v1`;

if (!KEY) {
  console.error("devx-ui-test-account: TREX__SERVICE_ROLE_KEY is not set; no UI test login published");
  Deno.exit(1);
}
const H = { "content-type": "application/json", authorization: `Bearer ${KEY}` };

// 28+ chars of letters and digits with each class present: passes any length
// or composition policy the provider applies.
function newPassword(): string {
  const raw = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  return "T" + raw.replace(/[^A-Za-z0-9]/g, "").slice(0, 28) + "9a";
}

const db = new pg.Client({ connectionString: env("DATABASE_URL") });
await db.connect();
try {
  const password = newPassword();
  const found = await db.query(`SELECT id FROM trexdb."user" WHERE email = $1`, [EMAIL]);
  const username = EMAIL.split("@")[0];
  // The user-management record is matched by username when it isn't linked yet.
  // Adopt one only if it belongs to nobody: a record that points at another live
  // account (a clash, e.g. D2E_UI_TEST_EMAIL=admin@…) would hand that person's
  // access to the test login. Checked before anything is created or changed.
  const byName = await db.query(
    `SELECT u.id, t.id AS live FROM usermgmt."user" u
       LEFT JOIN trexdb."user" t ON t.id = u.idp_user_id
      WHERE u.username = $1`,
    [username],
  );
  const ownId = found.rows[0]?.id;
  const clash = byName.rows.find((row: { live: string | null }) => row.live && row.live !== ownId);
  if (clash) {
    throw new Error(`the user-management username "${username}" belongs to another account; choose another D2E_UI_TEST_EMAIL`);
  }
  let userId: string;
  // A new account is created with the new password; an existing one keeps its
  // current password until every step below has succeeded, so a failed run
  // never leaves it with a password nobody has.
  const created = found.rows.length === 0;
  if (created) {
    const r = await fetch(`${AUTH}/admin/users`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ email: EMAIL, password, email_confirm: true }),
    });
    // Status only: the response body can echo the request.
    if (!r.ok) throw new Error(`creating ${EMAIL} failed: ${r.status}`);
    userId = (await r.json()).id;
    console.log(`devx-ui-test-account: created ${EMAIL}`);
  } else {
    userId = found.rows[0].id;
  }

  // The D2E user-management record, as UserService.createUser makes it: an
  // account trex knows but usermgmt does not is treated as a stray on its
  // first sign-in — role sync fails for it and the identity-provider account
  // is deleted (grant-roles-by-scopes.ts). Created BEFORE the sign-in check
  // below, which is itself a sign-in.
  const byIdp = await db.query(`SELECT id FROM usermgmt."user" WHERE idp_user_id = $1`, [userId]);
  if (byIdp.rows.length > 0) {
    await db.query(`UPDATE usermgmt."user" SET username = $1, active = true WHERE id = $2`, [username, byIdp.rows[0].id]);
  } else {
    // Unlinked (checked above): adopt it.
    if (byName.rows.length > 0) {
      await db.query(`UPDATE usermgmt."user" SET idp_user_id = $1, active = true WHERE id = $2`, [userId, byName.rows[0].id]);
    } else {
      await db.query(
        `INSERT INTO usermgmt."user" (id, username, idp_user_id, active) VALUES (gen_random_uuid(), $1, $2, true)`,
        [username, userId],
      );
    }
  }
  console.log(`devx-ui-test-account: user-management record for "${username}" in place`);

  // Same rows trex's POST /trex/admin/roles/assign writes, copied from the
  // admin and filtered by ACCESS. The per-identity "Source user (...)" role
  // belongs to that one account and is never copied. Grants outside the
  // chosen access are removed, so switching back to researcher revokes them.
  const roles = await db.query(
    `INSERT INTO trexdb.user_role ("userId", "roleId")
       SELECT $1, ur."roleId"
         FROM trexdb.user_role ur
         JOIN trexdb."user" u ON u.id = ur."userId"
         JOIN trexdb.role r ON r.id = ur."roleId"
        WHERE u.email = $2 AND r.name NOT LIKE 'Source user%' AND ${roleFilter}
     ON CONFLICT ("userId", "roleId") DO NOTHING`,
    [userId, ROLES_FROM],
  );
  const revokedRoles = await db.query(
    `DELETE FROM trexdb.user_role ur USING trexdb.role r
      WHERE ur."roleId" = r.id AND ur."userId" = $1 AND NOT (${roleFilter})`,
    [userId],
  );
  const total = await db.query(`SELECT count(*)::int AS n FROM trexdb.user_role WHERE "userId" = $1`, [userId]);
  console.log(
    `devx-ui-test-account: ${ACCESS} access: ${roles.rowCount} role(s) added, ${revokedRoles.rowCount} removed, ` +
      `${total.rows[0].n} held (from ${ROLES_FROM})`,
  );
  if (total.rows[0].n === 0) throw new Error(`${ROLES_FROM} has no roles to copy; the login would have no access`);

  // D2E's own access grants live in user-management groups (system/user admin,
  // tenant viewer, researcher per dataset), not in trex roles: without them the
  // portal signs the account in and then shows /no-access. Copied from the
  // same admin as the roles above, filtered the same way.
  const groupFilter = ACCESS === "admin" ? "true" : "g.role = ANY($3)";
  const groupArgs = ACCESS === "admin" ? [userId, ROLES_FROM] : [userId, ROLES_FROM, RESEARCHER_GROUPS];
  const groups = await db.query(
    `INSERT INTO usermgmt.user_group (id, user_id, b2c_group_id)
       SELECT gen_random_uuid(), me.id, ug.b2c_group_id
         FROM usermgmt.user_group ug
         JOIN usermgmt.b2c_group g ON g.id = ug.b2c_group_id
         JOIN usermgmt."user" src ON src.id = ug.user_id
         JOIN usermgmt."user" me ON me.idp_user_id = $1
        WHERE src.idp_user_id = (SELECT id FROM trexdb."user" WHERE email = $2) AND ${groupFilter}
     ON CONFLICT (user_id, b2c_group_id) DO NOTHING`,
    groupArgs,
  );
  const revokedGroups = ACCESS === "admin" ? { rowCount: 0 } : await db.query(
    `DELETE FROM usermgmt.user_group ug USING usermgmt.b2c_group g, usermgmt."user" me
      WHERE g.id = ug.b2c_group_id AND me.id = ug.user_id AND me.idp_user_id = $1 AND NOT (g.role = ANY($2))`,
    [userId, RESEARCHER_GROUPS],
  );
  const held = await db.query(
    `SELECT count(*)::int AS n FROM usermgmt.user_group ug JOIN usermgmt."user" me ON me.id = ug.user_id WHERE me.idp_user_id = $1`,
    [userId],
  );
  console.log(
    `devx-ui-test-account: ${groups.rowCount} user-management group membership(s) added, ` +
      `${revokedGroups.rowCount} removed, ${held.rows[0].n} held`,
  );
  if (held.rows[0].n === 0) throw new Error(`no user-management groups to copy from ${ROLES_FROM}; the login would land on /no-access`);

  // Only now, with every grant in place, give an existing account its new password.
  if (!created) {
    const r = await fetch(`${AUTH}/admin/users/${userId}`, {
      method: "PUT",
      headers: H,
      body: JSON.stringify({ password }),
    });
    if (!r.ok) throw new Error(`rotating the password of ${EMAIL} failed: ${r.status}`);
    console.log(`devx-ui-test-account: rotated the password of ${EMAIL}`);
  }

  // Prove the credential works before publishing it.
  const s = await fetch(`${AUTH}/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password }),
  });
  if (!s.ok) throw new Error(`sign-in with the new password failed: ${s.status}`);

  // Publish atomically, root-only, so a reader never sees a half-written file.
  for (const [name, value] of [["username", EMAIL], ["password", password]] as const) {
    const tmp = `${OUT}/.${name}.tmp`;
    await Deno.writeTextFile(tmp, value + "\n", { mode: 0o400 });
    await Deno.chmod(tmp, 0o400);
    await Deno.rename(tmp, `${OUT}/${name}`);
  }
  console.log(`devx-ui-test-account: published the login for ${EMAIL}`);
} finally {
  await db.end();
}
