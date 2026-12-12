// Smoke test dello schema su Postgres in memoria (PGlite), senza toccare Supabase.
// Uso: npm i --no-save @electric-sql/pglite && node tests/schema.smoke.mjs supabase/migrations/001_schema_iniziale.sql
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'fs';
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
CREATE SCHEMA extensions; CREATE SCHEMA auth;
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE TABLE auth.users (id uuid primary key);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, extensions, public TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
`);
await db.exec(fs.readFileSync(process.argv[2],'utf8'));
// smoke test: 2 users, group, match a 5 with capacity hack
const u=['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333333'];
for (const id of u){ await db.exec(`INSERT INTO auth.users VALUES ('${id}'); INSERT INTO profiles(id,nickname) VALUES ('${id}','u${id[0]}')`); }
await db.exec(`GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.match_players FROM authenticated;
REVOKE INSERT, UPDATE ON public.notifications FROM authenticated; GRANT UPDATE (read_at) ON public.notifications TO authenticated;`);
const as = async (i, sql) => { await db.exec(`SET test.uid='${u[i]}'; SET ROLE authenticated;`); try { return await db.query(sql); } finally { await db.exec('RESET ROLE'); } };
await as(0, `INSERT INTO groups(name,created_by) VALUES ('Amici','${u[0]}')`);
const g=(await db.query('select id, invite_code from groups')).rows[0];
await as(1, `SELECT join_group('${g.invite_code}')`);
await as(2, `SELECT join_group('${g.invite_code}')`);
await as(0, `INSERT INTO matches(group_id,created_by,format,starts_at,field_name) VALUES ('${g.id}','${u[0]}',5,now()+interval '2 day','Campo 1')`);
const m=(await db.query('select id from matches')).rows[0].id;
// limita capacità a 2 per test: format fisso, quindi riempiamo 9 finti
for (let k=0;k<8;k++){ const id=`aaaaaaaa-0000-0000-0000-00000000000${k}`; await db.exec(`INSERT INTO auth.users VALUES ('${id}'); INSERT INTO profiles(id,nickname) VALUES ('${id}','f${k}'); INSERT INTO group_members VALUES ('${g.id}','${id}'); INSERT INTO match_players(match_id,user_id,status) VALUES ('${m}','${id}','confirmed')`); }
console.log('u0', (await as(0, `SELECT join_match('${m}') s`)).rows);
console.log('u1', (await as(1, `SELECT join_match('${m}') s`)).rows);
console.log('u2', (await as(2, `SELECT join_match('${m}') s`)).rows);
await as(0, `SELECT leave_match('${m}')`);
console.log((await db.query(`select p.nickname, mp.status from match_players mp join profiles p on p.id=mp.user_id where p.nickname like 'u%' order by 1`)).rows);
await as(0, `UPDATE matches SET starts_at = starts_at + interval '1 hour' WHERE id='${m}'`);
console.log((await db.query(`select revision from matches`)).rows, (await db.query(`select type, count(*) from notifications group by 1`)).rows);
await as(1, `SELECT reconfirm_match('${m}')`);
console.log((await as(1, `select status from match_players where user_id=auth.uid()`)).rows);
try { await as(1, `INSERT INTO match_players(match_id,user_id,status) VALUES ('${m}','${u[1]}','confirmed')`); console.log('BAD: direct insert allowed'); } catch(e){ console.log('direct insert blocked ok'); }
console.log('visible matches to u2', (await as(2, 'select count(*) from matches')).rows);
