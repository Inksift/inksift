const {chromium}=require('playwright'), assert=require('node:assert/strict'),sharp=require('sharp');
(async()=>{
const b=await chromium.launch({channel:'chrome',headless:true});
try{
const p=await b.newPage({viewport:{width:1440,height:1060},reducedMotion:'reduce'});
let errors=[],polls=[];
p.on('pageerror',e=>errors.push(e.message));
p.on('response',async r=>{if(r.url().includes('/api/live'))try{
 const d=await r.json(); polls.push(d);console.log('Poll', d.block,d.missing,d.version,d.records?.length,d.failed);
}catch{}});
await p.goto(process.env.BASE_URL||'http://127.0.0.1:5176/');
await p.waitForFunction(()=>document.querySelector('#feed-status').textContent==='Live',null,{timeout:65000});
const row='.row[data-id]';
const current=async()=>p.locator(row).first().getAttribute('data-id');
let first=await current();
console.log('First',first,await p.innerText('#tip'), await p.innerText('#index-meta'));
const shot=async(name,width,height)=>{
 await p.setViewportSize({width,height});await p.waitForTimeout(180);
 assert.deepEqual(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await sharp(await p.screenshot()).resize({width:Math.min(1040,width)}).png().toFile(name+'.png')
}
await shot('home1440',1440,1060);await shot('home393',393,930);await shot('home320',320,830);
await p.setViewportSize({width:1440,height:960});
await p.locator(row).first().click(); const a=await p.locator('.contract a').textContent();
assert.equal(a,first);assert.ok(await p.locator('dialog .text-link[href*="/tx/"]').count());
await p.click('#record-save');
const [file]=await Promise.all([p.waitForEvent('download'),p.click('[data-act=export]')]);
const record=JSON.parse(require('fs').readFileSync(await file.path())).record;
assert.equal(record.address,first);assert.ok(record.live&&record.observedAtBlock>=record.block);
await p.click('dialog [data-act=close]');
const firstBlock=polls.at(-1).block;
await p.fill('#search',first);
await p.waitForFunction(s=>document.querySelector('#tip').textContent!==s,await p.innerText('#tip'),{timeout:60000});
assert.equal(await p.inputValue('#search'),first);
assert.equal(await current(),first);
await p.click('[data-act=clear]');
await p.waitForFunction(a=>document.querySelector('.row[data-id]')?.dataset.id!==a,first,{timeout:115000});
const after=await current();
console.log('AUTO-ARRIVAL',after,'previous',first,'at',await p.innerText('#tip'));
assert.ok(polls.at(-1).block>firstBlock);
const all=polls.filter(d=>d.records?.some(x=>x.address===after)).at(-1).records;
assert.equal(new Set(all.map(r=>r.address)).size,all.length);
assert.ok(all.find(r=>r.address===after));
await p.click('a[href="#watchlist"]');await p.reload();await p.waitForSelector('#private');
assert.equal(await current(),first);
await p.click('nav a[href="#home"]');await p.click('[data-act=case]');await shot('case393',393,930);
assert.deepEqual(errors,[]);
console.log('PASS actual mainnet arrivals without manual refresh, token details, download, search persistence, deduplication, watchlist reload, mobile layout and no page errors.');
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
