import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const db = new PGlite({extensions:{pgcrypto}})
await db.exec(`CREATE SCHEMA extensions; CREATE SCHEMA auth;
 CREATE ROLE anon; CREATE ROLE authenticated;
 CREATE TABLE auth.users(id uuid primary key,raw_user_meta_data jsonb);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
 GRANT USAGE ON SCHEMA auth,extensions,public TO authenticated;`)
const dir='supabase/migrations/'
const files=fs.readdirSync(dir).filter(x=>x.endsWith('.sql')).sort()
for(const file of files) await db.exec(fs.readFileSync(dir+file,'utf8').split('-- Solo Supabase')[0])
const users=Array.from({length:14},()=>crypto.randomUUID())
const run=async(sql)=> (await db.query(sql)).rows
const as=async(i,sql)=>{
 await db.exec(`SET test.uid='${users[i]}'; SET ROLE authenticated`)
 try{return (await run(sql))[0]}finally{await db.exec('RESET ROLE')}
}
for(const [i,id] of users.entries()){
 await run(`insert into auth.users values ('${id}','{"nickname":"Amico${i}"}')`)
 if(files.length===1)await run(`insert into profiles(id,nickname) values ('${id}','Amico${i}')`)
}
if(files.length===1){console.log('Schema iniziale valido');process.exit()}
const g=(await as(0,"select create_group('Amici') id")).id
const code=(await as(0,"select invite_code from groups")).invite_code
for(let i=1;i<13;i++)await as(i,`select join_group('${code}')`)
assert.equal((await as(13,"select * from groups")),undefined)
await assert.rejects(as(1,`select manage_group('${g}','promote','${users[1]}')`))
await as(0,`select manage_group('${g}','renew',null)`)
await assert.rejects(as(13,`select join_group('${code}')`))
console.log('Gruppi e permessi verificati')
