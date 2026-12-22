import {spawn} from 'node:child_process';
const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'18765'},stdio:['ignore','pipe','inherit']});
const base='http://127.0.0.1:18765';const get=async(p,b)=>{let r=await fetch(base+p,b?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}:{});let j=await r.json();if(!r.ok)throw Error(j.error);return j};
try{
 await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('error',reject);child.once('exit',()=>reject(Error('server exited')))});
 const c=await get('/api/catalog');console.log('themes',c.themes.length);
 for(const p of [{workflow:'course',mode:'offline',theme:'mogu',count:1},{workflow:'member',mode:'offline',channel:'qunfa',start:'2026-12-22',days:1,count:1},{workflow:'member',mode:'offline',channel:'pyq',start:'2026-12-22',days:1,count:1},{workflow:'poster',mode:'offline',method:'compose',activity:'school'},{workflow:'poster',mode:'offline',method:'segments',activity:'summer'}]){
  const t=await get('/api/plan',p);let j=await get('/api/jobs',{params:p,prompts:t.map(x=>x.prompt),preview:t});do{await new Promise(r=>setTimeout(r,400));j=await get('/api/jobs/'+j.id)}while(['queued','running'].includes(j.status));console.log(p.workflow,p.method||p.channel||'',j.status,j.results.length,j.logs.at(-1));if(j.status!=='completed')process.exitCode=1;else{let r=await get('/api/jobs/'+j.id,{name:j.results[0].name,rating:5,selected:true,note:'测试'});if(r.results[0].rating!==5)throw Error('rating failed');const img=await fetch(base+j.results[0].url);if(!img.ok||!(await img.arrayBuffer()).byteLength)throw Error('image failed')}
 }
}finally{child.kill()}
