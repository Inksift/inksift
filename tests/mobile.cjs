// Snapshot and offline recovery checks. The live API is intercepted before navigation.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',headless:true});
 try {
  const p=await b.newPage({viewport:{width:393,height:852},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  const ink='0xf828e4b6748b9ae6682A7ebB894F2659eeCC7318',twin='0x840C8Cd23693d85F660EeE8cD70e1a43d30a4Ba8';
  const base=new URL(process.env.BASE_URL||'http://127.0.0.1:5176/');
  const remote=[],media=[];
  let feedRequests=0;
  await p.route(url=>url.origin===base.origin&&url.pathname.startsWith('/api/live'),route=>{
   feedRequests++;
   return route.fulfill({status:503,json:{error:'Feed offline for regression test'}});
  });
  p.context().on('request',r=>{
   const u=new URL(r.url());
   if(/^https?:$/.test(u.protocol)&&u.origin!==base.origin)remote.push(u.href);
   if(r.resourceType()==='media'||/\.(mp4|webm|m4v|mov|m3u8)$/i.test(u.pathname))media.push(u.href);
  });
  const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
  const check=async()=>{
   const wide=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.row,.head,.try,.page-nums,.tools,.quick,.selection,.contract,.launch-title,.online,#feed-status')]
    .filter(el=>el.scrollWidth-el.clientWidth>2).map(el=>[el.id||el.className||el.tagName,el.clientWidth,el.scrollWidth]));
   assert.deepEqual(wide,[], 'Horizontal overflow at '+p.viewportSize().width+': '+JSON.stringify(wide));
   assert.equal(await p.locator('video,audio,embed,iframe,object,source[type^="video"],a[href$=".mp4"]').count(),0);
  };
  const sizes=[320,360,375,393,414,510,620,740,741,768,820,914,1020,1021,1070,1190,1221,1366,1440,1920];
  const scan=async()=>{
   for(const width of sizes){
    await p.setViewportSize({width,height:853});
    await p.evaluate(()=>document.fonts.ready);
    await check();
   }
   await p.setViewportSize({width:393,height:852});
  };
  const tap=async sel=>p.locator(sel).first().tap();
  const art=async()=>p.locator('canvas').evaluate(c=>c.toDataURL().slice(-520000));
  await p.goto(base.href);
  await p.locator('#feed-status').filter({hasText:/offline/i}).waitFor({state:'visible'});
  assert.ok(feedRequests>0,'No automatic live feed request');
  assert.match(await p.innerText('#pager'),/of 225/);
  console.log('PASS offline feed status and historical snapshot');
  await p.waitForTimeout(1350);
  const initial=await art();await p.waitForTimeout(375);assert.ok(initial!==await art());
  await tap('.pause');const paused=await art();await p.waitForTimeout(350);assert.ok(paused===await art());await tap('.pause');
  console.log('PASS animation progresses, pauses and resumes');
  await tap('.try-ins');await tap('[data-act=same-compare]');
  await p.waitForSelector('dialog[open].wide');
  await check();
  const width=await p.locator('.matrix').evaluate(el=>{el.scrollLeft=el.scrollWidth;return el.scrollLeft});assert.ok(width>0);
  await tap('[data-act=close]');await tap('.menu');await tap('nav a[href="#watchlist"]');
  await p.waitForSelector('#private');await tap('[data-act=browse]');
  await p.waitForSelector('#hero');await tap('[data-act=case]');
  await p.waitForSelector('[data-act=example-pair]');await scan();
  await tap('[data-act=example-pair]');await p.waitForSelector('dialog[open] table');await scan();
  const pair=await p.innerText('dialog table');
  for(const item of [ink,twin,'#18','#50','Ink Inu','Ink inu'])assert.ok(pair.includes(item),item);
  await tap('dialog [data-act=details][data-address="'+ink+'"]');
  await p.waitForSelector('dialog .contract');await scan();
  const detail=await p.innerText('dialog');
  for(const item of [ink,'#18','64,210,513'])assert.ok(detail.includes(item),item);
  await tap('#record-save');assert.equal(await p.innerText('#saved-total'),'1');
  await tap('[data-act=close]');await tap('[data-act=compare]');
  await tap('.row[data-id] >> nth=0');await p.locator('.row[data-id]').nth(1).tap();
  await tap('[data-act=open-compare]');await p.waitForSelector('.wide[open]');await check();await tap('[data-act=close]');
  await tap('.menu');await tap('nav a[href="#watchlist"]');await p.waitForSelector('#private');
  await p.reload();await p.waitForSelector('#private');await scan();
  assert.equal(await p.locator('#data .row[data-id]').count(),1);
  await tap('.row[data-id="'+ink+'"] [data-act=details]');
  await p.waitForSelector('dialog[open] .contract');
  assert.ok((await p.innerText('dialog .contract')).includes(ink));
  await tap('#record-save');await tap('[data-act=close]');await p.waitForSelector('.empty');
  assert.equal(await p.innerText('#saved-total'),'0');
  console.log('PASS touch navigation, three and two column comparisons, local watchlist save, reload and removal');
  await tap('.menu');await tap('nav a[href="#home"]');await p.waitForSelector('#hero');
  await scan();
  console.log('PASS 20 width checks each on home, INKU search, pair comparison, launch 18 and saved watchlist');
  assert.deepEqual(remote,[],'No public request during local actions');
  assert.deepEqual(media,[],'No film requests');
  assert.deepEqual(errors,[]);
  console.log('PASS local interactions stay local, no embedded video or media requests');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)})
