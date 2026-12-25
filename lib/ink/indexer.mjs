import {head,scanRange,inspect} from './source.mjs';

export const START = 64643000;
const TIP = 150;
const FILL = 360;
const LOCK = 27000;
const initial = () => ({ranges:[],checked:0,finalized:0,version:0,failed:false});
const read = db => db.prepare("SELECT state,revision,expires FROM scan WHERE chain=57073").first();
const condition = "EXISTS (SELECT 1 FROM scan WHERE chain=57073 AND lease=? AND revision=?)";
class Fork extends Error {}

export function remaining(state) {
  return state.ranges.reduce((sum,r,i,a)=>sum+r.from-(a[i+1]?.to+1||START),0);
}

export function join(ranges,part) {
  const {from,to,parent,hash,time}=part;
  const sorted=[...ranges,{from,to,parent,hash,time}].sort((a,b)=>b.to-a.to);
  const combined=[];
  for(const range of sorted) {
    const last=combined.at(-1);
    if(!last || last.from>range.to+1)combined.push({...range});
    else {
      if (last.from!==range.to+1 || last.parent!==range.hash) throw new Fork('Replaced branch');
      last.from=range.from;
      last.parent=range.parent;
    }
  }
  return combined;
}

// Follow the tip first even after a long outage. Compact disjoint ranges as
// their gaps are filled. Each range is checked against its two neighbours.
export async function advance(old,api={head,scanRange,inspect}) {
  const top=await api.head();
  const tip=old.ranges[0];
  if(top.number<START || (tip && top.number<tip.to)) throw Error('Upstream is behind the checkpoint');
  let ranges=old.ranges, finalized=old.finalized, rows=[];
  let deferred=[...(old.deferred||[])];
  function add(chunk) {
    ranges=join(ranges,chunk);
    rows.push(...chunk.rows);
    deferred.push(...(chunk.deferred||[]));
    if(Number.isSafeInteger(chunk.finalized) && chunk.finalized>0)
      finalized=Math.max(finalized,Math.min(chunk.finalized,chunk.to));
  }
  try {
    if(tip && top.hash && tip.to===top.number && tip.hash!==top.hash)throw new Fork();
    if(!tip || top.number>tip.to) {
      const start=Math.max((tip?.to||START-1)+1,top.number-TIP+1);
      const chunk=await api.scanRange(start,top.number);
      if(top.hash && chunk.hash!==top.hash)throw Error('Head changed during read');
      add(chunk);
    }
    let lag=false;
    const next=ranges[0].from-1;
    if(next>=START) {
      const start=Math.max((ranges[1]?.to||START-1)+1,next-FILL+1);
      try { add(await api.scanRange(start,next)); }
      catch(error) {
        if(error instanceof Fork)throw error;
        // Keep the independently validated live interval and retry the gap.
        console.warn('Ink catch-up delayed',String(error.message).slice(0,100));
        lag=true;
      }
    }
    // Some factories initialize a proxy in a later transaction. Check again
    // after three minutes, including deployments found during catch-up.
    const retry=deferred.filter(r=>r.block<=top.number-180).slice(0,96);
    if(retry.length) {
      try {
        const late=await api.inspect(retry,top.number);
        rows.push(...late.rows);
        const done=new Set(retry);
        deferred=deferred.filter(r=>!done.has(r));
      } catch { lag=true; }
    }
    return {state:{...old,ranges,finalized,deferred,checked:Date.now(),failed:false,lag},rows};
  } catch(error) {
    if(!(error instanceof Fork))throw error;
    // Roll back the unfinalized tail atomically, then replay from the last
    // finalized checkpoint. Never merge a changed branch into the old one.
    const boundary=Math.max(START-1,Math.min(old.finalized,(tip?.to||START)-1));
    const kept=old.ranges.filter(r=>r.from<=boundary);
    if(kept[0]?.to>boundary) {
      const anchor=await api.scanRange(boundary,boundary);
      kept[0]={...kept[0],to:boundary,hash:anchor.hash,time:anchor.time};
    }
    return {state:{...old,deferred:[],ranges:kept,finalized:boundary,checked:0,failed:false,lag:true},rows:[],rollback:boundary};
  }
}

export async function refresh(db,api) {
  const now=Date.now(), prev=await read(db);
  const old=prev?JSON.parse(prev.state):initial();
  const cooldown=old.failed?4500:remaining(old)?1000:4000;
  if(prev && (prev.expires>now || now-old.checked<cooldown))return;
  const lease=crypto.randomUUID(), rev=prev?.revision||0;
  const claimed=prev
    ? await db.prepare("UPDATE scan SET lease=?,expires=? WHERE chain=57073 AND revision=? AND expires<=?").bind(lease,now+LOCK,rev,now).run()
    : await db.prepare("INSERT OR IGNORE INTO scan(chain,state,revision,lease,expires) VALUES(57073,?,0,?,?)").bind(JSON.stringify(old),lease,now+LOCK).run();
  if(!claimed.meta.changes)return;
  try {
    // An incomplete stream or a stale RPC replica is recoverable. Retry the
    // same checkpoint before announcing an outage. Do not hammer a rate limit.
    let progress;
    try { progress=await advance(old,api); }
    catch(error) {
      if(api || Date.now()-now>9500 || /429|rate limit/i.test(error.message)) throw error;
      await new Promise(done=>setTimeout(done,1200));
      progress=await advance(old,api);
    }
    const {state,rows,rollback}=progress;
    delete state.diagnostic;
    const writes=[];
    if(rollback!=null)writes.push(db.prepare("DELETE FROM launches WHERE height>? AND "+condition).bind(rollback,lease,rev));
    for(let i=0;i<rows.length;i+=20) {
      const part=rows.slice(i,i+20);
      writes.push(db.prepare("INSERT OR REPLACE INTO launches(address,height,record) SELECT json_extract(value,'$.address'),json_extract(value,'$.block'),value FROM json_each(?) WHERE "+condition)
        .bind(JSON.stringify(part),lease,rev));
    }
    if(writes.length)state.version=rev+1;
    // Incremental clients can append only when every change is after the prior tip.
    if(rollback!=null||rows.some(r=>r.block<=(old.ranges[0]?.to||0)))state.reset=rev+1;
    writes.push(db.prepare("UPDATE scan SET state=?,revision=revision+1,lease=NULL,expires=0 WHERE chain=57073 AND lease=? AND revision=?")
      .bind(JSON.stringify(state),lease,rev));
    await db.batch(writes);
  } catch(error) {
    console.warn('Ink scan held',String(error.message).slice(0,140));
    const {diagnostic:previousIssue,...lastGood}=old;
    const fail={diagnostic:String(error.message).slice(0,125),...lastGood,failed:true,checked:Date.now()};
    await db.prepare("UPDATE scan SET state=?,revision=revision+1,lease=NULL,expires=0 WHERE chain=57073 AND lease=? AND revision=?")
      .bind(JSON.stringify(fail),lease,rev).run();
  }
}

export async function feed(db,params) {
  const limit=1500;
  const offset=Number(params.get('offset')||0);
  if(!Number.isSafeInteger(offset)||offset<0||offset>10000000)throw Error('Invalid page');
  if(!offset && params.get('cached')!=='1')await refresh(db);
  const record=await read(db);
  const state=record?JSON.parse(record.state):initial();
  const t=state.ranges[0];
  const meta={chainId:57073,fromBlock:START,block:t?.to||0,blockHash:t?.hash||null,
    timestamp:t?.time||0,checked:state.checked,finalized:state.finalized,missing:remaining(state),
    failed:state.failed,lag:!!state.lag,version:state.version};
  if(params.get('status')==='1'|| (!offset && params.get('version')===String(state.version)))return meta;
  const after=Number(params.get('after')), version=Number(params.get('version'));
  if(!offset && Number.isSafeInteger(after) && after>=START && after<t?.to
      && Number.isSafeInteger(version) && version>0 && version>=(state.reset||0) && version<state.version){
    const {results}=await db.prepare('SELECT record FROM launches WHERE height>? ORDER BY height DESC,address DESC LIMIT ?').bind(after,limit+1).all();
    if(results.length<=limit)return {...meta,delta:true,records:results.map(r=>JSON.parse(r.record))};
  }
  const {results}=await db.prepare('SELECT record FROM launches ORDER BY height DESC,address DESC LIMIT ? OFFSET ?').bind(limit+1,offset).all();
  return {...meta,more:results.length>limit,records:results.slice(0,limit).map(r=>JSON.parse(r.record))};
}
