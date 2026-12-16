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
for (const file of files)
  await db.exec(fs.readFileSync(dir + file, 'utf8').split('-- Solo Supabase')[0])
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
  if (files.length === 1)
    await run(`insert into profiles(id,nickname) values ('${id}','Amico${i}')`)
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
// Dalla migration 020 i promemoria non si possono silenziare: arrivano a entrambi, una volta sola.
assert.equal((await run("select * from notifications where type='reminder'")).length, 2)
await run("update matches set starts_at=now()+interval '1 day'")
await as(0, `select reconfirm_match('${m}')`)
await as(11, `select reconfirm_match('${m}')`)
console.log('Promemoria e preferenze verificati')
if (files.length < 6) process.exit()
await join(3)
await join(4)
const entries = await run("select id,user_id from match_players where match_id='" + m + "'")
const player = (i) => entries.find((p) => p.user_id === users[i]).id
const lineup = [0, 3, 11, 4].map((i, j) => ({
  id: player(i),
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
const generate = (idx, actor = 0) => {
  const order = { A: [0, idx, 0, idx, 0, idx].map(player), B: [11, 4, 11, 4, 11, 4].map(player) }
  return as(actor, `select generate_goalkeeper_turns('${m}',10,'${JSON.stringify(order)}',false)`)
}
await assert.rejects(generate(0))
await assert.rejects(generate(3, 3))
await generate(3)
assert.equal((await run('select * from goalkeeper_turns')).length, 12)
assert.equal((await run("select * from notifications where type='keeper_draw'")).length, 4)
const organize = (i, action, target = player(3), value = true) =>
  as(i, `select organize('${m}','${action}','${target}',${value}) n`)
await assert.rejects(organize(3, 'book'))
await organize(0, 'book')
await assert.rejects(organize(3, 'paid', player(0)))
await organize(0, 'paid')
assert.equal((await organize(0, 'remind')).n, 3)
assert.equal(
  (await run("select * from notifications where type='payment_due' and user_id='" + users[3] + "'"))
    .length,
  0,
)
console.log('Rotazione verificata')
if (files.length < 8) process.exit()
await run("update matches set starts_at=now()-interval '2 hours'")
await run("update match_players set status='confirmed' where status='needs_reconfirm'")
const goals = [
  { scorer_id: player(0), assist_id: player(3), type: 'goal', minute: 3 },
  { scorer_id: player(11), type: 'own_goal', minute: 32 },
]
const saveScore = (i) => as(i, `select record_result('${m}',2,0,'${JSON.stringify(goals)}',0)`)
await assert.rejects(saveScore(13))
await assert.rejects(saveScore(3))
await saveScore(0)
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
const saveRun = (i, km, avg = null, max = null) =>
  as(i, `select save_run('${m}',${km},${avg},${max})`)
await assert.rejects(saveRun(13, 4))
for (const wrong of [[0], [31], [5, 20], [5, 150, 140], [5, null, 300]])
  await assert.rejects(saveRun(0, ...wrong))
await saveRun(0, 5, 150, 182)
await saveRun(0, null)
assert.equal((await run('select * from match_activities')).length, 0)
await saveRun(0, 3.9)
await saveRun(0, 4.25, 148)
assert.equal((await stats(0)).players[0].km, 4.25)
console.log('Corsa verificata')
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
const game = (
  await as(
    0,
    `select create_match('${g}','${f}',now()+interval '2 days','{"format":5,"duration":60,"price":8}') id`,
  )
).id
const add = (i, name) => as(i, `select add_guest_to_match('${game}',null,'${name}',null) s`)
await assert.rejects(add(1, 'Vietato'))
await assert.rejects(add(13, 'Estraneo'))
for (const i of [0, 1, 2, 3, 4, 6, 7, 8, 9]) await as(i, `select join_match('${game}')`)
assert.equal((await add(3, 'Gianni')).s, 'confirmed')
assert.equal((await add(0, 'Giorgio')).s, 'waitlist')
await as(1, `select leave_match('${game}')`)
const roster = await run(
  `select * from match_players where match_id='${game}' and status='confirmed' order by guest_id nulls first`,
)
assert.equal(roster.length, 10)
assert.equal(roster.filter((p) => p.guest_id).length, 2)
const guest = roster[9]
await assert.rejects(as(1, `select remove_guest('${game}','${guest.guest_id}')`))
await as(0, `select organize('${game}','paid','${guest.id}',true)`)
assert.equal((await as(0, `select organize('${game}','remind',null,true) n`)).n, 8)
const formation = roster.map((p, j) => ({
  id: p.id,
  team: j < 5 ? 'A' : 'B',
  role: 'DIF',
  x: 0.5,
  y: 0.5,
}))
await as(3, `select set_lineup('${game}','{"A":"2-2","B":"2-2"}','${JSON.stringify(formation)}')`)
const order = Object.fromEntries(
  ['A', 'B'].map((team) => {
    const ids = formation.filter((p) => p.team === team).map((p) => p.id)
    return [team, [...ids, ids[0]]]
  }),
)
await as(0, `select generate_goalkeeper_turns('${game}',10,'${JSON.stringify(order)}',false)`)
assert.equal((await run(`select * from goalkeeper_turns where player_id='${guest.id}'`)).length, 1)
assert.equal(
  (await run(`select * from notifications where type='keeper_draw' and match_id='${game}'`)).length,
  8,
)
// Il giro si ripete nello stesso ordine, anche se dopo il primo giro arriva un ordine diverso
const round = async (id, team) =>
  (
    await run(
      `select player_id from goalkeeper_turns where match_id='${id}' and team='${team}' order by turn_index`,
    )
  ).map((r) => r.player_id)
const mixed = Object.fromEntries(
  Object.entries(order).map(([t, ids]) => [
    t,
    [...ids.slice(0, -1), ...ids.slice(0, -1).reverse(), ids[2], ids[0]],
  ]),
)
await as(0, `select generate_goalkeeper_turns('${game}',5,'${JSON.stringify(mixed)}',false)`)
for (const t of ['A', 'B']) {
  const turns = await round(game, t),
    size = order[t].length - 1
  assert.equal(new Set(turns.slice(0, size)).size, size)
  turns.forEach((id, i) => assert.equal(id, mixed[t][i % size]))
}
assert.ok(
  (
    await run(
      `select payload->>'body' b from notifications where type='keeper_draw' and match_id='${game}'`,
    )
  ).some((n) => n.b === 'Giro dei portieri sorteggiato: sei il 2° in porta.'),
)
// Sorteggi vecchi, rimescolati a ogni giro: la migration tiene il primo e lo ripete
const first = (await round(game, 'A')).slice(0, 5)
await run(
  `update goalkeeper_turns set player_id='${first[0]}' where match_id='${game}' and team='A' and turn_index in (6,8)`,
)
const source = fs.readFileSync(dir + '025_giro_portieri.sql', 'utf8')
await db.exec(source.slice(source.indexOf('UPDATE goalkeeper_turns k')))
;(await round(game, 'A')).forEach((id, i) => assert.equal(id, first[i % 5]))
await run(`update matches set starts_at=now()-interval '2 hours' where id='${game}'`)
await run(
  `update match_players set status='confirmed' where match_id='${game}' and status='needs_reconfirm'`,
)
const goal = { scorer_id: guest.id, assist_id: roster[8].id, type: 'goal', minute: 15 }
await as(3, `select record_result('${game}',0,1,'${JSON.stringify([goal])}',0)`)
assert.equal((await stats(0)).players.filter((p) => p.external).length, 2)
const link = (i, j) => as(i, `select link_guest('${g}','${guest.guest_id}','${users[j]}')`)
await assert.rejects(link(1, 10))
await assert.rejects(link(0, 0))
await link(0, 10)
const linked = (await stats(0)).players.find((p) => p.user_id === users[10])
assert.deepEqual([linked.goals, linked.played, linked.keeper, linked.external], [1, 1, 1, false])
console.log('Esterni, capienza, rotazione, permessi, collegamento e statistiche verificati')
await assert.rejects(as(3, `select manage_group('${g}','promote','${users[1]}')`))
await assert.rejects(as(3, `select manage_group('${g}','remove','${users[0]}')`))
await as(0, `select manage_group('${g}','demote','${users[3]}')`)
await assert.rejects(organize(3, 'paid'))
await as(0, `select manage_group('${g}','promote','${users[2]}')`)
await as(0, `select manage_group('${g}','remove','${users[0]}')`)
assert.equal((await as(2, `select created_by from groups where id='${g}'`)).created_by, users[2])
console.log('Nomina, revoca e passaggio di titolarità verificati')
// Campo e spogliatoio, link di pagamento per campo, voti
const pay = 'https://pay.example.com/sporting'
const day3 = (
  await as(
    2,
    `select create_match('${g}','${f}',now()+interval '3 days','{"format":5,"duration":60,"payment":"${pay}"}') id`,
  )
).id
assert.equal((await run(`select payment_url from fields where id='${f}'`))[0].payment_url, pay)
const day4 = (
  await as(
    2,
    `select create_match('${g}','${f}',now()+interval '4 days','{"format":5,"duration":60}') id`,
  )
).id
assert.equal((await run(`select payment_url from matches where id='${day4}'`))[0].payment_url, pay)
const present = (
  await run(`select user_id from group_members where group_id='${g}' and role='member'`)
).map((r) => users.indexOf(r.user_id))
const [p1, p2, p3] = present
for (const i of [p1, p2, p3]) await as(i, `select join_match('${day3}')`)
await assert.rejects(as(p1, `select set_arrival('${day3}','2','B')`))
assert.equal((await as(2, `select set_arrival('${day3}','2','B') n`)).n, 3)
const arrival = (
  await run(`select payload->>'body' b from notifications where type='arrival' limit 1`)
)[0].b
assert.match(arrival, /^Campo 2, spogliatoio B · Arena/)
await assert.rejects(as(2, `select set_arrival('${day3}','2','B')`))
await assert.rejects(as(p1, `select resend_arrival('${day3}')`))
await run(`update matches set arrival_sent_at=now()-interval '2 minutes' where id='${day3}'`)
assert.equal((await as(2, `select resend_arrival('${day3}') n`)).n, 3)
assert.equal(
  (
    await run(
      `select count(*)::int n from notifications where type='arrival' and payload->>'body' like 'Promemoria%'`,
    )
  )[0].n,
  3,
)
await as(
  p1,
  `insert into skills(user_id,shooting,passing,running,strength,mindset,heart) values('${users[p1]}',5,4,3,2,1,3)`,
)
assert.equal(
  Number((await as(p2, `select overall from skills where user_id='${users[p1]}'`)).overall),
  3,
)
// Come fa il sito: upsert sulla stessa riga
await as(
  p1,
  `insert into skills(user_id,shooting,passing,running,strength,mindset,heart) values('${users[p1]}',5,5,3,2,1,2)
   on conflict(user_id) do update set user_id=excluded.user_id,shooting=excluded.shooting,passing=excluded.passing,
   running=excluded.running,strength=excluded.strength,mindset=excluded.mindset,heart=excluded.heart`,
)
assert.equal(
  Number((await as(p2, `select overall from skills where user_id='${users[p1]}'`)).overall),
  3,
)
await assert.rejects(
  as(
    p2,
    `insert into skills(user_id,shooting,passing,running,strength,mindset,heart) values('${users[p1]}',1,1,1,1,1,1)`,
  ),
)
assert.equal(await as(13, `select * from skills`), undefined)
await as(2, `select add_guest_to_match('${day3}',null,'Esterno Voto','')`)
const gid = (await run(`select id from guests where name='Esterno Voto'`))[0].id
await assert.rejects(as(p2, `select rate_guest('${gid}',4)`))
await as(2, `select rate_guest('${gid}',4)`)
assert.equal((await run(`select rating from guests where id='${gid}'`))[0].rating, 4)
await as(
  p1,
  `update profiles set avatar_color='blue',foot='sinistro',motto='Mai mollare' where id='${users[p1]}'`,
)
console.log('Campo sul posto, link per campo, voti e profilo verificati')
// Voto dei compagni: privato, media solo con almeno due voti
await assert.rejects(as(p1, `select rate_teammate('${users[p1]}',5)`))
await assert.rejects(as(p1, `select rate_teammate('${users[13]}',5)`))
await as(p2, `select rate_teammate('${users[p1]}',4)`)
assert.deepEqual((await as(p3, `select peer_scores() s`)).s, {})
await as(p3, `select rate_teammate('${users[p1]}',2)`)
assert.equal((await as(p2, `select peer_scores() s`)).s[users[p1]].avg, 3)
assert.equal(await as(p3, `select * from peer_ratings where rater_id='${users[p2]}'`), undefined)
await as(p3, `select rate_teammate('${users[p1]}',null)`)
assert.deepEqual((await as(p2, `select peer_scores() s`)).s, {})
await as(p1, `update profiles set photo_url='https://x.supabase.co/a.jpg' where id='${users[p1]}'`)
console.log('Voto dei compagni e foto verificati')
// Le notifiche essenziali arrivano anche se silenziate
await as(
  p1,
  `insert into preferences(user_id,muted) values('${users[p1]}','{arrival,result}') on conflict(user_id) do update set muted=excluded.muted`,
)
await run(`update matches set arrival_sent_at=null where id='${day3}'`)
const before = (
  await run(
    `select count(*)::int n from notifications where user_id='${users[p1]}' and type='arrival'`,
  )
)[0].n
await as(2, `select resend_arrival('${day3}')`)
assert.equal(
  (
    await run(
      `select count(*)::int n from notifications where user_id='${users[p1]}' and type='arrival'`,
    )
  )[0].n,
  before + 1,
)
console.log('Notifiche essenziali verificate')
// Identità del gruppo: solo admin
await assert.rejects(as(p1, `select update_group('${g}','Nuovo','','blue',null,null)`))
await as(
  2,
  `select update_group('${g}','Calcetto del giovedì','Mai una partita persa a tavolino','green',null,'${f}')`,
)
assert.equal(
  (await as(p1, `select motto, color, home_field_id from groups where id='${g}'`)).color,
  'green',
)
console.log('Gruppo personalizzato verificato')
// Posto libero: non a chi ha detto di no
const day5 = (
  await as(
    2,
    `select create_match('${g}','${f}',now()+interval '5 days','{"format":5,"duration":60}') id`,
  )
).id
await as(p1, `select join_match('${day5}')`)
await as(p2, `select leave_match('${day5}')`)
await as(p1, `select leave_match('${day5}')`)
const free5 = (
  await run(`select user_id from notifications where type='spot_free' and match_id='${day5}'`)
).map((r) => r.user_id)
assert.ok(!free5.includes(users[p1]) && !free5.includes(users[p2]) && free5.includes(users[p3]))
console.log('Posto libero solo a chi non ha risposto verificato')
// Avvisi pronti: tempo calcolato, solo iscritti, uno al minuto
const starts = async (gap) =>
  (await run(`select private.countdown(now()+interval '${gap}') c`))[0].c.replace(
    / alle \d\d:\d\d\.$/,
    '',
  )
for (const [gap, text] of [
  ['2 hours', 'La partita inizia tra 2 ore,'],
  ['118 minutes', 'La partita inizia tra 2 ore,'],
  ['61 minutes', "La partita inizia tra un'ora,"],
  ['58 minutes', "La partita inizia tra un'ora,"],
  ['91 minutes', "La partita inizia tra un'ora e mezza,"],
  ['150 minutes', 'La partita inizia tra 2 ore e mezza,'],
  ['44 minutes', 'La partita inizia tra 45 minuti,'],
  ['57 minutes', 'La partita inizia tra 55 minuti,'],
  ['3 minutes', 'La partita sta per iniziare,'],
  ['-2 minutes', 'La partita è iniziata'],
])
  assert.equal(await starts(gap), text, gap)
assert.match(await starts('24 hours'), /^La partita è domani$/)
assert.match(
  await starts('4 days'),
  /^La partita è (lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica) \d+$/,
)
const day6 = (
  await as(
    2,
    `select create_match('${g}','${f}',now()+interval '2 hours','{"format":5,"duration":60}') id`,
  )
).id
await assert.rejects(as(2, `select send_nudge('${day6}','office')`), /Nessun iscritto/)
for (const i of [p1, p2]) await as(i, `select join_match('${day6}')`)
await as(p3, `select leave_match('${day6}')`)
await as(2, `select add_guest_to_match('${day6}',null,'Esterno Avvisi','')`)
await run(`update match_players set team='A' where match_id='${day6}' and user_id='${users[p1]}'`)
await assert.rejects(as(p1, `select send_nudge('${day6}','office')`))
await assert.rejects(as(p1, `select nudge_options('${day6}')`))
await assert.rejects(as(2, `select send_nudge('${day6}','inventato')`), /non valido/)
const offered = (await as(2, `select nudge_options('${day6}') o`)).o
assert.equal(offered.length, 6)
assert.ok(offered.every((x) => x.body?.startsWith('La partita inizia tra 2 ore, alle ')))
assert.equal((await as(2, `select send_nudge('${day6}','bag') n`)).n, 2)
const nudges = await run(
  `select user_id,payload->>'body' b from notifications where type='nudge' and match_id='${day6}'`,
)
assert.deepEqual(nudges.map((x) => x.user_id).sort(), [users[p1], users[p2]].sort())
assert.match(nudges.find((x) => x.user_id === users[p1]).b, /acqua e maglia chiara\.$/)
assert.match(nudges.find((x) => x.user_id === users[p2]).b, /una maglia chiara e una scura\.$/)
await assert.rejects(as(2, `select send_nudge('${day6}','leave')`), /appena inviato/)
await assert.rejects(as(2, `select send_nudge('${day6}','place')`), /non valido/)
await run(
  `update matches set nudge_sent_at=now()-interval '2 minutes',pitch_label='4',locker_room='13-14' where id='${day6}'`,
)
const withPlace = (await as(2, `select nudge_options('${day6}') o`)).o
assert.equal(withPlace.length, 7)
assert.match(
  withPlace[0].body,
  /^La partita inizia tra 2 ore, alle .* Campo 4, spogliatoio 13-14, Arena\.$/,
)
assert.equal((await as(2, `select send_nudge('${day6}','place') n`)).n, 2)
await run(`update matches set nudge_sent_at=now()-interval '2 minutes' where id='${day6}'`)
assert.equal((await as(2, `select send_nudge('${day6}','leave') n`)).n, 2)
// Etichette di campo e spogliatoio
for (const [pitch, locker, text] of [
  ['4', '13-14', 'Campo 4, spogliatoio 13-14'],
  ['2', 'B', 'Campo 2, spogliatoio B'],
  ['Campo centrale', 'Spogliatoi 1 e 2', 'Campo centrale, Spogliatoi 1 e 2'],
])
  assert.equal(
    (
      await run(
        `select concat_ws(', ',private.place_label('${pitch}','Campo'),private.place_label('${locker}','spogliatoio')) t`,
      )
    )[0].t,
    text,
  )
console.log('Avvisi pronti verificati')
// Partita finita: due giocatori invertiti, gol conservati, turni scambiati, nessuna notifica
const over = (
  await as(
    2,
    `select create_match('${g}','${f}',now()+interval '1 day','{"format":5,"duration":60}') id`,
  )
).id
for (const i of [p1, p2, p3]) await as(i, `select join_match('${over}')`)
await as(2, `select add_guest_to_match('${over}',null,'Esterno Cambio','')`)
const squad = (await run(`select id from match_players where match_id='${over}' order by id`)).map(
  (r) => r.id,
)
const teamsOf = (list) =>
  JSON.stringify(
    squad.map((id) => ({ id, team: list.includes(id) ? 'A' : 'B', role: 'DIF', x: 0.5, y: 0.5 })),
  )
const line = (i, list) =>
  as(i, `select set_lineup('${over}','{"A":"2-2","B":"2-2"}','${teamsOf(list)}')`)
await line(2, squad.slice(0, 2))
const turnsOver = {
  A: Array(12)
    .fill(0)
    .map((_, i) => squad[i % 2]),
  B: Array(12)
    .fill(0)
    .map((_, i) => squad[2 + (i % 2)]),
}
await as(2, `select generate_goalkeeper_turns('${over}',5,'${JSON.stringify(turnsOver)}',false)`)
await line(2, squad.slice(0, 2))
assert.deepEqual((await round(over, 'A')).slice(0, 2), squad.slice(0, 2))
await run(`update matches set starts_at=now()-interval '3 hours' where id='${over}'`)
await run(`update match_players set status='confirmed' where match_id='${over}'`)
const version = async () =>
  (await run(`select result_version v from matches where id='${over}'`))[0].v
const score = async (events, a = 3, b = 2) =>
  as(2, `select record_result('${over}',${a},${b},'${JSON.stringify(events)}',${await version()})`)
const told = async () => (await run(`select * from notifications where match_id='${over}'`)).length
await score([])
const heard = await told()
await assert.rejects(line(p1, squad.slice(0, 2)))
// Il primo dei Chiari e il primo degli Scuri si erano scambiati al campo
await line(2, [squad[2], squad[1]])
assert.equal(await told(), heard)
assert.deepEqual((await round(over, 'A')).slice(0, 2), [squad[2], squad[1]])
assert.deepEqual((await round(over, 'B')).slice(0, 2), [squad[0], squad[3]])
const kept = (await run(`select status,score_a,score_b from matches where id='${over}'`))[0]
assert.deepEqual(kept, { status: 'played', score_a: 3, score_b: 2 })
// Gol senza minuto per chi ha cambiato squadra; a parità di punteggio non si avvisa di nuovo
await score([
  { scorer_id: squad[2], assist_id: squad[1], type: 'goal' },
  { scorer_id: squad[0], type: 'goal', minute: 9 },
])
assert.equal(await told(), heard)
const ev = () =>
  run(
    `select team,scorer_id,assist_id,minute from match_events where match_id='${over}' order by team`,
  )
assert.deepEqual(
  (await ev()).map((x) => [x.team, x.minute]),
  [
    ['A', null],
    ['B', 9],
  ],
)
await line(2, squad.slice(0, 2))
assert.deepEqual(
  (await ev()).map((x) => [x.team, x.scorer_id, x.assist_id]),
  [
    ['A', squad[0], null],
    ['B', squad[2], null],
  ],
)
await score(
  [
    { scorer_id: squad[0], type: 'goal' },
    { scorer_id: squad[0], type: 'goal' },
    { scorer_id: squad[1], type: 'goal' },
  ],
  3,
  2,
)
await assert.rejects(line(2, squad.slice(2)), /superano il punteggio/)
await score([], 4, 2)
assert.ok((await told()) > heard)
console.log('Squadre a partita finita verificate')
await db.close()
