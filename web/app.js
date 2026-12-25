(() => {
'use strict';
const $ = s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const paths={
 search:'<circle cx="10.8" cy="10.8" r="7.5"/><path d="m16.4 16.4 5 5"/>',x:'<path d="M6 6l12 12M6 18 18 6"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v1"/>',
 down:'<path d="m6 9 6 6 6-6"/>',menu:'<path d="M3 8h18M3 16h18"/>',pause:'<path stroke-width="3.2" d="M8 5v14m8-14v14"/>',
 play:'<path d="m7 4 12 8-12 8z" fill="currentColor"/>',
 compare:'<rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="16" rx="2"/>',
 filters:'<path d="M3 7h5m5 0h8M3 17h9m5 0h4"/><circle cx="10.5" cy="7" r="2.5"/><circle cx="14.5" cy="17" r="2.5"/>',
 database:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
 star:'<path d="M6 4a1.5 1.5 0 0 1 1.5-1.5h9A1.5 1.5 0 0 1 18 4v17l-6-4-6 4z"/>',
 copy:'<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8c0 1 .5 2 2 2"/>',
 check:'<path d="m4 13 5 5L20 6"/>',spark:'<path d="m12 2 2.7 7.3L22 12l-7.3 2.7L12 22l-2.7-7.3L2 12l7.3-2.7Z"/>',
 link:'<path d="m10 14 4-4M8 11l-3 3a4 4 0 0 0 5.6 5.6l3-3M16 13l3-3a4 4 0 1 0-5.6-5.6l-3 3"/>',
 refresh:'<path d="M21 4v6h-6M3 20v-6h6M4 9a8.5 8.5 0 0 1 15-3l2 4M3 14l2 4a8.5 8.5 0 0 0 15-3"/>'
};
const ico=k=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+paths[k]+'</svg>';
$$('[data-icon]').forEach(i=>i.outerHTML=ico(i.dataset.icon));
const esc=s=>String(s??'').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const cut=(s,n=50)=>{const a=Array.from(String(s??''));return esc(a.length>n?a.slice(0,n-1).join('')+'…':a.join(''))};
const short=s=>s.slice(0,6)+'…'+s.slice(-4);
const fmt=n=>n.toLocaleString('en-US'), lower=x=>String(x||'').toLowerCase();
const stamp=t=>new Date(t).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const clock=t=>new Date(t).toISOString().slice(11,16)+' UTC';
const search=$('#search'), dialog=$('#dialog'), body=$('#d-body');
const index=window.INK_INDEX, rows=[...index.records], storage='inksift.launches.v1';
const one=a=>rows.find(r=>lower(r.address)===lower(a));
let meta=null, fresh=new Set(), groups=new Map();
function regroup(){
 groups=new Map();
 for(const r of rows){
  const key=lower(r.symbol);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(r)
 }
}
const siblings=r=>r.symbol==='—'?[r]:(groups.get(lower(r.symbol))||[r]);
const rawAddress=s=>/^0x[a-f0-9]{40}$/i.test(s);
const link=(path,t)=>'<a href="https://explorer.inkonchain.com/'+esc(path)+'" target="_blank" rel="noopener noreferrer" class="text-link">'+t+'</a>';
const area=(t,s)=>'<div class="area"><h3>'+t+'</h3>'+s+'</div>';
const fields=entries=>'<dl>'+entries.map(([a,b])=>'<div><dt>'+a+'</dt><dd>'+b+'</dd></div>').join('')+'</dl>';
const copy=(s,title)=>'<button data-act="copy" class="icon copy" data-copy="'+esc(s)+'" title="Copy '+title+'" aria-label="Copy '+title+'">'+ico('copy')+'</button>';
const tag=r=>'<span class="tag'+(r.protocol==='Hookit v3'?'':' neutral')+'">'+(r.protocol==='Direct deployment'?'Direct':r.protocol==='Factory deployment'?'Factory':esc(r.protocol))+'</span>';
// Decorative address patterns shared with the film. Always compare the full address.
function glyph(r){
 let seed=parseInt(r.address.slice(2,6),16)&32767;
 if(seed.toString(2).replace(/0/g,'').length<4)seed^=0x11ca;
 let cells='';
 for(let y=0;y<5;y++)for(let x=0;x<5;x++){
  if((seed>>(y*3+Math.min(x,4-x)))&1)cells+='<rect x="'+(x*5)+'" y="'+(y*5)+'" width="4" height="4" rx=".8"/>';
 }
 return '<span aria-hidden="true" class="glyph t'+(parseInt(r.address.slice(-3),16)%6)+'"><svg viewBox="0 0 24 24">'+cells+'</svg></span>';
}
let dbAvailable=true,saved=new Set(),page=1,screen='home',selected=[],comparing=false,timer,filtered=[],active,run=0;
let latest=new Map();
const pageSize=10;
function toast(text) {clearTimeout(timer);$('#toast').textContent=text;$('#toast').classList.add('on');timer=setTimeout(()=>$('#toast').classList.remove('on'),2700)}
function restore(){
 try{
  const d=JSON.parse(localStorage.getItem(storage)||'[]');
  for(const item of d){
    if(typeof item==='string'&&one(item))saved.add(lower(item));
    else if((item?.online||item?.live)&&rawAddress(item.address)&&rawAddress(item.creator)&&rawAddress(item.sender)&&/^0x[0-9a-f]{64}$/i.test(item.tx)&&typeof item.name==='string'&&typeof item.symbol==='string'&&Number.isSafeInteger(item.block)&&!isNaN(Date.parse(item.launchedAt))){
      if(!one(item.address)){
       const {address,creator,sender,tx,block,name,symbol,launchedAt,protocol,launchId,factory}=item;
       if(!['Hookit v3','Direct deployment','Factory deployment'].includes(protocol))continue;
       rows.unshift({address,creator,sender,tx,block,name,symbol,launchedAt,protocol,online:true,
         launchId:Number.isSafeInteger(launchId)?launchId:null,factory:rawAddress(factory)?factory:null,
         creatorRole:protocol==='Hookit v3'?'Launch creator':protocol==='Direct deployment'?'Deployer':'Transaction sender'});
      }
      saved.add(lower(item.address))
    }
  }
 }catch{dbAvailable=false}
}
function save(a){
 const key=lower(a);
 if(saved.has(key))saved.delete(key);else saved.add(key);
 try{localStorage.setItem(storage,JSON.stringify([...saved].map(x=>(one(x)?.online||one(x)?.live)?one(x):x)))}catch{dbAvailable=false}
 toast(!dbAvailable?'Storage unavailable. Changes apply to this tab only.':saved.has(key)?'Saved to your local watchlist':'Removed from watchlist');
 const el=document.activeElement,ref=el?.dataset.address;
 render();
 if(dialog.open&&active)$('#record-save').outerHTML=bookmark(active,true);
 if(ref)(dialog.open?$('#record-save'):$('[data-act="save"][data-address="'+ref+'"]'))?.focus({preventScroll:true});
}
function bookmark(r,full=false) {
 const yes=saved.has(lower(r.address)),text=yes?'Remove from watchlist':'Save to watchlist';
 return '<button '+(full?'id="record-save"':'')+' aria-pressed="'+yes+'" class="star '+(full?'secondary':'icon')+'" title="'+text+'" aria-label="'+text+' · '+cut(r.symbol,20)+'" data-act="save" data-address="'+r.address+'">'+ico('star')+(full?(yes?'Saved':'Save'):'')+'</button>'
}
function query(){let s=search.value.trim().replace(/^\$/,'');const m=s.match(/^https?:\/\/(?:explorer\.inkonchain\.com\/(?:address|token)|www\.hookit\.fun\/token|hookit\.fun\/token|dexscreener\.com\/ink)\/(0x[a-f\d]{40}(?:[a-f\d]{24})?)(?:[\/?#].*)?$/i);return lower(m?m[1]:s)}
function filters(){return $('#protocol').value||$('#repeated').checked||$('#order').value!=='new'}
function resetFilters(){$('#protocol').value='';$('#order').value='new';$('#repeated').checked=false}
function clearComparison(){selected=[];comparing=false}
function table(r){
 const yes=selected.includes(r.address),n=siblings(r).length;
 return '<div class="row'+(fresh.has(r.address)?' arriving':'')+(yes?' selected':'')+'" data-id="'+r.address+'"><div class="token">'+(comparing?'<input type="checkbox" data-act="select" data-address="'+r.address+'" aria-label="Select '+cut(r.name,22)+'" '+(yes?'checked':'')+'>':glyph(r))+
 '<button data-act="details" data-address="'+r.address+'"><strong>'+cut(r.name,80)+'</strong><small>'+cut(r.symbol,45)+'</small></button></div>'+
 '<div class="addr">'+short(r.address)+copy(r.address,'contract address')+'</div><div class="origin">'+tag(r)+'</div>'+
 '<div class="cluster">'+(n>1?'<button class="similar" data-act="siblings" data-address="'+r.address+'">'+n+' contracts</button>':'<span>1 contract</span>')+'</div>'+
 '<div class="date">'+stamp(r.launchedAt)+'<small>'+clock(r.launchedAt)+'</small></div>'+bookmark(r)+'</div>'
}
const caseAddresses=['0x840C8Cd23693d85F660EeE8cD70e1a43d30a4Ba8','0xf828e4b6748b9ae6682A7ebB894F2659eeCC7318'];
function render(){
 regroup();
 const q=query(),watch=screen==='watchlist',p=$('#protocol').value,f=$('#repeated').checked,o=$('#order').value;
 $('#saved-total').textContent=saved.size;
 filtered=rows.filter(r=>(!watch||saved.has(lower(r.address)))&&(!p||r.protocol===p)&&(!f||siblings(r).length>1)&&
 (!q||[r.symbol,r.name,r.address,r.creator,r.tx,r.poolId].some(x=>lower(x).includes(q))));
 if(q&&rows.filter(x=>lower(x.symbol)===q).length>1)filtered=filtered.filter(x=>lower(x.symbol)===q);
 const rank=r=>[r.address,r.symbol,r.creator,r.name,r.tx,r.poolId].some(x=>lower(x)===q)?0:1;
 filtered.sort((a,b)=>(q?rank(a)-rank(b):0)||(o==='az'?a.name.localeCompare(b.name):o==='old'?a.block-b.block:b.block-a.block || (b.transactionIndex||0)-(a.transactionIndex||0)));
 $('#list-title').textContent=watch?'Watchlist':q?'Search results':'Launch explorer';
 $('#private').hidden=!watch;
 $('#feed').hidden=watch;
 $('#index-meta').textContent=watch?'Saved in this browser. No sign-in or wallet required.':q?filtered.length+' matching record'+(filtered.length===1?'':'s')+' in this index':!meta?'Archive · '+stamp(index.asOf):fmt(filtered.length)+' contract'+(filtered.length===1?'':'s')+(filters()?' shown':' indexed');
 $('.clear').hidden=!search.value;
 $('#compare').setAttribute('aria-pressed',String(comparing));
 $('#compare').innerHTML=ico('compare')+(comparing?'Cancel':'Compare');
 $('#more-filters').innerHTML=ico('filters')+'Filters'+(filters()?' •':'');
 $('#selection').hidden=!comparing;
 $('#selection').innerHTML='<span>Select 2 or 3 contracts · '+selected.length+' selected</span><button class="primary" data-act="open-compare" '+(selected.length<2?'disabled':'')+'>View comparison</button>';
 const matches=filtered.filter(x=>lower(x.symbol)===q);
 $('#quick').innerHTML=(q?'<button class="plain" data-act="clear">Clear search '+ico('x')+'</button>':'')+(matches.length>=2&&!comparing?'<button class="plain" data-act="same-compare">'+ico('compare')+' '+(matches.length>3?'Choose up to 3 ':'Compare '+matches.length+' ')+cut(matches[0].symbol,20)+' contracts</button>':'')+(filters()?'<button class="plain" data-act="reset-filters">Reset filters</button>':'');
 if(!comparing&&q==='inku'&&caseAddresses.every(a=>filtered.some(x=>same(x.address,a))))$('#quick').insertAdjacentHTML('beforeend','<button class="plain match-case" data-act="example-pair">'+ico('compare')+' Compare the two Ink Inu launches</button>');
 const pages=Math.max(1,Math.ceil(filtered.length/pageSize));
 page=Math.max(1,Math.min(page,pages));
 const first=(page-1)*pageSize;
 const empty=watch&&!saved.size&&!q;
 const more=!watch&&rawAddress(q)&&!one(q);
 $('#data').innerHTML=filtered.length?'<div class="row labels"><span>Token</span><span>Contract</span><span>Origin</span><span>Same ticker</span><span>Launched</span><span>Save</span></div>'+filtered.slice(first,first+pageSize).map(table).join(''):
 '<div class="empty">'+ico(empty?'star':'search')+'<h3>'+(empty?'Your watchlist is empty':'No matching contracts')+'</h3><p>'+(empty?'Save a token from the explorer to keep its original launch handy.':more?'This address is outside the local index. An online lookup sends it to Ink’s public explorer and RPC services.':'Try another ticker, a token name or a full contract address. The local index covers a limited launch window.')+'</p><button class="secondary" data-act="'+(more?'online':empty?'browse':'start-over')+'">'+(more?'Look up on Ink':empty?'Explore launches':'Reset search')+'</button><div class="status-note" id="look-feedback" role="status"></div></div>';
 let range=[1,page-1,page,page+1,pages].filter((x,i,a)=>x>=1&&x<=pages&&a.indexOf(x)===i);
 $('#pager').innerHTML=!filtered.length?'':'<span>'+(first+1)+'–'+Math.min(first+pageSize,filtered.length)+' of '+filtered.length+'</span>'+(pages>1?'<div class="page-nums"><button class="icon" data-act="page" data-n="'+(page-1)+'" '+(page===1?'disabled':'')+' aria-label="Previous page">‹</button>'+range.map((n,i)=>(i&&n-range[i-1]>1?'<span>…</span>':'')+'<button data-act="page" data-n="'+n+'" '+(n===page?'aria-current="page"':'')+'>'+n+'</button>').join('')+'<button class="icon" data-act="page" data-n="'+(page+1)+'" '+(page===pages?'disabled':'')+' aria-label="Next page">›</button></div>':'');
 $('#coverage').textContent=meta?'Ink contract creations · Includes the 225-contract archive.':'Historical snapshot of 225 contracts. See sources for coverage.';
}
function showList(){const h=$('#list-title');h.focus({preventScroll:true});$('#directory').scrollIntoView({block:'start'})}
function setSearch(s){search.value=s;page=1;clearComparison();resetFilters();render();showList()}
function menu(on){$('nav').classList.toggle('open',on);$('.menu').setAttribute('aria-expanded',String(on));$('.menu').innerHTML=ico(on?'x':'menu')}
function route(){
 $('#filter-row').hidden=true;$('#more-filters').setAttribute('aria-expanded','false');
 screen=location.hash==='#watchlist'?'watchlist':'home';
 if(location.hash&&location.hash!=='#'+screen)history.replaceState(null,'','#'+screen);
 if(dialog.open)dialog.close();menu(false);clearComparison();resetFilters();page=1;search.value='';
 $('#hero').hidden=screen!=='home';
 $('#search-help').hidden=screen!=='home';
 $(screen==='watchlist'?'#watch-search':'#search-anchor').append($('#searchbox'));
 $$('nav a').forEach(x=>{if(x.hash==='#'+screen)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current')});
 if(screen==='home')startArt();
 render();window.scrollTo({top:0,behavior:'instant'});
}
function openDialog(label,html,mode=''){
 ++run;active=null;dialog.className=mode;$('#d-label').textContent=label;body.innerHTML=html;
 if(!dialog.open)dialog.showModal();
 dialog.scrollTop=0;dialog.querySelector('[autofocus]').focus({preventScroll:true});
}
const ext=(url,title)=>'<a class="text-link" target="_blank" rel="noreferrer noopener" href="'+url+'">'+title+'</a>';
function info(k){
 const content={
 guide:['How it works','Follow a token from launch.',
   area('Start with a ticker or address','<p>Try INKU. Five contracts in the original snapshot share that ticker. Two have names that differ by a single capital letter. Select up to three contracts to compare their full addresses, launch blocks and creator records.</p>')+
   area('Trace the original transaction','<p>Open a record and follow the launch transaction on Ink. Hookit records a creator address in the launch event. For other factory launches we show the transaction sender, which can be a service. An address alone cannot tell you who controls it.</p>')+
   area('Check what changed','<p>Compare the name, ticker, supply, decimals and proxy implementation slot at launch and at the latest finalized block. Changes that were reversed between those blocks may be invisible.</p>')+
   area('Keep the record','<p>Save a contract to your local watchlist or choose Download record to export its original transaction, launch details and any comparison you ran as JSON.</p>')+
   '<button class="primary" data-act="try-launches">Explore INKU</button>'],
 network:['Ink Mainnet','Data sources',
  area('New contracts on Ink','<p>InkSift follows direct and factory deployments using SQD creation traces. It checks each batch against Ink RPC and reads supply, balance and allowance to identify ERC-20 contracts. A mint of an existing token does not create a new listing.</p>'+
  (meta?fields([['Latest block',link('block/'+meta.block,fmt(meta.block))],['Block time',stamp(meta.timestamp*1000)+' · '+clock(meta.timestamp*1000)],['Tracking from',fmt(meta.fromBlock)],['Earlier blocks pending',fmt(meta.missing)],['Finalized through',meta.finalized?fmt(meta.finalized):'Pending']]):'<p>Waiting for the launch feed. The historical snapshot remains searchable.</p>')+
  '<p>Checks repeat about five seconds after each response while this tab is open. Recent blocks can change. If the feed falls behind, InkSift checks missed blocks when it reconnects. Tokens with custom interfaces or delayed setup can be missed. A deployment does not imply trading has started.</p>')+
  area('Historical snapshot','<p>The separate archive covers 223 Hookit v3 launches and two other INKU contracts. It does not cover the period between this snapshot and the start of live tracking.</p>'+
  fields([['Network','Ink · 57073'],['Block range',fmt(index.fromBlock)+' – '+fmt(index.toBlock)],['Through',stamp(index.asOf)+' · '+clock(index.asOf)],['Indexed contracts',index.records.length],['Metadata files checked','10 of '+index.records.length]]))+
  area('What we checked','<p>Each record links to an Ink transaction. For 10 launch metadata files, the content matched its IPFS identifier. Those links are supplied by token creators. We do not verify domain or account ownership.</p><p>On request, lookups use public providers. Provider responses are not independently verified against a state root. New online results remain separate from the downloaded snapshot.</p>')+
  '<div class="tool-row">'+ext('https://docs.sqd.dev/en/data/evm/ink-mainnet','SQD traces')+ext('https://www.hookit.fun/docs','Hookit docs')+ext('https://docs.inkonchain.com/general/network-information','Ink endpoints')+link('block/'+index.toBlock,'Snapshot block')+'</div><a class="secondary" href="lib/inksift-archive.zip" download>Download data &amp; replay files</a>'],
 privacy:['On this device','Your watchlist stays local.',
 '<p>Your browser downloads new launches from InkSift automatically. Searches run on the records in this browser. The feed never sends search terms or watchlist entries. InkSift has no account, wallet connection or app analytics. Your watchlist is saved in this browser’s local storage. Other users of this browser profile may see it.</p>'+
 area('When you go online','<p>Look up on Ink sends an address to Ink’s explorer and public RPC services. Check for changes reads contract fields at two blocks using those RPC services. Providers may see your IP address and requests. External links open other sites.</p>')+
 '<button class="secondary" data-act="clear-saved">Clear local watchlist</button>']
 }[k];
 openDialog(content[0],'<h2 id="dialog-title">'+content[1]+'</h2>'+content[2])
}
const addrLine=(a,label)=>'<span class="key">'+link('address/'+a,esc(a))+copy(a,label)+'</span>';
function metadata(r){
 const lines=[['Website',r.website],['X',r.twitter],['Telegram',r.telegram]].filter(x=>x[1]).map(([k,v])=>[k,'<span class="mono">'+esc(v)+'</span>']);
 return (r.cid?fields([['IPFS identifier','<span class="key">'+esc(r.cid)+copy(r.cid,'content ID')+'</span>'],...lines]):'')+
 '<p>'+(r.metadataChecked?(lines.length?'These details were supplied at launch. Anyone can submit a link. Matching it does not prove ownership.':'The checked file supplied no recognized links.'):'No checked launch links available. This does not mean there are no official links.')+'</p>'+
 (lines.length?'<form class="link-check" id="link-check"><label for="check-link">Compare a website or social URL</label><div class="pair"><input type="url" placeholder="https://…" id="check-link" required maxlength="2048"><button class="secondary">Check</button></div><div id="link-result" role="status"></div></form>':'')
}
function detail(r){
 if(!r)return;
 const count=siblings(r).length;
 openDialog('Ink · '+(r.live?'Indexed launch':r.online?'Online lookup':'Launch record'),
 '<div class="launch-title">'+glyph(r)+'<div><h2 id="dialog-title">'+cut(r.name,80)+'</h2><span>'+cut(r.symbol,40)+'</span></div>'+bookmark(r,true)+'</div>'+
 '<div class="contract"><span>Contract on Ink</span>'+addrLine(r.address,'contract')+'</div>'+
 (count>1?'<button class="match" data-act="related">'+ico('compare')+count+' contracts share this ticker. View matches.</button>':'')+
 fields([['Origin',tag(r)+(r.launchId!=null?' #'+esc(r.launchId):'')],['Launched',stamp(r.launchedAt)+' · '+clock(r.launchedAt)],['Block',link('block/'+r.block,fmt(r.block))],[esc(r.creatorRole),addrLine(r.creator,'creator address')],...(r.sender&&!same(r.creator,r.sender)?[['Transaction sender',addrLine(r.sender,'sender')]]:[]),...(r.factory?[['Factory',addrLine(r.factory,'factory')]]:[]),['Transaction','<span class="key">'+link('tx/'+r.tx,'View launch on Ink')+copy(r.tx,'transaction hash')+'</span>']])+
 (r.live?'<p class="small">'+(r.block>(meta?.finalized||0)?'Awaiting finality. This block can still change.':'Finalized on Ink.')+' Supply observed at '+link('block/'+r.observedAtBlock,'block '+fmt(r.observedAtBlock))+': '+esc(decimal(r.observedSupply,r.decimals))+' '+cut(r.symbol,24)+'.</p>':'')+
 '<section class="online"><h3>What changed since launch?</h3><p>Compare name, ticker, supply and the proxy implementation slot with the latest finalized block. Ink’s public RPC receives the contract address.</p><button class="primary" data-act="read">'+ico('refresh')+' Check for changes</button><div id="change-result" role="status"></div></section>'+
 area('Submitted links',metadata(r))+
 (r.hook?'<details><summary>Hookit launch data</summary>'+fields([['Hook',addrLine(r.hook,'hook')],['Market count',r.marketCount],['Pool ID','<span class="mono">'+esc(r.poolId)+'</span>'],['Config hash','<span class="mono">'+esc(r.configHash)+'</span>']])+'</details>':'')+
 '<p class="small">These records describe a deployment. They do not establish ownership, project safety or trading conditions.</p>'+
 '<button class="secondary" data-act="export">Download record</button>');
 active=r;
 if(latest.has(r.address))changes(latest.get(r.address));
}
const same=(a,b)=>lower(a)===lower(b);
function decimal(value,d){
 if(!Number.isInteger(d)||d>77||d<0)return value+' base units';
 const s=value.padStart(d+1,'0'),fraction=d?s.slice(-d).replace(/0+$/,''):'';
 return BigInt(d?s.slice(0,-d):s).toLocaleString('en-US')+(fraction?'.'+fraction:'')
}
function changes(data){
 const {first,now,start,end}=data;
 let n=0,c=0;
 const out=[['name','Name'],['symbol','Ticker'],['supply','Total supply'],['decimals','Decimals'],['impl','EIP-1967 slot']].map(([k,label])=>{
  const display=x=>k==='supply'?decimal(x[k],x.decimals):cut(x[k],100);
  if(first[k]===null||now[k]===null)return [label,'Unavailable'];
  n++;
  if(first[k]===now[k]&&(k!=='supply'||first.decimals===now.decimals))return [label,display(now)+' <small>Unchanged</small>'];
  c++;return [label,'<s>'+display(first)+'</s><br><strong>'+display(now)+'</strong>']
 });
 const h=$('#change-result');
 h.innerHTML='<h4>'+c+(c===1?' difference':' differences')+' across '+n+' comparable fields</h4><p>'+link('block/'+start,fmt(start))+' vs. '+link('block/'+end,fmt(end))+' · '+stamp(data.checkedAt)+' · '+clock(data.checkedAt)+'</p>'+fields(out)+'<p>Two snapshots only. An empty slot does not rule out other upgrade mechanisms. Fees, token permissions and trading safety are outside this check.</p>'
}
function compare(){
 const list=selected.map(one).filter(Boolean);if(list.length<2)return;
 const row=(label,fn)=>'<tr><th scope="row">'+label+'</th>'+list.map(r=>'<td>'+fn(r)+'</td>').join('')+'</tr>';
 const addressCell=(a,t)=>'<span class="key">'+link('address/'+a,esc(a))+copy(a,t)+'</span>';
 openDialog('Side by side','<h2 id="dialog-title">Compare launches</h2><p>'+new Set(list.map(r=>lower(r.creator))).size+' distinct addresses in the creator or sender fields. Shared details do not establish affiliation.</p>'+
 '<div class="matrix" tabindex="0" role="region" aria-label="Scrollable launch comparison"><table><thead><tr><th>Launch</th>'+list.map(r=>'<th scope="col">'+cut(r.name,46)+'<br><small>'+cut(r.symbol,28)+'</small></th>').join('')+'</tr></thead><tbody>'+
 row('Contract',r=>addressCell(r.address,'address'))+row('Origin',r=>tag(r)+(r.launchId!=null?' #'+esc(r.launchId):''))+
 row('Creator or sender',r=>'<small>'+esc(r.creatorRole)+'</small>'+addressCell(r.creator,'creator'))+row('Block',r=>link('block/'+r.block,fmt(r.block)))+row('Launch date',r=>stamp(r.launchedAt)+'<br>'+clock(r.launchedAt))+
 row('Submitted site',r=>esc(r.website||'Unavailable'))+row('Submitted X',r=>esc(r.twitter||'Unavailable'))+row('Evidence',r=>link('tx/'+r.tx,'Transaction'))+
 row('Details',r=>'<button class="secondary" data-act="details" data-address="'+r.address+'">Open record</button>')+'</tbody></table></div><p>Site and social details are self-reported by projects. Compare the full contract with a source you trust.</p>','wide')
}
function exportJSON(title,obj){
 const a=document.createElement('a');const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));
 a.download=title+'.json';a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2500)
}
function checkLink(){
 const u=$('#check-link').value, place=$('#link-result');
 try{const url=new URL(u);if(url.protocol!=='https:'||url.username||url.password)throw Error();
 const hit=[active.website,active.telegram,active.twitter].filter(Boolean).some(v=>{try{return new URL(v).href===url.href}catch{return false}});
 place.textContent=hit?'Exact match to a submitted link. Ownership is unverified.':'This URL does not exactly match any link in this launch record.'}catch{place.textContent='Use a complete HTTPS URL without sign-in details.'}
}
async function read(b){
 const record=active,attempt=run,feedback=$('#change-result');
 if(!record)return;
 b.disabled=true;feedback.textContent='Reading both Ink blocks…';
 try{
  const data=await InkReads.compare(record);
  if(attempt!==run)return;
  latest.set(record.address,data);changes(data);feedback.scrollIntoView({block:'nearest'});
 }catch(e){feedback.textContent=e.message||'This read failed. Try again.'}
 finally{b.disabled=false}
}
async function online(b){
 const address=query(),el=$('#look-feedback');
 b.disabled=true;el.textContent='Looking up the launch on Ink…';
 try{
  const r=await InkReads.lookup(address);
  if(!el.isConnected||address!==query())return;
  if(!one(address))rows.unshift(r);
  render();detail(one(address));
 }catch(e){el.textContent=e.name==='AbortError'?'The provider timed out. Please try again.':e.message}
 finally{b.disabled=false}
}
function toggle(r){
 if(!r)return;
 if(selected.includes(r.address))selected=selected.filter(a=>a!==r.address);
 else if(selected.length<3)selected.push(r.address);
 else toast('Choose up to three contracts.');
 render();
 $('.row[data-id="'+r.address+'"] input')?.focus({preventScroll:true})
}
async function clipboard(b){
 const s=b.dataset.copy;
 try{
  try{await navigator.clipboard.writeText(s)}
  catch{
   const t=document.createElement('textarea');t.value=s;t.className='clipboard';(dialog.open?dialog:document.body).append(t);
   try{t.focus();t.select();if(!document.execCommand('copy'))throw Error()}finally{t.remove();b.focus({preventScroll:true})}
  }
  b.innerHTML=ico('check');if(!dialog.open)toast('Copied');
  setTimeout(()=>b.innerHTML=ico('copy'),1700)
 }catch{b.innerHTML='×';b.title='Select and copy manually';if(!dialog.open)toast(b.title)}
}
function go(hash){
 if(dialog.open)dialog.close();
 if(location.hash===hash)route();else location.hash=hash;
}
function related(r){
 if(!r)return;
 if(dialog.open)dialog.close();
 if(screen!=='home'){history.pushState(null,'','#home');route()}
 setSearch(r.symbol)
}
dialog.addEventListener('close',()=>{if(!dialog.open){run++;active=null}});
dialog.addEventListener('click',e=>{
 if(e.target!==dialog)return;const d=dialog.getBoundingClientRect();
 if(e.clientX<d.left||e.clientX>d.right||e.clientY<d.top||e.clientY>d.bottom)dialog.close()
});
document.addEventListener('click',e=>{
 const a=e.target.closest('a'),b=e.target.closest('[data-act]'),row=e.target.closest('.row[data-id]');
 if(a){
  if(a.classList.contains('skip')){e.preventDefault();search.focus();return}
  if(a.hash&&a.origin===location.origin&&a.pathname===location.pathname){e.preventDefault();go(a.hash)}
  return;
 }
 if(!e.target.closest('nav,.menu'))menu(false);
 if(!b){if(row)(comparing?toggle:detail)(one(row.dataset.id));return}
 const k=b.dataset.act,r=one(b.dataset.address);
 switch(k){
 case 'menu':menu(b.getAttribute('aria-expanded')!=='true');break;
 case 'pause':motion(!paused);break;
 case 'case':setSearch('INKU');break;
 case 'ins':setSearch('INS');break;
 case 'clear':case 'start-over':
  search.value='';page=1;clearComparison();resetFilters();render();
  search.focus({preventScroll:true});search.scrollIntoView({block:'center'});break;
 case 'browse':go('#home');break;
 case 'try-launches':related(one(caseAddresses[1]));break;
 case 'network':case 'guide':case 'privacy':menu(false);info(k);break;
 case 'close':dialog.close();break;
 case 'save':save(r.address);break;
 case 'details':if(comparing&&!dialog.open)toggle(r);else detail(r);break;
 case 'select':toggle(r);break;
 case 'copy':clipboard(b);break;
 case 'filters':$('#filter-row').hidden=!$('#filter-row').hidden;b.setAttribute('aria-expanded',!$('#filter-row').hidden);break;
 case 'reset-filters':resetFilters();page=1;clearComparison();render();break;
 case 'compare':comparing=!comparing;selected=[];render();break;
 case 'same-compare':{
  const list=filtered.filter(x=>lower(x.symbol)===query());
  if(list.length>3){selected=[];comparing=true;render()}else{selected=list.map(x=>x.address);compare();selected=[]}
  break
 }
 case 'example-pair':selected=caseAddresses.slice();compare();selected=[];break;
 case 'open-compare':compare();break;
 case 'related':related(active);break;
 case 'siblings':related(r);break;
 case 'page':page=Number(b.dataset.n);render();showList();break;
 case 'read':read(b);break;
 case 'online':online(b);break;
 case 'export':if(active)exportJSON('inksift-'+active.address,{chainId:57073,record:active,comparison:latest.get(active.address)||null,source:'https://explorer.inkonchain.com/tx/'+active.tx});break;
 case 'clear-saved':
  if(!b.dataset.yes){b.dataset.yes='1';b.textContent='Confirm removal of '+saved.size+' saved contracts';break}
  try{localStorage.removeItem(storage);saved.clear();render();dialog.close();toast('Watchlist cleared')}
  catch{b.textContent='Browser storage unavailable'}
  break;
 }
});
document.addEventListener('change',e=>{
 if(e.target.closest('#filter-row')){page=1;clearComparison();render()}
});
document.addEventListener('input',e=>{
 if(e.target===search){page=1;clearComparison();render()}
 if(e.target.id==='check-link')$('#link-result').textContent=''
});
document.addEventListener('submit',e=>{
 e.preventDefault();
 if(e.target.id==='search-form'){render();showList()}
 if(e.target.id==='link-check')checkLink()
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open&&$('nav').classList.contains('open')){menu(false);$('.menu').focus()}});
const canvas=$('#glass'),ctx=canvas.getContext('2d'),reduce=matchMedia('(prefers-reduced-motion: reduce)');
let paused=reduce.matches,anim=0,inView=true,t=0,last=0;
function motion(stop){
 paused=stop;$('.pause').innerHTML=ico(stop?'play':'pause');
 $('.pause').setAttribute('aria-label',$('.pause').title=stop?'Play animation':'Pause animation');
 startArt()
}
function startArt(){
 cancelAnimationFrame(anim);last=0;
 if(inView&&screen==='home'&&!document.hidden&&!paused&&ctx)anim=requestAnimationFrame(frame)
}
// Illuminate the raised faces of the glass. The source photograph stays still.
function frame(now){
 anim=requestAnimationFrame(frame);
 if(last&&now-last<42)return;
 if(last)t+=Math.min(.09,(now-last)/1000);
 last=now;paint()
}
function paint(){
 if(!ctx||!canvas.clientWidth||!canvas.clientHeight)return;
 const w=1086,h=362;
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
 ctx.clearRect(0,0,w,h);
 if(paused&&reduce.matches)return;
 const sweep=.5+.47*Math.sin(t*.41-1.4);
 const c=w*(.47+.312*sweep);
 const light=ctx.createRadialGradient(c,185,8,c,185,154);
 light.addColorStop(0,'rgba(177,157,238,.106)');light.addColorStop(1,'rgba(148,126,210,0)');
 ctx.fillStyle=light;ctx.fillRect(c-155,0,310,h);
 const gleam=ctx.createLinearGradient(0,0,0,h);
 gleam.addColorStop(0,'#847ab930');gleam.addColorStop(.4,'#e2daff');gleam.addColorStop(1,'#9783d913');
 ctx.fillStyle=gleam;
 for(let i=0;i<30;i++){
  const x=478+i*9.65+.4*Math.sin(i*.73+t*.77);
  ctx.globalAlpha=.024+.22*Math.exp(-Math.pow((x-c)/43,2))*(.72+.28*Math.sin(t*1.1+i*.92));
  ctx.fillRect(x,0,1.35,h)
 }
 ctx.globalAlpha=1
}
new ResizeObserver(paint).observe(canvas);
new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;startArt()}).observe($('#hero'));
document.addEventListener('visibilitychange',startArt);reduce.addEventListener('change',()=>motion(reduce.matches));
const sizer=new ResizeObserver(entries=>{
 for(const entry of entries)if(entry.contentRect.width>0){
  const width=entry.contentRect.width;
  search.placeholder=width>327?'Search name, ticker or contract address':width>192?'Name, ticker or address':'Ticker or address'
 }
});
sizer.observe(search);
function receive(current,list){
 const previous=meta;
 meta=current;
 if(!list)return;
 const before=new Set(rows.map(r=>lower(r.address)));
 const incoming=new Set(list.map(r=>lower(r.address)));
 const existing=rows.filter(r=>!r.live&&!incoming.has(lower(r.address)));
 const archived=rows.filter(r=>r.live&&!incoming.has(lower(r.address))&&saved.has(lower(r.address))).map(r=>({...r,live:false,online:true}));
 rows.splice(0,rows.length,...list,...archived,...existing);
 selected=selected.filter(a=>one(a));
 fresh=new Set(previous?list.filter(r=>r.block>previous.block&&!before.has(r.address)).map(r=>r.address):[]);
 const ref=document.activeElement, id=ref?.dataset.address,act=ref?.dataset.act;
 if(!$('#look-feedback')?.textContent || one(query()))render();else regroup();
 if(id&&act&&!dialog.open&&rawAddress(id))document.querySelector('#data [data-act="'+act+'"][data-address="'+id+'"]')?.focus({preventScroll:true});
 if(active?.live&&(!incoming.has(lower(active.address))&&active.block>current.block)){
   dialog.close();toast('Ink revised this block. The launch record is being checked again.');
 }
 fresh.clear();
}
restore();motion(reduce.matches);window.addEventListener('hashchange',route);route();
window.followInk(receive);
})();
