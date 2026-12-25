/**
 * InkSift snapshot regression suite. Every test deliberately returns HTTP 503
 * from /api/live to exercise the offline fallback without altering the server.
 * The snapshot contains 225 contracts. The final two tests separately opt into
 * public Ink lookups. Test the unmodified live feed in a separate run.
 *
 * Install Playwright and Chrome, then serve the website locally.
 * BASE_URL=http://127.0.0.1:5176/ node qa-functional.cjs
 * Set CHROME_CHANNEL=chromium for Playwright's Chromium or SKIP_LIVE=1 to
 * omit the last two tests. Live tests contact public Ink services with two
 * public contract addresses. Tests use a fresh browser context per group.
 */
'use strict';
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:5176/');
const ink = '0xf828e4b6748b9ae6682A7ebB894F2659eeCC7318';
const tx = '0xcd293dcd32617f064810d84c5a09637b4bf010a673e0a67fe64a8ebfc8ea4e07';
const twin = '0x840C8Cd23693d85F660EeE8cD70e1a43d30a4Ba8';
const twinTx = '0xaa4d873230e332a23e8625fa59bc6a2e194f4767e816d9ecf2ee2ccf82df2497';
const creators = ['0xc43dD8Ea5E5f5a648a14590e19AdCe4726f29a71','0xF5461e93ff04ed661a959726F7fa57bDB9cBD760'];
const cat = '0x48041f42f403dBB5deF3Da39F03f444fdF89C3B2';
const lecat = '0x2473fBB6c037948f3d02cA65D6308D97fad826A1';
const ins = '0x235f9d44b60aA2DC57E319D3a1C909c33a3bC3d8';
const ins2 = '0x7Da333CE7d8EeAD0cb341A9d76FAaf59FA0ec078';
const outside = '0xcf010BA185Fd6ee6027b141e2C32614D673f8258';
const action = name => '[data-act="'+name+'"]';
const row = address => '.row[data-id="'+address+'" i]';
const launchPath = hash => 'https://explorer.inkonchain.com/tx/'+hash;
const tokenRows = page => page.locator('#data .row[data-id]');
const exact = (p, symbol) => p.locator('#data .token small').filter({hasText:new RegExp('^'+symbol+'$','i')});
async function layout(p) {
  const wide=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.row,.head,.try,.page-nums,.tools,.quick,.selection,.contract,.launch-title,.online,#feed-status')]
    .filter(el=>el.scrollWidth-el.clientWidth>2).map(el=>[el.id||el.className||el.tagName,el.clientWidth,el.scrollWidth]));
  assert.deepEqual(wide,[], 'Horizontal overflow: '+JSON.stringify(wide));
  assert.equal(await p.locator('video,audio,embed,iframe,object,source[type^="video"],a[href$=".mp4"]').count(),0,'No film or player embedded');
}
async function openPair(p){
  await search(p,'INKU');
  await layout(p);
  await p.click(action('example-pair'));
  await p.waitForSelector('dialog[open] table');
  await layout(p);
  assert.equal(await p.locator('dialog table thead th[scope="col"]').count(),2);
  const text=await p.innerText('dialog table');
  for(const item of ['Ink Inu','Ink inu',ink,twin,...creators,'#18','#50','64,210,513','64,227,343'])assert.ok(text.includes(item),item);
  assert.deepEqual((await p.locator('dialog table a[href*="/tx/"]').evaluateAll(links=>links.map(l=>l.href))).sort(), [launchPath(tx),launchPath(twinTx)].sort());
  await p.click('dialog '+action('details')+'[data-address="'+ink+'"]');
  await p.waitForSelector('dialog[open] .contract');
  await layout(p);
  const record=await p.innerText('dialog');
  for(const item of ['Ink inu',ink,creators[0],'#18','64,210,513'])assert.ok(record.includes(item),item);
  assert.equal(await p.locator('dialog a[href*="/tx/"]').getAttribute('href'),launchPath(tx));
}
async function search(p,q) {
  await p.locator('#search').fill(q);
  await p.click('.search-cta');
}
async function download(p, selector) {
  const [d] = await Promise.all([p.waitForEvent('download'),p.click(selector)]);
  const stream = await d.createReadStream(), chunks = [];
  for await (const data of stream) chunks.push(data);
  return Buffer.concat(chunks);
}
async function inspect(p,a){
  await p.click(row(a)+' '+action('details'));
  await p.waitForSelector('dialog[open] .contract');
  assert.ok((await p.innerText('dialog .contract')).toLowerCase().includes(a.toLowerCase()));
}
(async()=>{
  const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',headless:true,args:['--disable-background-networking']});
  let passed=0, failed=0;
  async function test(name, code, live=false) {
    if(live && process.env.SKIP_LIVE==='1'){console.log('SKIP',name);return;}
    const p=await browser.newPage({viewport:{width:1440,height:920}, reducedMotion:'reduce',acceptDownloads:true});
    const errors=[],remote=[],networkFaults=[],media=[],unexpected=[];let allowReads=false;
    // Register before navigation, also covering reloads and retries.
    let feedRequests=0;
    const feedURL=url=>url.origin===base.origin&&url.pathname.startsWith('/api/live');
    await p.route(feedURL,route=>{
      feedRequests++;
      return route.fulfill({status:503,json:{error:'Feed offline for regression test'}});
    });
    p.setDefaultTimeout(7500);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('console',m=>{
      if(m.type()!=='error')return;
      // Suppress only Chrome's failed-resource line for the injected 503.
      const u=m.location().url;
      if(u&&feedURL(new URL(u,base))&&/^Failed to load resource:.*503/.test(m.text()))return;
      networkFaults.push(m.text().slice(0,360));
    });
    p.on('requestfailed',r=>networkFaults.push(r.url()+' '+r.failure()?.errorText));
    p.context().on('request',r=>{
      const u = new URL(r.url());
      if(r.resourceType()==='media'||/\.(mp4|m4v|webm|mov|m3u8)$/i.test(u.pathname))media.push(u.href);
      if(/^https?:$/.test(u.protocol) && u.origin!==base.origin) {
        remote.push(u.hostname);
        if(!allowReads)unexpected.push(u.href);
        if(r.method()==='POST'){
          const payload=r.postDataJSON();
          if(!['eth_call','eth_getTransactionReceipt','eth_chainId','eth_getBlockByNumber','eth_getStorageAt'].includes(payload?.method))unexpected.push(payload?.method);
        }else if(r.method()!=='GET'||!u.pathname.startsWith('/api/v2/addresses/'))unexpected.push(u.pathname);
      }
    });
    try {
      const res=await p.goto(base.href,{waitUntil:'load',timeout:30000});
      assert.ok(res?.ok(),'HTTP '+res?.status());
      await p.locator('#feed-status').filter({hasText:/offline/i}).waitFor({state:'visible'});
      assert.ok(feedRequests>0,'No automatic live feed request');
      await p.waitForSelector('#data .row[data-id]');
      await layout(p);
      await code(p,()=>{allowReads=true;});
      await layout(p);
      assert.deepEqual(media,[],'No film requests');
      assert.deepEqual(unexpected,[],'Unexpected external read before opt-in or non-read RPC request');
      assert.deepEqual(errors,[],'No JavaScript errors');
      if(!live) {
        assert.deepEqual([...new Set(remote)],[], 'Unexpected external traffic in a local workflow');
        assert.deepEqual(networkFaults,[],'No local resource failures or console errors');
      } else {
        assert.ok(remote.length,'No online request detected');
        assert.ok(remote.every(h=>['rpc-gel.inkonchain.com','rpc-qnd.inkonchain.com','explorer.inkonchain.com'].includes(h)),'Unexpected network provider');
        console.log('  Providers:',[...new Set(remote)].join(', '));
      }
      passed++;console.log('PASS',name);
    } catch(e) {
      failed++; console.error('FAIL',name,e.stack);
      if(errors.length)console.error('  page errors',errors);
      if(networkFaults.length)console.error('  resource details',networkFaults.slice(0,5));
      const feedback=await p.locator('#look-feedback,#change-result,#link-result').allInnerTexts().catch(()=>[]);
      if(feedback.some(Boolean))console.error('  status',feedback.filter(Boolean));
    } finally { await p.context().close(); }
  }
  try{
    await test('Search, paged results, filters and repeated tickers',async p=>{
      assert.equal(await tokenRows(p).count(),10);
      assert.match(await p.innerText('#pager'),/of 225/);
      await p.click('[aria-label="Next page"]');assert.match(await p.innerText('#pager'),/11.20/);
      await p.click(action('case'));
      assert.equal(await exact(p,'INKU').count(),5);
      await p.click('#more-filters');
      await p.selectOption('#protocol',{label:'Direct deployment'});
      assert.equal(await tokenRows(p).count(),1);
      assert.ok(await p.isVisible(row(cat)));
      await p.selectOption('#protocol',{label:'Hookit v3'});
      await p.check('#repeated');
      assert.equal(await tokenRows(p).count(),3);
      await p.selectOption('#order','old');
      await p.click('#filter-row '+action('reset-filters'));
      assert.equal(await p.inputValue('#protocol'),'');
      assert.equal(await p.inputValue('#order'),'new');
      assert.equal(await p.isChecked('#repeated'),false);
      await search(p,ink.toLowerCase());
      assert.equal(await tokenRows(p).count(),1);
      assert.ok(await p.isVisible(row(ink)));
      await search(p,'$INKU');
      assert.equal(await exact(p,'INKU').count(),5);
      await search(p,'no-contract-xyz-unknown');
      assert.match(await p.innerText('#data'),/No matching contracts/i);
      await p.click(action('start-over'));
      assert.match(await p.innerText('#pager'),/of 225/);
    });
    await test('Featured INKU pair, both source transactions and launch 18 export',async p=>{
      await openPair(p);
      const receipt=JSON.parse(await download(p,action('export')));
      assert.equal(receipt.chainId,57073);
      assert.equal(receipt.record.launchId,18);
      assert.equal(receipt.record.creator,creators[0]);
      assert.equal(receipt.record.address,ink);
      assert.equal(receipt.record.tx,tx);
      assert.equal(receipt.record.block,64210513);
      assert.equal(receipt.source,launchPath(tx));
      assert.equal(receipt.comparison,null);
    });
    await test('Three selected INKU contracts and independent launch evidence',async p=>{
      await p.click(action('case')); await p.click('#compare');
      const open=p.locator(action('open-compare'));
      assert.ok(await open.isDisabled());
      for(const a of [ink,cat,lecat])await p.click(row(a)+' '+action('select'));
      const fourth='0x840C8Cd23693d85F660EeE8cD70e1a43d30a4Ba8';
      const extra=p.locator(row(fourth)+' '+action('select'));
      if(await extra.isEnabled())await extra.click();
      assert.equal(await p.locator('#data input:checked').count(),3,'Comparison is capped at three records');
      await open.click();
      const matrix = await p.innerText('dialog table');
      for(const item of [ink,cat,lecat,'Hookit v3','Direct','Factory'])assert.ok(matrix.includes(item),item);
      assert.equal(await p.locator('dialog table a[href*="/tx/"]').count(),3);
      await p.click('dialog '+action('details')+'[data-address="'+ink+'"]');
      assert.equal(await p.locator('dialog a[href*="/tx/"]').getAttribute('href'),launchPath(tx));
      assert.match(await p.innerText('dialog'),/64,210,513/);
      const record=JSON.parse(await download(p,action('export')));
      assert.ok(JSON.stringify(record).includes(tx));
      assert.ok(JSON.stringify(record).includes(ink));
      await p.keyboard.press('Escape'); await p.waitForSelector('dialog',{state:'hidden'});
    });
    await test('INS exact matches, shared links and rejection of changed URL',async p=>{
      await search(p,'INS');
      assert.equal(await exact(p,'INS').count(),3);
      await p.click(action('same-compare'));
      await p.waitForSelector('dialog table');
      const t=await p.innerText('dialog table');assert.ok(t.includes(ins)&&t.includes(ins2));
      assert.equal((t.match(/https:\/\/inknameservice\.xyz\//g)||[]).length,2);
      await p.click(action('close'));
      await inspect(p,ins);
      await p.fill('#check-link','https://inknameservice.xyz/');
      await p.click('#link-check button');
      assert.match(await p.innerText('#link-result'),/Exact match/i);
      await p.fill('#check-link','https://inknameservice.xyz.example.org/');
      await p.click('#link-check button');
      assert.match(await p.innerText('#link-result'),/does not exactly match/i);
    });
    await test('Watchlist persists after reload and removal',async p=>{
      await search(p,ink); await p.click(row(ink)+' '+action('save'));
      assert.equal(await p.innerText('#saved-total'),'1');
      await p.click('nav a[href="#watchlist"]');
      await p.waitForSelector('#private');
      await p.reload();await p.waitForSelector('#private');
      assert.equal(await tokenRows(p).count(),1);
      await inspect(p,ink);await p.click('#record-save');
      assert.equal(await p.innerText('#saved-total'),'0');
      await p.click(action('close'));
      await p.reload(); await p.waitForSelector('.empty');
      assert.match(await p.innerText('.empty'),/watchlist is empty/i);
    });
    await test('Sources, replay ZIP and privacy disclosure',async p=>{
      await p.click('header '+action('network'));await p.waitForSelector('dialog[open]');
      const sources=await p.innerText('dialog');
      for(const value of [/Data sources/i,/Historical snapshot/i,/225/,/Hookit/i])assert.match(sources,value);
      const archive=await download(p,'dialog a[download]');
      assert.equal(archive.subarray(0,2).toString(),'PK');
      await p.click(action('close'));
      await p.click('footer '+action('privacy'));
      const privacy=await p.innerText('dialog');
      assert.match(privacy,/Your watchlist stays local/i);
      assert.match(privacy,/public RPC/i);
    });
    await test('Record exports match contract, creator, transaction and saved lookup paths',async p=>{
      const addressPath='https://explorer.inkonchain.com/address/'+twin+'?tab=token_transfers';
      let expected;
      for (const term of [twinTx,creators[1],addressPath]) {
        await search(p,term);
        assert.ok(await p.isVisible(row(twin)),term);
        await inspect(p,twin);
        const result=JSON.parse(await download(p,action('export')));
        assert.equal(result.chainId,57073);
        assert.equal(result.record.name,'Ink Inu');
        assert.equal(result.record.symbol,'INKU');
        assert.equal(result.record.address,twin);
        assert.equal(result.record.tx,twinTx);
        assert.equal(result.record.creator,creators[1]);
        assert.equal(result.record.launchId,50);
        assert.equal(result.record.block,64227343);
        assert.equal(result.source,launchPath(twinTx));
        assert.equal(result.comparison,null);
        assert.equal(await p.locator('dialog a[href*="/tx/"]').getAttribute('href'),result.source);
        if(expected)assert.deepEqual(result,expected);
        else expected=result;
        if(term===addressPath)await p.click('#record-save');
        await p.click(action('close'));
      }
      await p.click('nav a[href="#watchlist"]');
      await p.waitForSelector('#private');
      await p.reload();
      await p.waitForSelector('#private');
      assert.equal(await tokenRows(p).count(),1);
      await inspect(p,twin);
      assert.deepEqual(JSON.parse(await download(p,action('export'))),expected);
      await p.click(action('close'));
      await p.click('nav a[href="#home"]');
      await p.waitForSelector('#hero');
      await search(p,tx);await inspect(p,ink);
      const other=JSON.parse(await download(p,action('export')));
      assert.equal(other.record.address,ink);
      assert.equal(other.record.creator,creators[0]);
      assert.equal(other.source,launchPath(tx));
      assert.notEqual(other.record.tx,expected.record.tx);
    });
    await test('Ink RPC compares launch and finalized fields for Ink inu',async (p,allow)=>{
      await openPair(p);allow();await p.click(action('read'));
      await p.waitForSelector('#change-result h4',{timeout:60000});
      const result=await p.innerText('#change-result');
      console.log('  Changes:',result.split('\n').filter(Boolean).join(' ').slice(0,280));
      assert.match(result,/64,210,513/);assert.match(result,/INKU/);
      assert.match(result,/[1-5] comparable fields/i);
      const record=JSON.parse(await download(p,action('export')));
      assert.equal(record.comparison.start,64210513);
      assert.ok(record.comparison.end>record.comparison.start);
      assert.equal(record.comparison.first.symbol,'INKU');
      assert.equal(record.comparison.first.supply,'999989493036318318346026802');
      assert.equal(record.comparison.first.decimals,18);
      assert.ok(Date.parse(record.comparison.checkedAt)>0);
    },true);
    await test('Outside-index Ink explorer lookup and save',async (p,allow)=>{
      await search(p,outside);
      await p.waitForSelector(action('online'));
      assert.match(await p.innerText('#data'),/public explorer/i);
      allow();await p.click(action('online'));
      await p.waitForSelector('dialog[open] .contract',{timeout:90000});
      assert.ok((await p.innerText('dialog .contract')).toLowerCase().includes(outside.toLowerCase()));
      console.log('  Online result:',(await p.innerText('dialog')).split('\n').filter(Boolean).join(' ').slice(0,240));
      assert.match(await p.locator('dialog a[href*="/tx/"]').getAttribute('href'),/^https:\/\/explorer\.inkonchain\.com\/tx\/0x[\da-f]{64}$/i);
      await p.click('#record-save');await p.click(action('close'));
      await p.click('nav a[href="#watchlist"]'); await p.waitForSelector('#private');
      await p.reload();await p.waitForSelector(row(outside));
    },true);
  }finally{await browser.close();}
  console.log(passed+' passed, '+failed+' failed');
  if(failed)process.exitCode=1;
})().catch(err=>{console.error(err);process.exitCode=1;});
