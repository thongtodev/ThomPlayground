import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('cover migration accepts both new slots and preserves existing slots',async()=>{
 const db=new PGlite();
 try{
 await db.exec("create table game_assets(slot text constraint valid_slot check (slot in ('card-mines','card-onet')))");
 await db.exec("insert into game_assets values ('card-mines')");
 // Exercise an upgrade from a legacy constraint with existing data.
 const migration=read('migrations/1.70.17-cover-slots.sql');
 await db.exec(migration);
 await db.exec(migration); // Migration must be idempotent.
 await db.exec("insert into game_assets values ('card-uno'),('card-thom-diamond'),('card-onet')");
 assert.equal((await db.query('select count(*)::int as n from game_assets')).rows[0].n,4);
 await assert.rejects(db.exec("insert into game_assets values ('invalid-slot')"));
 }finally{await db.close();}
});
