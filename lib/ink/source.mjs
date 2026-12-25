import { probe } from './tokens.mjs';

const PORTAL = "https://portal.sqd.dev/datasets/ink-mainnet";
const RPC = ['https://rpc-gel.inkonchain.com','https://rpc-qnd.inkonchain.com'];
const event = '0x26633ab9dab6121f715c8424a6748db67d0f0ef6454f2efac0cdf2571e4f3693';
const factories = new Set([
  '0x8098ed381d8145682618eb2de779db0d06d4050a','0xd05462d4824a7dc6c7a31f13d6babe84687461ce',
  '0xa770fdc230ac498563279d00d0519ece7b04f109','0xbab638339a6793f8f7183bd70f7ab02ce825c01a',
  '0x30889b9cfd9adcdd1af95eba34efce855ed55a97'
]);
const hash = x => /^0x[a-f0-9]{64}$/.test(x);
const address = x => /^0x[a-f0-9]{40}$/.test(x);
const assert = (value, reason) => { if(!value) throw Error(reason); };
const hex = n => '0x'+n.toString(16);

async function query(url, body, plain=false) {
  const opts=body ? { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body)} : {};
  const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),7500);
  try {
    const response=await fetch(url,{...opts,redirect:'manual',signal:ctrl.signal});
    if(!response.ok) throw Error(new URL(url).hostname+' HTTP '+response.status);
    return plain ? {text:await response.text(),finalized:Number(response.headers.get('x-sqd-finalized-head-number'))}
                 : await response.json();
  } finally { clearTimeout(timer); }
}

const limited = e => e?.code===-32005 || e?.code===-32007 || /request limit|rate limit|too many requests/i.test(e?.message||'');

export async function rpc(method,params) {
  let answered;
  for (const [i,url] of RPC.entries()) {
    try {
      const out=await query(url,{jsonrpc:'2.0',method,params,id:1});
      if(out.error || out.result==null || out.id!==1) {
        const err=new Error(String(out.error?.message||'Missing RPC result').slice(0,120));
        err.code=out.error?.code;
        err.answered=!!out.error && !limited(out.error);
        throw err;
      }
      return out.result;
    } catch(error) {
      if(error.code===3) throw error;
      if(error.answered) answered??=error;
      // When the last provider is unreachable or rate limited, keep the RPC
      // error an earlier provider returned so callers can still act on it.
      if(i===RPC.length-1) throw error.answered ? error : answered||error;
    }
  }
}

export async function head() {
  const [top,chain]=await Promise.all([query(PORTAL+'/head'),rpc('eth_chainId',[])]);
  assert(Number(chain)===57073 && hash(top.hash) && Number.isSafeInteger(top.number),'Incorrect Ink network or head');
  // Head and stream can be served by different replicas. Give the stream
  // and the independent RPC time to agree. scanRange pins the resulting hash.
  return {number:top.number-2,hash:null};
}

function hookit(logs,index,token) {
  const log=logs.find(l=>l.transactionIndex===index && factories.has(l.address) &&
    l.topics?.[0]===event && l.topics.length===4 && l.topics.every(hash) && '0x'+l.topics[2].slice(-40)===token);
  if(!log)return null;
  assert(/^0x[0-9a-f]{320}$/.test(log.data),'Unexpected Hookit event layout');
  const [pool,hook,id,markets,config]=log.data.slice(2).match(/.{64}/g);
  const launch=BigInt(log.topics[1]);
  return {protocol:'Hookit v3',creator:'0x'+log.topics[3].slice(-40),creatorRole:'Launch creator',factory:log.address,
    launchId:launch<=Number.MAX_SAFE_INTEGER?Number(launch):launch.toString(),
    hook:'0x'+hook.slice(-40),poolId:'0x'+pool,hookId:Number('0x'+id),marketCount:Number('0x'+markets),configHash:'0x'+config};
}

// Never advance on a truncated response, missing transaction or inconsistent branch.
export function decode(text,from,to) {
  const blocks=text.trim().split(/\r?\n/).map(line=>JSON.parse(line));
  assert(blocks.length===to-from+1,'Incomplete block interval');
  const candidates=new Map();
  for(const [i,b] of blocks.entries()) {
    const h=b.header;
    assert(h.number===from+i && hash(h.hash) && hash(h.parentHash) && (!i || h.parentHash===blocks[i-1].header.hash)
      && Number.isSafeInteger(h.timestamp) && h.timestamp>0,'Non-contiguous Ink blocks');
    for (const t of b.traces || []) {
      if(t.error || t.type!=='create' || !t.result?.address)continue;
      const a=t.result.address;
      const tx=b.transactions?.find(x=>x.transactionIndex===t.transactionIndex);
      assert(tx && hash(tx.hash) && address(tx.from) && address(a) && address(t.action.from),'Incomplete creation trace');
      if(tx.status===0)continue;
      assert(tx.status===1,'Missing receipt status');
      const direct=tx.to==null && t.traceAddress?.length===0;
      const info=hookit(b.logs||[],tx.transactionIndex,a);
      candidates.set(a,{address:a,block:h.number,blockHash:h.hash,tx:tx.hash,sender:tx.from,
        transactionIndex:tx.transactionIndex,launchedAt:new Date(h.timestamp*1000).toISOString(),
        ...(info||{protocol:direct?'Direct deployment':'Factory deployment',factory:direct?null:t.action.from,
          creator:tx.from,creatorRole:direct?'Deployer':'Transaction sender',launchId:null})});
    }
  }
  return {first:blocks[0].header,last:blocks.at(-1).header,candidates};
}

export async function scanRange(from,to) {
  const params={type:'evm',fromBlock:from,toBlock:to,includeAllBlocks:true,
    fields:{block:{number:true,timestamp:true,hash:true,parentHash:true},
      transaction:{hash:true,transactionIndex:true,from:true,to:true,status:true},
      trace:{type:true,transactionIndex:true,traceAddress:true,error:true,createFrom:true,createResultAddress:true},
      log:{address:true,transactionIndex:true,data:true,topics:true}},
    traces:[{type:['create'],transaction:true}],logs:[{address:[...factories],topic0:[event]}]};
  const [{text,finalized},block]=await Promise.all([query(PORTAL+'/stream',params,true),
    rpc('eth_getBlockByNumber',[hex(to),false])]);
  const {first,last,candidates}=decode(text,from,to);
  assert(Number(block.number)===to && block.hash===last.hash && Number(block.timestamp)===last.timestamp,'Ink providers disagree');
  const {rows,deferred}=await inspect([...candidates.values()],to);
  return {from,to,parent:first.parentHash,hash:last.hash,time:last.timestamp,finalized,rows,deferred};
}

export async function inspect(records,height) {
  const tokens=await probe(records.map(r=>r.address),height,rpc);
  const rows=[],deferred=[];
  for(const r of records) {
    const token=tokens.get(r.address);
    if(!token) { deferred.push(r);continue; }
    rows.push({...r,name:token.name,symbol:token.symbol,decimals:token.decimals,
      observedSupply:token.supply,observedAtBlock:height,live:true});
  }
  return {rows,deferred};
}
