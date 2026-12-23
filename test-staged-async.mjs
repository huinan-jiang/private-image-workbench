import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {stagedRoutes} from './staged.js';

const root=await fs.mkdtemp(path.join(os.tmpdir(),'workbench-async-'));
const source=path.join(root,'source'),out=path.join(root,'runs');
const image=await sharp({create:{width:100,height:80,channels:3,background:'#84c8a0'}}).png().toBuffer();
await fs.mkdir(path.join(source,'小课包群发图'),{recursive:true});await fs.mkdir(out);
await fs.writeFile(path.join(source,'小课包群发图','reference.png'),image);
let calls=0,behavior='success';
const upstream=http.createServer(async(req,res)=>{
 for await(const chunk of req){}
 calls++;
 const current=calls;
 await new Promise(r=>setTimeout(r,behavior==='timeout'?2000:550));
 if(res.destroyed)return;
 res.setHeader('Content-Type','application/json');
 if(behavior==='partial'&&current===2){res.statusCode=503;res.end(JSON.stringify({error:{message:'fake upstream unavailable'}}));return}
 res.end(JSON.stringify({data:[{b64_json:image.toString('base64')}]}));
});
const listen=async s=>{await new Promise(r=>s.listen(0,'127.0.0.1',r));return 'http://127.0.0.1:'+s.address().port};
const env={AGENT_API_KEY:'test-not-real',ARK_BASE_URL:await listen(upstream),ARK_IMAGE_TIMEOUT_MS:'1000'};
Object.assign(process.env,env);
const json=(res,data,code=200)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
const body=async req=>{let chunks=[];for await(const b of req)chunks.push(b);return JSON.parse(Buffer.concat(chunks))};
const options={source,out,themes:[{id:'test',title:'Test',subtitle:'Test',scene:'test',referenceImage:'reference.png'}],assets:[],body,json,watermark:async b=>b};
let handler=await stagedRoutes(options);
const server=http.createServer(async(req,res)=>{try{await handler(req,res,req.url)}catch(e){json(res,{error:e.message},400)}});
const base=await listen(server);
async function api(p,b,code=200){const r=await fetch(base+p,b===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});assert.equal(r.status,code);return r.json()}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(p,fn){for(let i=0;i<100;i++){const s=await api(p);if(fn(s))return s;await sleep(75)}throw Error('poll timeout')}
async function start(count){let s=await api('/api/staged',{theme:'test'}),u='/api/staged/'+s.id;const t=Date.now();s=await api(u,{stage:0,action:'generate',mode:'api',count},202);assert.equal(s.generation.status,'running');assert.ok(Date.now()-t<500,'ACK not immediate');return [u,s]}
try{
 let [u,s]=await start(2);
 await api(u,{stage:0,action:'generate',mode:'api',count:2},400);
 s=await wait(u,s=>s.generation.completed===1);assert.equal(s.stages[0].candidates.length,1);
 s=await wait(u,s=>s.generation.status==='completed');assert.equal(s.generation.completed,2);assert.equal(calls,2);assert.equal(s.stages[0].candidates.length,2);assert.equal((await sharp(path.join(out,s.id,s.stages[0].candidates[0].file)).metadata()).width,2600);
 console.log('PASS: HTTP 202, duplicate lock, live partial progress, real image processing, final completion');
 calls=0;behavior='partial';[u,s]=await start(2);s=await wait(u,s=>s.generation.status==='failed');assert.equal(s.generation.completed,1);assert.match(s.generation.error,/503/);assert.equal(calls,2);assert.equal(s.stages[0].candidates.length,1);
 console.log('PASS: partial result preserved and no automatic retry');
 calls=0;behavior='timeout';[u,s]=await start(1);s=await wait(u,s=>s.generation.status==='failed');assert.match(s.generation.error,/超过 1 秒/);assert.equal(calls,1);
 console.log('PASS: upstream timeout with clear message and no retry');
 const f=path.join(out,s.id,'staged.json');s.generation.status='running';await fs.writeFile(f,JSON.stringify(s));handler=await stagedRoutes(options);s=await api(u);assert.equal(s.generation.status,'interrupted');
 console.log('PASS: interrupted job recovered without resubmitting');
}finally{server.closeAllConnections();upstream.closeAllConnections();await Promise.all([new Promise(r=>server.close(r)),new Promise(r=>upstream.close(r))]);await fs.rm(root,{recursive:true,force:true})}
