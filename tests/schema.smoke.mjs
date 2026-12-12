import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const db = new PGlite({ extensions: { pgcrypto } })
await db.exec(`CREATE SCHEMA extensions; CREATE SCHEMA auth;
 CREATE ROLE anon; CREATE ROLE authenticated;
 CREATE TABLE auth.users(id uuid primary key,raw_user_meta_data jsonb);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth,extensions,public TO authenticated;`)
const dir = 'supabase/migrations/'
const files = fs
  .readdirSync(dir)
  .filter((x) => x.endsWith('.sql'))
  .sort()
for (const file of files) await db.exec(fs.readFileSync(dir + file, 'utf8').split('-- Solo Supabase')[0])
const users = Array.from({ length: 14 }, () => crypto.randomUUID())
const run = async (sql) => (await db.query(sql)).rows
const as = async (i, sql) => {
  await db.exec(`SET test.uid='${users[i]}'; SET ROLE authenticated`)
  try {
    return (await run(sql))[0]
  } finally {
    await db.exec('RESET ROLE')
  }
}
for (const [i, id] of users.entries()) {
  await run(`insert into auth.users values ('${id}','{"nickname":"Amico${i}"}')`)
  if (files.length === 1) await run(`insert into profiles(id,nickname) values ('${id}','Amico${i}')`)
}
if (files.length === 1) {
  console.log('Schema iniziale valido')
  process.exit()
}
const g = (await as(0, "select create_group('Amici') id")).id
const code = (await as(0, 'select invite_code from groups')).invite_code
for (let i = 1; i < 13; i++) await as(i, `select join_group('${code}')`)
assert.equal(await as(13, 'select * from groups'), undefined)
await assert.rejects(as(1, `select manage_group('${g}','promote','${users[1]}')`))
await as(0, `select manage_group('${g}','renew',null)`)
await assert.rejects(as(13, `select join_group('${code}')`))
console.log('Gruppi e permessi verificati')
if (files.length < 3) process.exit()
const f = (
  await as(
    0,
    `insert into fields(group_id,name,lat,lng,created_by) values('${g}','Arena',42,12,'${users[0]}') returning id`,
  )
).id
const m = (
  await as(
    0,
    `select create_match('${g}','${f}',now()+interval '2 days','{"format":5,"duration":60,"price":8,"a":"#ffffff","b":"#000000"}') id`,
  )
).id
const join = (i) => as(i, `select join_match('${m}') s`)
const leave = (i) => as(i, `select leave_match('${m}')`)
const status = async (i) =>
  (await as(i, `select status from match_players where user_id=auth.uid()`)).status
await assert.rejects(join(13))
await assert.rejects(as(0, 'update match_players set paid=true'))
for (let i = 0; i < 9; i++) assert.equal((await join(i)).s, 'confirmed')
assert.equal((await join(9)).s, 'confirmed')
assert.equal((await join(10)).s, 'waitlist')
await leave(1)
assert.equal(await status(10), 'confirmed')
await join(11)
await join(12)
await run("update matches set starts_at=now()+interval '2 hours'")
await leave(2)
assert.equal(await status(11), 'waitlist')
assert.equal((await join(12)).s, 'confirmed')
assert.equal((await join(11)).s, 'waitlist')
console.log('Ultimo posto, promozione, soglia e accessi verificati')
if (files.length < 4) process.exit()
const change = (i) => as(i, `select change_match('${m}','${f}',now()+interval '3 days')`)
await assert.rejects(change(3))
await change(0)
assert.equal(await status(0), 'needs_reconfirm')
assert.equal((await join(11)).s, 'waitlist')
await as(0, `select reconfirm_match('${m}')`)
assert.equal(await status(0), 'confirmed')
await run("update matches set reconfirm_by=now()-interval '1 minute'")
await assert.rejects(as(3, `select reconfirm_match('${m}')`))
await run('select private.expire_places()')
assert.equal(await status(11), 'confirmed')
assert.equal(await status(3), 'declined')
console.log('Riconferma e scadenza verificate')
if (files.length < 5) process.exit()
await as(11, "insert into preferences values(auth.uid(),'{reminder}')")
await run("update matches set starts_at=now()+interval '110 min'")
await run('select private.reminders()')
await run('select private.reminders()')
assert.equal((await run("select * from notifications where type='reminder'")).length, 1)
await run("update matches set starts_at=now()+interval '1 day'")
await as(0, `select reconfirm_match('${m}')`)
await as(11, `select reconfirm_match('${m}')`)
console.log('Promemoria e preferenze verificati')
if (files.length < 6) process.exit()
await join(3)
await join(4)
const lineup = [0, 3, 11, 4].map((i, j) => ({
  id: users[i],
  team: j < 2 ? 'A' : 'B',
  x: 0.4,
  y: 0.6,
  role: j % 2 ? 'DIF' : 'POR',
}))
const saveTeam = (i) =>
  as(i, `select set_lineup('${m}','{"A":"2-2","B":"1-2-1"}','${JSON.stringify(lineup)}')`)
await assert.rejects(saveTeam(3))
await saveTeam(0)
assert.equal((await run('select * from match_lineups')).length, 2)
console.log('Formazione verificata')
if (files.length < 7) process.exit()
const generate = (idx,actor=0) => {
 const order={A:[0,idx,0,idx,0,idx].map(i=>users[i]),B:[11,4,11,4,11,4].map(i=>users[i])}
 return as(actor, `select generate_goalkeeper_turns('${m}',10,'${JSON.stringify(order)}',false)`)
}
await assert.rejects(generate(0))
await assert.rejects(generate(3,3))
await generate(3)
assert.equal((await run('select * from goalkeeper_turns')).length, 12)
assert.equal((await run("select * from notifications where type='keeper_draw'")).length,4)
const organize=(i,action,player=users[3],value=true)=>as(i,`select organize('${m}','${action}','${player}',${value}) n`)
await assert.rejects(organize(3,'book'))
await organize(0,'book')
await assert.rejects(organize(3,'paid',users[0]))
await organize(0,'paid')
assert.equal((await organize(0,'remind')).n,3)
assert.equal((await run("select * from notifications where type='payment_due' and user_id='"+users[3]+"'")).length,0)
console.log('Rotazione verificata')
if (files.length < 8) process.exit()
await run("update matches set starts_at=now()-interval '2 hours'")
await run("update match_players set status='confirmed' where status='needs_reconfirm'")
const goals = [
  { scorer_id: users[0], assist_id: users[3], type: 'goal', minute: 3 },
  { scorer_id: users[11], type: 'own_goal', minute: 32 },
]
const saveScore = (i) => as(i, `select record_result('${m}',2,0,'${JSON.stringify(goals)}',0)`)
await assert.rejects(saveScore(13))
await saveScore(3)
await assert.rejects(saveScore(0))
const stats = async (i) => (await as(i, `select statistics('${g}',null) data`)).data
assert.equal((await stats(13)).players, null)
const ranking = await stats(0)
assert.equal(ranking.players[0].goals, 1)
assert.equal(ranking.players[0].rate, 100)
assert.equal(ranking.streaks.A, 1)
assert.ok(ranking.badges.some((x) => x.label === 'Coppia d’oro'))
console.log('Punteggio, assist, autogol e classifiche verificati')
if (files.length < 9) process.exit()
const saveRun = (i, heat_points) =>
  as(
    i,
    `select save_activity('${m}','${JSON.stringify({ source: 'gpx', distance_m: 4250, duration_s: 3200, heat_points })}')`,
  )
await assert.rejects(saveRun(13, []))
await assert.rejects(saveRun(0, [[41.9, 12.5]]))
await saveRun(0, [[0.3, 0.2]])
assert.equal((await stats(0)).players[0].km, 4.25)
console.log('Attività e punti normalizzati verificati')
if (files.length >= 10) {
  assert.equal((await as(0, 'select reserve_search() ok')).ok, true)
  assert.equal((await as(1, 'select reserve_search() ok')).ok, false)
  assert.equal((await as(1, `select withdrawal_log('${m}') items`)).items.length, 0)
  assert.equal((await as(0, `select withdrawal_log('${m}') items`)).items.length, 2)
  await assert.rejects(as(1, `select manage_group('${g}','remove',null)`))
  await assert.rejects(as(1, 'select * from push_config'))
  await assert.rejects(as(1, "update notifications set payload='{}'"))
  await assert.rejects(as(1, 'select private.expire_places()'))
  await as(0, `select manage_group('${g}','promote','${users[3]}')`)
  await as(3, `select manage_group('${g}','remove','${users[5]}')`)
  assert.equal(await as(5, 'select * from matches'), undefined)
  console.log('Limite condiviso e permessi verificati')
}
await db.close()
