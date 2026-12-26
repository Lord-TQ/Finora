const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { promisify } = require("node:util");

const run = promisify(execFile);
const psql = process.env.FINORA_TEST_PSQL || "psql";
const connection = process.env.FINORA_TEST_DATABASE_URL;
const [alice, bob] = [randomUUID(), randomUUID()];
const code = id => `FN-${id.replaceAll("-", "").toUpperCase()}`;

async function query(sql) {
  const args = ["-X", "-qAt", "-v", "ON_ERROR_STOP=1"];
  if (connection) args.push("--dbname", connection);
  try {
    const { stdout } = await run(psql, [...args, "-c", sql]);
    return stdout.trim();
  } catch (error) {
    throw new Error((error.stderr || error.code || "psql failed").toString().trim());
  }
}

function send(sender, receiver) {
  return query(`
    begin;
    set local role authenticated;
    set local request.jwt.claim.sub = '${sender}';
    select public.send_finora_friend_request('${code(receiver)}');
    select pg_sleep(0.5);
    commit;
  `);
}

async function test() {
  await query(`
    insert into auth.users (id) values ('${alice}'), ('${bob}');
    insert into public.profiles (id, username, display_name, finora_id) values
      ('${alice}', 'race_${alice.slice(0, 8)}', 'Race A', '${code(alice)}'),
      ('${bob}', 'race_${bob.slice(0, 8)}', 'Race B', '${code(bob)}');
  `);
  try {
    const results = await Promise.allSettled([send(alice, bob), send(bob, alice)]);
    assert.deepEqual(results.map(result => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    }).sort(), ["accepted", "pending"]);
    const result = await query(`
      select (select count(*) from public.friend_requests where sender_id in ('${alice}', '${bob}') and status = 'accepted'),
             (select count(*) from public.friend_requests where sender_id in ('${alice}', '${bob}') and status = 'pending'),
             (select count(*) from public.friendships where user_a in ('${alice}', '${bob}') and removed_at is null);
    `);
    assert.equal(result, "1|0|1");
    console.log("Concurrent reciprocal requests produced one accepted request and one active friendship.");
  } finally {
    await query(`delete from auth.users where id in ('${alice}', '${bob}');`);
  }
}

test().catch(error => { console.error(error.message); process.exitCode = 1; });
