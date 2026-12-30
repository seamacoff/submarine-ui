import {readFileSync,writeFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8'), save=(p,s)=>writeFileSync(p,s);
const tokens=Object.fromEntries([...read('assets/tokens.css').matchAll(/(--sm-[\w-]+):\s*([^;]+);/g)].map(m=>m.slice(1)));
save('data/tokens.json',JSON.stringify(tokens,null,2)+'\n');
const rows=JSON.parse(read('data/tickets.json')).map(({id,subject,owner,status,next,count})=>[id,subject,owner,status,next,count]);
const inline=JSON.stringify(rows).replaceAll('<','\\u003c');
const file='assets/example.html';
save(file,read(file).replace(/const data = \[[\s\S]*?\];/,()=> 'const data = '+inline+';'));
save('index.html',read('scripts/catalog.html').replace('/*TOKENS*/',JSON.stringify(tokens)));
