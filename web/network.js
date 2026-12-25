// User-initiated contract reads only. The separate launch feed uses the same-origin API.
window.InkReads = (() => {
  'use strict';
  const publishedFactories = ["0x8098eD381d8145682618Eb2de779dB0d06d4050a","0xd05462D4824a7Dc6c7a31F13D6BABe84687461ce","0xa770FDc230ac498563279D00d0519Ece7b04f109","0xBaB638339A6793f8f7183bd70F7aB02ce825C01A","0x30889B9CFd9AdCDd1aF95EBA34EFce855ED55A97"].map(a=>a.toLowerCase());
  const launchEvent = '0x26633ab9dab6121f715c8424a6748db67d0f0ef6454f2efac0cdf2571e4f3693';
  const address = a=>/^0x[0-9a-f]{40}$/i.test(a);
  const hash = v=>/^0x[0-9a-f]{64}$/i.test(v);
  const same = (a,b)=>typeof a==='string'&&typeof b==='string'&&a.toLowerCase()===b.toLowerCase();
  const block = n=>'0x'+n.toString(16);
  async function request(url, options={}){
    const cancel = new AbortController(), timer=setTimeout(()=>cancel.abort(),11000);
    try{
      const response = await fetch(url,{...options,signal:cancel.signal,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
      if(!response.ok) throw Error('Ink data provider unavailable ('+response.status+').');
      return await response.json();
    }finally{clearTimeout(timer)}
  }
  async function rpc(method,params) {
    const opts = {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})};
    for(const node of ['rpc-gel','rpc-qnd']){
      try{
        const r=await request('https://'+node+'.inkonchain.com',opts);
        if(r.error||r.result==null)throw Error('Data unavailable');
        return r.result;
      }catch(e){if(node==='rpc-qnd')throw Error('Ink could not provide this record. Retry or view the source transaction.')}
    }
  }
  async function finalized(){
    const [chain,b]=await Promise.all([rpc('eth_chainId',[]),rpc('eth_getBlockByNumber',['finalized',false])]);
    if(Number(chain)!==57073||!(Number(b.number)>0)||!hash(b.hash))throw Error('Unexpected network response.');
    return b;
  }
  function text(hex) {
    if(!/^0x[0-9a-f]+$/i.test(hex)||hex.length<66||hex.length>131074) return null;
    const b=Uint8Array.from(hex.slice(2).match(/../g),s=>parseInt(s,16));
    const n=b.length===32?32:Number(BigInt('0x'+hex.slice(66,130)));
    if(n>65535||n<1||(b.length!==32&&(n>b.length-64||BigInt(hex.slice(0,66))!==32n)))return null;
    return new TextDecoder().decode(b.length===32?b:b.slice(64,64+n)).replace(/\0/g,'')||null;
  }
  const call=(to,data,height)=>rpc('eth_call',[{to,data},height]);
  const optional=task=>task.catch(()=>null);
  async function load(a,height){
    const [name,symbol,supply,decimals,impl]=await Promise.all([
      optional(call(a,'0x06fdde03',height).then(text)),optional(call(a,'0x95d89b41',height).then(text)),
      optional(call(a,'0x18160ddd',height).then(v=>BigInt(v).toString())),
      optional(call(a,'0x313ce567',height).then(v=>Number(BigInt(v)))),
      optional(rpc('eth_getStorageAt',[a,'0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',height]).then(v=>hash(v)?(BigInt(v)===0n?'Empty':'0x'+v.slice(-40)):null))
    ]);
    if(name===null&&symbol===null&&supply===null)throw Error('Token data unavailable for this block. The provider may lack historical records.');
    return {name,symbol,supply,decimals,impl};
  }
  async function compare(record){
    const {address:a,block:n}=record;
    if(!address(a)||!Number.isSafeInteger(n))throw Error('Invalid record.');
    const latest=await finalized();
    if(Number(latest.number)<n)throw Error('This launch is awaiting finality.');
    const [a0,a1]=await Promise.all([load(a,block(n)),load(a,latest.number)]);
    return {start:n,end:Number(latest.number),first:a0,now:a1,checkedAt:new Date(+latest.timestamp*1000).toISOString()};
  }
  async function lookup(a) {
    if(!address(a))throw Error('Enter a complete Ink address.');
    const [x,head]=await Promise.all([request('https://explorer.inkonchain.com/api/v2/addresses/'+a),finalized()]);
    const tx=x.creation_transaction_hash||x.creation_tx_hash;
    if(!x.is_contract||!hash(tx)||!address(x.hash)||!same(a,x.hash))throw Error('No creation transaction found for this address on Ink.');
    const [r,token]=await Promise.all([rpc('eth_getTransactionReceipt',[tx]),load(a,head.number)]);
    if(!same(r.transactionHash,tx)||!address(r.from)||Number(r.status)!==1||Number(head.number)<Number(r.blockNumber))throw Error('A finalized launch record is not available yet.');
    const b=await rpc('eth_getBlockByNumber',[r.blockNumber,false]);
    if(!same(b.hash,r.blockHash))throw Error('Block mismatch. Try again later.');
    const event=r.logs.find(l=>publishedFactories.includes(l.address.toLowerCase())&&same(l.topics[0],launchEvent)&&same('0x'+l.topics[2]?.slice(-40),a));
    const direct=same(r.contractAddress,a);
    const factory=event?.address||(direct?null:address(x.creator_address_hash)?x.creator_address_hash:null);
    const creator=event?'0x'+event.topics[3].slice(-40):r.from;
    if(!address(creator))throw Error('Creator field unavailable.');
    return {address:x.hash,tx,name:token.name||'Unnamed token',symbol:token.symbol||'—',sender:r.from,block:Number(b.number),
      protocol:event?'Hookit v3':direct?'Direct deployment':'Factory deployment',launchId:event?Number(event.topics[1]):null,
      creator,creatorRole:event?'Launch creator':direct?'Deployer':'Transaction sender',factory,launchedAt:new Date(+b.timestamp*1000).toISOString(),online:true};
  }
  return {lookup,compare};
})();
