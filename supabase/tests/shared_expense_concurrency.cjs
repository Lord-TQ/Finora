const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { promisify } = require("node:util");

const psql = process.env.FINORA_TEST_PSQL || "psql";
const run = promisify(execFile);
const [author, peer] = [randomUUID(), randomUUID()];
const code = id => `FN-${id.replaceAll("-", "").toUpperCase()}`;
const operation = randomUUID().replaceAll("-", "").repeat(2);

async function query(sql) {
  const args = ["-X", "-qAt", "-v", "ON_ERROR_STOP=1"];
  if (process.env.FINORA_TEST_DATABASE_URL) args.push("--dbname", process.env.FINORA_TEST_DATABASE_URL);
  try { return (await run(psql, [...args, "-c", sql])).stdout.trim(); }
  catch (error) { throw new Error((error.stderr || error.code || "psql failed").toString().trim()); }
}

async function main() {
  await query(`insert into auth.users(id,email_confirmed_at) values ('${author}',now()),('${peer}',now());
    insert into public.profiles(id,username,display_name,finora_id) values
    ('${author}','race_${author.slice(0,8)}','Race author','${code(author)}'),
    ('${peer}','race_${peer.slice(0,8)}','Race peer','${code(peer)}');
    insert into public.friendships(user_a,user_b) values(least('${author}'::uuid,'${peer}'::uuid),greatest('${author}'::uuid,'${peer}'::uuid));`);
  try {
    const publish = `begin; set local role authenticated; set local request.jwt.claim.sub = '${author}';
      select public.save_finora_shared_expense('${operation}',
        '{"title":"Race","amount":101,"category":"Other","spent_on":"2026-12-27","split_method":"equal"}',
        '[{"finora_id":"${code(author)}","amount":51},{"finora_id":"${code(peer)}","amount":50}]','${code(author)}');
      select pg_sleep(0.35); commit;`;
    const [a,b] = await Promise.allSettled([query(publish),query(publish)]);
    if (a.status === "rejected") throw a.reason;
    if (b.status === "rejected") throw b.reason;
    assert.match(a.value, /^[a-f0-9-]{36}$/);
    assert.equal(a.value,b.value);
    assert.equal(await query(`select count(*) from public.shared_expense_notifications where expense_id='${a.value}';`),"1");
    console.log("Concurrent publish created one expense and one recipient notice.");
  } finally {
    await query(`begin;
      delete from public.shared_expense_operations where actor_id='${author}';
      delete from public.shared_expense_events where actor_id='${author}';
      delete from public.shared_expense_notifications where expense_id in (select id from public.shared_expenses where author_id='${author}');
      delete from public.shared_expense_splits where participant_id in (select p.id from public.expense_participants p join public.shared_expenses e on e.id=p.expense_id where e.author_id='${author}');
      delete from public.expense_participants where expense_id in (select id from public.shared_expenses where author_id='${author}');
      delete from public.shared_expenses where author_id='${author}';
      delete from auth.users where id in ('${author}','${peer}'); commit;`);
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
