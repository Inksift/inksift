import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import route from '../web/api/live.js';

// No network, sign-in, real provider keys or external database in this test.
const db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../drizzle/0000_large_talkback.sql',import.meta.url),'utf8'));
const env={DB:{prepare(sql){
  const query=db.prepare(sql);
  const bind=(...values)=>({first:()=>query.get(...values),all:()=>({results:query.all(...values)}),bind});
  return bind();
}}};
const record={address:'0x'+'1'.repeat(40),block:64643000};
const state={ranges:[{from:64643000,to:64643000,time:1,hash:'0x'+'2'.repeat(64)}],checked:Date.now(),version:1,finalized:64642999};
db.prepare('INSERT INTO scan VALUES (57073,1,?,NULL,0)').run(JSON.stringify(state));
db.prepare('INSERT INTO launches VALUES (?,?,?)').run(record.address,record.block,JSON.stringify(record));
let calls=0;
globalThis.fetch=async(url,options)=>{
  calls++;
  assert.equal(url.origin,'https://worker.invalid');
  assert.equal(url.pathname,'/api/live');
  assert(!url.searchParams.has('search'));
  assert.deepEqual(options.headers,{Accept:'application/json'});
  return worker.fetch(new Request(url),env);
};
async function call(path,method='GET'){
  const res={setHeader(){},end(s){this.data=JSON.parse(s)}};
  await route({url:'/api/live?'+path,method,headers:{cookie:'ignored'}},res);
  return res;
}
delete process.env.INK_FEED_URL;
assert.equal((await call('cached=1')).statusCode,503);
process.env.INK_FEED_URL='https://worker.invalid/api/live';
assert.equal((await call('cached=1','POST')).statusCode,405);
assert.equal((await call('offset=bad')).statusCode,400);
assert.equal(calls,0);
let r=await call('cached=1&search=private');
assert.equal(r.statusCode,200);
assert.deepEqual(r.data.records,[record]);
assert.equal(r.data.chainId,57073);
assert.equal(r.data.missing,0);
assert.equal((await call('cached=1&version=1')).data.records,undefined);
assert.equal((await call('cached=1&status=1')).data.block,64643000);
assert.equal((await call('cached=1&offset=1')).data.records.length,0);
assert.equal(calls,4);
assert.equal((await worker.fetch(new Request('https://worker.invalid/api/live',{method:'POST'}),env)).status,405);
globalThis.fetch=async()=>Response.json({chainId:1,block:64643000,version:1});
assert.equal((await call('cached=1')).statusCode,502);
db.close();
console.log('PASS website API, worker, SQLite migration, chain ID, cached feed, status, paging, version, error responses and private input handling');
