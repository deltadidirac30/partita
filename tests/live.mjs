// Test facoltativo sul progetto dedicato. Le credenziali rimangono in Node.
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { benchmark } from './benchmark.mjs'
import { test } from './e2e.mjs'
const ref = 'zfgckamulyptirxlriqf'
const url = 'https://' + ref + '.supabase.co'
if (!process.env.PARTITA_TEST_KEY) throw Error('Imposta una chiave server temporanea per i test')
assert.equal(readFileSync('supabase/.temp/project-ref', 'utf8').trim(), ref)
const config = readFileSync('js/config.js', 'utf8')
const publishable = config.match(/sb_publishable_[a-zA-Z0-9_-]+/)[0]
const client = (key) =>
  createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const admin = client(process.env.PARTITA_TEST_KEY)
const accounts = []
const ids = []
async function data(query) {
  const { data, error } = await query
  if (error) throw Error(error.message)
  return data
}
async function createUsers(n) {
  for (let i = 0; i < n; i++) {
    const email = 'partita-' + randomUUID() + '@example.com'
    const password = randomUUID() + 'Aa1!'
    const { user } = await data(
      admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { nickname: 'Prova ' + i },
      }),
    )
    ids.push(user.id)
    const db = client(publishable)
    await data(db.auth.signInWithPassword({ email, password }))
    accounts.push({ email, password, db })
  }
}
async function finish(id) {
  assert.match(id, /^[a-f0-9-]{36}$/)
  const start = new Date(Date.now() - 7200000).toISOString()
  // Limita il cambio d'orario alla partita creata dal primo utente temporaneo.
  execFileSync('supabase', [
    'db',
    'query',
    '--linked',
    `
 update matches set starts_at='${start}',reconfirm_by=null where id='${id}' and created_by='${ids[0]}';
 update match_players set status='confirmed' where match_id='${id}' and status='needs_reconfirm'
 and exists(select from matches where id='${id}' and created_by='${ids[0]}')`,
  ])
  return start
}
async function contention() {
  const db = accounts[0].db
  const group = await data(db.rpc('create_group', { p_name: 'Test concorrenza' }))
  const { invite_code } = await data(db.from('groups').select('*').eq('id', group).single())
  await Promise.all(accounts.slice(1).map((a) => data(a.db.rpc('join_group', { p_code: invite_code }))))
  const field = await data(
    db
      .from('fields')
      .insert({ name: 'Test', lat: 42, lng: 12, group_id: group, created_by: ids[0] })
      .select()
      .single(),
  )
  const id = await data(
    db.rpc('create_match', {
      p_group: group,
      p_start: new Date(Date.now() + 4 * 3600000).toISOString(),
      p_field: field.id,
      p_details: { format: 5, duration: 60 },
    }),
  )
  const join = (a) => data(a.db.rpc('join_match', { p_match: id }))
  await Promise.all(accounts.slice(0, 9).map(join))
  assert.deepEqual((await Promise.all(accounts.slice(9).map(join))).sort(), ['confirmed', 'waitlist'])
  await data(db.rpc('leave_match', { p_match: id }))
  const players = await data(db.from('match_players').select('*').eq('match_id', id))
  assert.equal(players.filter((p) => p.status === 'confirmed').length, 10)
  assert.equal(players.filter((p) => p.status === 'waitlist').length, 0)
  await data(accounts[1].db.rpc('leave_match', { p_match: id }))
  const guest = data(
    db.rpc('add_guest_to_match', { p_match: id, p_guest: null, p_name: 'Esterno', p_note: null }),
  )
  assert.deepEqual((await Promise.all([guest, join(accounts[0])])).sort(), ['confirmed', 'waitlist'])
  const final = await data(db.from('match_players').select('*').eq('match_id', id))
  assert.equal(final.filter((p) => p.status === 'confirmed').length, 10)
  assert.equal(final.filter((p) => p.status === 'waitlist').length, 1)
  console.log('Concorrenza reale fra iscritti ed esterni e promozione verificate')
}
try {
  const race = process.argv.includes('--concorrenza')
  await createUsers(race ? 11 : 2)
  if (race) await contention()
  else if (process.argv.includes('--tempi')) await benchmark(accounts)
  else await test(accounts, finish)
} finally {
  if (ids.length) {
    await data(admin.from('groups').delete().in('created_by', ids))
    for (const id of ids) await data(admin.auth.admin.deleteUser(id))
    console.log('Dati temporanei rimossi')
  }
}
