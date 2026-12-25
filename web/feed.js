// One read-only feed for all visitors. No user search terms, saved addresses or wallet data are sent.
window.followInk = function followInk(onData) {
  'use strict';
  const status=document.querySelector('#feed-status'), block=document.querySelector('#tip'),
    older=document.querySelector('#load-history');
  let held=[],first=true,version=-1, running=false, info=null, timer=0, errors=0, pages=1, lastState='';
  const fmt=n=>n.toLocaleString('en-US');
  const goodAddress=a=>typeof a==='string' && /^0x[a-f0-9]{40}$/i.test(a);
  const goodHash=h=>typeof h==='string' && /^0x[a-f0-9]{64}$/i.test(h);
  function valid(r){
    return r?.live===true && [r.sender,r.creator,r.address].every(goodAddress) &&
      (!r.factory||goodAddress(r.factory)) && (!r.hook||(goodAddress(r.hook)&&Number.isInteger(r.marketCount))) &&
      goodHash(r.tx) && goodHash(r.blockHash) && Number.isSafeInteger(r.block) &&
      ['Direct deployment','Factory deployment','Hookit v3'].includes(r.protocol) &&
      typeof r.name==='string' && typeof r.symbol==='string' && Number.isFinite(Date.parse(r.launchedAt));
  }
  function paint(){
    const age=info?.timestamp?Date.now()/1000-info.timestamp:Infinity;
    const state=errors||info?.failed?(age<35&&info?.block?'Retrying':'Offline'):!info?.block?'Connecting':age>35||age< -30?'Delayed':info.missing||info.lag?'Catching up':'Live';
    if(lastState!==state){status.textContent=state; status.dataset.state=state; lastState=state;}
    const text=info?.block?'Block '+fmt(info.block):state==='Offline'?'Retrying automatically':'Checking Ink';
    if(block.textContent!==text)block.textContent=text;
    const seen=info?.block?new Date(info.timestamp*1000).toUTCString():'Waiting for a current block';
    block.title=seen+(info?.missing?' · '+fmt(info.missing)+' earlier blocks pending':'');
  }
  async function read(path){
    const abort=new AbortController(), timeout=setTimeout(()=>abort.abort(),30000);
    try{
      const r=await fetch('/api/live'+path,{cache:'no-store',signal:abort.signal,credentials:'same-origin'});
      if(!r.ok)throw Error('Feed unavailable');
      const m=await r.json();
      if(m.chainId!==57073 || !Number.isSafeInteger(m.version)||!Number.isSafeInteger(m.block)||
        (m.block&&(!Number.isSafeInteger(m.timestamp)||!goodHash(m.blockHash))))throw Error('Unexpected response');
      return m;
    } finally{clearTimeout(timeout)}
  }
  function later(ms){clearTimeout(timer);if(!document.hidden)timer=setTimeout(update,ms)}
  async function update(){
    if(document.hidden||running)return;
    running=true;older.disabled=true;
    const initial=first;
    try{
      const cached=first;
      first=false;
      const m=await read(cached?'?cached=1':'?version='+version+'&after='+(info?.block||0));
      if(m.records){
        let list=m.records, more=m.more;
        if(m.delta){
          list=Array.from(new Map([...list,...held].map(r=>[r.address,r])).values());
          more=!older.hidden||list.length>1500*pages;
          list=list.slice(0,1500*pages);
        }
        for(let i=1;!m.delta && i<pages && more;i++) {
          const extra=await read('?offset='+list.length);
          if(extra.version!==m.version)throw Error('Index changed while paging');
          list=list.concat(extra.records);more=extra.more;
        }
        if(!list.every(valid))throw Error('Malformed launch data');
        if(m.block){onData(m,list);held=list; version=m.version;older.hidden=!more;}
      }else if(m.block){onData(m,null)}
      info=m;errors=m.failed?errors+1:0;
    } catch {errors++}
    finally{
      running=false; older.disabled=false;paint();
      later(initial?60:errors?Math.min(22000,2500*2**Math.min(errors,4)):info?.missing||!info?.block?1600:5000);
    }
  }
  older.onclick=()=>{if(!running){pages++;version=-1;update()}};
  window.addEventListener('online',()=>{errors=0;update()});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else{paint();update()}});
  setInterval(paint,5000);
  update();
};
