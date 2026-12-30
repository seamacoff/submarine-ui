import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
if(process.env.SUBMARINE_SHOTS) (await import("node:fs")).mkdirSync(process.env.SUBMARINE_SHOTS,{recursive:true});
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||undefined});
try{
 const p=await browser.newPage({reducedMotion:'reduce'});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route(/^https?:/,r=>{errors.push(r.request().url());return r.abort()});
 const json=file=>JSON.parse(readFileSync('data/'+file+'.json'));
 await p.goto(new URL('../index.html',import.meta.url).href);
 await p.evaluate(()=>document.fonts.ready);
 assert.equal(await p.locator('article').count(),12);
 assert.equal(await p.locator('#palette code').count(),Object.keys(json('tokens')).length);
 await p.locator('#colors input').fill('primary');
 assert.equal(await p.locator('#palette code').count(),2);
 await p.locator('#colors input').fill('');
 await p.addScriptTag({path:'node_modules/axe-core/axe.min.js'});
 await p.evaluate(()=>{document.activeElement.blur();window.scrollTo(0,0)});
 for(const width of [1366,390,320]){
  await p.setViewportSize({width,height:844});
  if(process.env.SUBMARINE_SHOTS)await p.screenshot({path:process.env.SUBMARINE_SHOTS+'/catalog-'+width+'.png'});
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(await p.evaluate(async()=> (await window.axe.run()).violations.map(x=>[x.id,x.nodes[0].target])),[]);
 }
 await p.locator('header a').click();
 await p.waitForURL('**/example.html');
 const rows=json('tickets');
 assert.equal(new Set(rows.map(r=>r.id)).size,12);
 assert.equal(rows.reduce((s,r)=>s+r.count,0),1375);
 assert.deepEqual(await p.evaluate(()=>data),rows.map(r=>[r.id,r.subject,r.owner,r.status,r.next,r.count]));
 if(process.env.SUBMARINE_SHOTS){
  await p.setViewportSize({width:390,height:844});
  await p.evaluate(()=>document.fonts.ready);
  await p.screenshot({path:process.env.SUBMARINE_SHOTS+'/mobile.png'});
  writeFileSync('docs/dom.html.txt',(await p.content()).replace(/<script>[\s\S]*?<\/script>/, "").replaceAll("><",">\n<"));
 }
 await p.locator('[data-id="108"]').click();
 await p.locator('#owner').selectOption({label:'Иван Белов'});
 await p.locator('#save').click();
 assert.equal(await p.evaluate(()=>document.activeElement.dataset.id),'108');
 assert.match(await p.locator('tr:has([data-id="108"])').innerText(),/В работе/);
 await p.reload();
 assert.match(await p.locator('tr:has([data-id="108"])').innerText(),/Не назначен/);
 assert.deepEqual(errors,[]);
 console.log('Catalog, tokens, records, assignment and reload OK');
}finally{await browser.close()}
