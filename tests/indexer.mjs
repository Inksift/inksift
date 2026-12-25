import assert from 'node:assert/strict';
import { START, advance, remaining, join, refresh, feed } from '../lib/ink/indexer.mjs';
import { decode } from '../lib/ink/source.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
const hash=n=>'0x'+n.toString(16).padStart(64,'0');
const addr=n=>'0x'+n.toString(16).padStart(40,'0');
function block(n){return {header:{number:n,parentHash:hash(n-1),hash:hash(n),timestamp:1798100000+n-START}};}
const first=block(START);
const b=block(START+1);
b.transactions=[{from:addr(1),hash:hash(2),transactionIndex:0,to:null,status:1}];
b.traces=[{type:'create',transactionIndex:0,traceAddress:[],action:{from:addr(1)},result:{address:addr(5)}}];
b.traces.push({...b.traces[0],traceAddress:[0],action:{from:addr(5)},result:{address:addr(6)}});
b.traces.push({...b.traces[0],error:'reverted',result:{address:addr(7)}});
const raw=[first,b].map(x=>JSON.stringify(x)).join('\n');
const decoded=decode(raw,START,START+1);
assert.equal(decoded.candidates.size,2);
assert.equal(decoded.candidates.get(addr(5)).protocol,'Direct deployment');
assert.equal(decoded.candidates.get(addr(6)).factory,addr(5));
assert.throws(()=>decode(raw,START,START+2),/Incomplete/);
assert.throws(()=>decode(raw.replace(hash(START-1),'bad'),START,START+1),/contiguous/);
let tip=START+1300;
const span=(from,to)=>({from,to,parent:hash(from-1),hash:hash(to),time:to,rows:[{address:addr(to),block:to}],finalized:to-100});
const api={head:async()=>({number:tip,hash:hash(tip)}),scanRange:async(a,b)=>span(a,b)};
let state={ranges:[],version:0,finalized:0};
for(let n=0;n<5;n++){
 const prev=state;({state}=await advance(prev,api));assert.equal(state.ranges[0].to,tip);
 assert.ok(remaining(state)>=0);tip+=8;
}
assert.equal(remaining(state),0);
assert.equal(state.ranges[0].from,START);
tip+=2000;
const {state:gap}=await advance(state,{...api,scanRange:async(a,b)=>{if(b<tip)throw Error('injected outage');return span(a,b)}});
assert.equal(gap.ranges.length,2);assert(gap.lag);
assert.equal(gap.ranges[0].to,tip);
state=gap;
for(let i=0;remaining(state)&&i<10;i++){tip+=5;({state}=await advance(state,api))}
assert.equal(remaining(state),0);
assert.equal(state.ranges.length,1);
tip++;
const rolled=await advance(state,{...api,scanRange:async(a,b)=>({...span(a,b),parent:hash(888)})});
assert.equal(rolled.rollback,state.finalized);assert.equal(rolled.state.ranges[0].to,state.finalized);
const replay=await advance(rolled.state,api);
assert.equal(remaining(replay.state),0);
assert.equal(replay.state.ranges[0].to,tip);
const late=await advance({...state,deferred:[{address:addr(43),block:tip-200}]},
  {...api,inspect:async rows=>({rows})});
assert.equal(late.rows.at(-1).address,addr(43));
assert.equal(late.state.deferred.length,0);
const db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../drizzle/0000_large_talkback.sql',import.meta.url),'utf8'));
function stmt(sql,b=[]){
 const p=db.prepare(sql);
 return {bind:(...args)=>stmt(sql,args),run:()=>({meta:p.run(...b)}),first:()=>p.get(...b),all:()=>({results:p.all(...b)})};
}
const fake={prepare:stmt,batch:a=>a.map(q=>q.run())};
const future=Date.now;
let tick=future();
Date.now=()=>tick;
tip=START+20;
await Promise.all([refresh(fake,api),refresh(fake,api),refresh(fake,api)]);
const page=(q='')=>feed(fake,new URLSearchParams('cached=1&'+q));
const p=await page();
assert.equal(p.records.length,1);assert.equal(p.version,1);
tick+=5000;tip+=5;
await refresh(fake,{...api,head:async()=>{throw Error('simulated head failure')}});
assert.equal((await page()).block,p.block);assert.equal((await page()).failed,true);
tick+=10000;
await refresh(fake,api);
const delta=await page('version=1&after='+p.block);
assert(delta.delta);assert.equal(delta.records.length,1);
assert.equal((await page()).records.length,2);
tick+=6000;tip++;
await refresh(fake,{...api,scanRange:async(a,b)=>({...span(a,b),parent:hash(444)})});
assert.equal((await page()).records.length,0);
Date.now=future;db.close();
console.log('PASS direct and nested deployments, revert, truncation, branch linkage, outage, catch-up, reorg rollback/replay, delayed initialization, lease, delta feed and D1 SQL');
