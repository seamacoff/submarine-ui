import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||undefined});
try{
 for(const width of [1366,768,390,320]){
  const p=await browser.newPage({viewport:{width,height:width>900?768:844}});
  p.setDefaultTimeout(3000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route(/^https?:/,r=>{errors.push(r.request().url());return r.abort()});
  await p.goto(new URL('../assets/workflows.html',import.meta.url).href);
  await p.addScriptTag({path:'node_modules/axe-core/axe.min.js'});
  const el=id=>p.locator('#'+id);
  const check=async name=>{
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), name+' overflow '+width);
   const failures=await p.evaluate(async()=> (await window.axe.run()).violations.map(v=>[v.id,v.nodes[0].target,v.nodes[0].failureSummary]));
   assert.deepEqual(failures,[]);
   if(process.env.SUBMARINE_SHOTS && [1366,390].includes(width))await p.screenshot({path:process.env.SUBMARINE_SHOTS+'/'+name+'-'+width+'.png',fullPage:true});
  };
  const n=async count=>assert.equal(await p.locator('#results tr').count(),count);
  await check('orders');
  if(width===1366){
   await el('orders').evaluate(e=>e.style.width='360px');
   assert.equal(await p.locator('#results tr').first().evaluate(e=>getComputedStyle(e).display),'block');
   assert(await el('orders').evaluate(e=>e.scrollWidth<=e.clientWidth));
   await el('orders').evaluate(e=>e.style.width='');
  }
  await p.locator('#choices input').first().check();await n(2);
  await el('op').selectOption({index:1});await n(3);
  await p.locator('#choices input').last().check();await n(2);
  await el('op').selectOption({index:2});await n(1);
  await el('op').selectOption({index:3});await n(4);
  await el('search').fill('00105');await n(0);
  await p.locator('#criteria button').last().click();await n(1);
  await p.locator('summary').click();
  await el('operator').click();
  const focus=async id=>assert.equal(await p.evaluate(()=>document.activeElement.id),id);
  await focus('scan');
  const scan=async code=>{
   await el('scan').fill(code);await el('scan').press('Enter');
   await p.waitForFunction(()=>!document.getElementById('restart').disabled || !document.getElementById('reconcile').hidden);
  };
  const count=async c=>assert.equal(await el('counter').textContent(),'Принято '+c+' из 3');
  await scan('A01');await count(1);await focus('scan');
  await scan('A01');await count(1);
  await scan('B01');await count(1);
  await el('mode').selectOption({index:2});await scan('A02');await count(1);
  await el('mode').selectOption({index:1});await scan('A02');await count(1);await focus('reconcile');
  assert(await el('scan').isDisabled());
  await check('paused');
  await el('reconcile').click();await count(2);await focus('scan');
  await scan('A03');await count(3);assert(await el('scan').isDisabled());
  await el('restart').click();await count(0);
  await el('admin').click();await n(1);assert(await p.locator('details p').isVisible());
  await el('reset').click();await n(5);
  assert.deepEqual(errors,[]);
  console.log('Workflows OK',width);await p.close();
 }
}finally{await browser.close()}
