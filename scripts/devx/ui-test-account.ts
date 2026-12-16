// Provision the login the devx tooling uses for signed-in UI tests.
//
// Runs as the devx-ui-test-account one-shot job in docker-compose-devx.yml,
// after trex is healthy, on every start. It creates (or re-passwords) one
// account, gives it the D2E roles of the installation's admin, and publishes
// the username and a freshly generated password as root-only files in the
// devx-ui-test volume, which trex mounts read-only at /run/secrets/d2e-ui-test.
// The tooling finds them through D2E_UI_TEST_USERNAME_FILE and
// D2E_UI_TEST_PASSWORD_FILE.
//
// Nothing has to be typed into or pasted through a chat to run a signed-in
// test, the password exists only in that volume (never in a log or in git), and
// it rotates on every start.
import pg from "npm:pg@8";

const env = (k: string, d?: string) => Deno.env.get(k) ?? d;
const TREX = env("TREX_URL")!;
const KEY = env("TREX__SERVICE_ROLE_KEY");
const EMAIL = env("D2E_UI_TEST_EMAIL", "ui-test@d2e.local")!;
const ROLES_FROM = env("D2E_UI_TEST_ROLES_FROM", "admin@d2e.local")!;
const OUT = env("D2E_UI_TEST_OUT", "/out")!;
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
  let userId: string;
  if (found.rows.length === 0) {
    const r = await fetch(`${AUTH}/admin/users`, {
      method: "POST",
      headers: H,
      body: JSON.stringify({ email: EMAIL, password, email_confirm: true }),
    });
    if (!r.ok) throw new Error(`creating ${EMAIL} failed: ${r.status} ${(await r.text()).slice(0, 200)}`);
    userId = (await r.json()).id;
    console.log(`devx-ui-test-account: created ${EMAIL}`);
  } else {
    userId = found.rows[0].id;
    const r = await fetch(`${AUTH}/admin/users/${userId}`, {
      method: "PUT",
      headers: H,
      body: JSON.stringify({ password }),
    });
    if (!r.ok) throw new Error(`rotating the password of ${EMAIL} failed: ${r.status}`);
    console.log(`devx-ui-test-account: rotated the password of ${EMAIL}`);
  }

  // The D2E user-management record, as UserService.createUser makes it: an
  // account trex knows but usermgmt does not is treated as a stray on its
  // first sign-in — role sync fails for it and the identity-provider account
  // is deleted (grant-roles-by-scopes.ts). Created BEFORE the sign-in check
  // below, which is itself a sign-in.
  const username = EMAIL.split("@")[0];
  const byIdp = await db.query(`SELECT id FROM usermgmt."user" WHERE idp_user_id = $1`, [userId]);
  if (byIdp.rows.length > 0) {
    await db.query(`UPDATE usermgmt."user" SET username = $1, active = true WHERE id = $2`, [username, byIdp.rows[0].id]);
  } else {
    const byName = await db.query(`SELECT id FROM usermgmt."user" WHERE username = $1`, [username]);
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

  // Same rows trex's POST /trex/admin/roles/assign writes, mirrored from the
  // admin so the tooling can reach every page the admin can. The per-identity
  // "Source user (...)" role belongs to that one account and is not copied.
  const roles = await db.query(
    `INSERT INTO trexdb.user_role ("userId", "roleId")
       SELECT $1, ur."roleId"
         FROM trexdb.user_role ur
         JOIN trexdb."user" u ON u.id = ur."userId"
         JOIN trexdb.role r ON r.id = ur."roleId"
        WHERE u.email = $2 AND r.name NOT LIKE 'Source user%'
     ON CONFLICT ("userId", "roleId") DO NOTHING`,
    [userId, ROLES_FROM],
  );
  const total = await db.query(`SELECT count(*)::int AS n FROM trexdb.user_role WHERE "userId" = $1`, [userId]);
  console.log(`devx-ui-test-account: ${roles.rowCount} role(s) added, ${total.rows[0].n} held (mirrored from ${ROLES_FROM})`);
  if (total.rows[0].n === 0) console.error(`devx-ui-test-account: warning: ${ROLES_FROM} has no roles to mirror`);

  // D2E's own access grants live in user-management groups (system/user admin,
  // tenant viewer, researcher per dataset), not in trex roles: without them the
  // portal signs the account in and then shows /no-access. Mirrored from the
  // same admin as the roles above.
  const groups = await db.query(
    `INSERT INTO usermgmt.user_group (id, user_id, b2c_group_id)
       SELECT gen_random_uuid(), me.id, ug.b2c_group_id
         FROM usermgmt.user_group ug
         JOIN usermgmt."user" src ON src.id = ug.user_id
         JOIN usermgmt."user" me ON me.idp_user_id = $1
        WHERE src.idp_user_id = (SELECT id FROM trexdb."user" WHERE email = $2)
     ON CONFLICT (user_id, b2c_group_id) DO NOTHING`,
    [userId, ROLES_FROM],
  );
  console.log(`devx-ui-test-account: ${groups.rowCount} user-management group membership(s) added`);

  // Prove the credential works before publishing it.
  const s = await fetch(`${AUTH}/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password }),
  });
  if (!s.ok) throw new Error(`sign-in with the new password failed: ${s.status}`);

  // Publish atomically, root-only, so a reader never sees a half-written file.
  // (The account already carries the new password at this point; a run that
  // fails above leaves the previous file stale until the next start.)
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
