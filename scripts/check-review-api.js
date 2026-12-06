import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const base = process.argv[2] || 'http://127.0.0.1:3000';
const config = JSON.parse(readFileSync(new URL('../DATA-API.yaml',import.meta.url),'utf8'));
const health = await (await fetch(new URL('/health',base))).json();
const review = health.mode === 'review';
let count=0;
for(const check of config.checks){
 if(check.environment==='review-only'&&!review)continue;
 const url=new URL(check.path,base);
 for(const[k,v]of Object.entries(check.parameters.query||{}))url.searchParams.set(k,v);
 const result=await fetch(url,{method:check.method,headers:check.parameters.headers,body:check.parameters.body?JSON.stringify(check.parameters.body):undefined,signal:AbortSignal.timeout(15000)});
 assert.ok(check.expected.status.includes(result.status),`${check.name}: HTTP ${result.status}`);
 assert.ok(result.headers.get('content-type')?.includes(check.expected.contentType));
 const data=await result.json();for(const key of check.expected.required)assert.ok(Object.hasOwn(data,key),`${check.name}: missing ${key}`);
 if(check.name==='demo-schedule'){assert.equal(data.found,true);assert.equal(data.lessons.length,2);assert.equal(data.synthetic,true);assert.equal(data.source,null);assert.ok(data.notice);}
 count++;
}
console.log(`API checks passed: ${count}; mode=${review?'review':'live'}`);
