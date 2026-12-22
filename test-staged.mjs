import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const base='http://127.0.0.1:18768', child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'18768',ARK_API_KEY:'',MODAI_API_KEY:''},stdio:['ignore','pipe','inherit']});
async function api(p,b,expected=200){let r=await fetch(base+p,b===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});assert.equal(r.status,expected);return r.json()}
try{
 await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('error',reject);child.once('exit',()=>reject(Error('server exited')))});
 assert.match(await (await fetch(base)).text(),/多轮生图/);
 let s=await api('/api/staged',{theme:'mogu',kind:'course'}),u='/api/staged/'+s.id;
 await api(u,{stage:1,action:'generate',mode:'mock'},400);
 s=await api(u,{stage:0,action:'generate',mode:'mock',count:2});assert.equal(s.stages[0].candidates.length,2);
 let scene=s.stages[0].candidates[0];s=await api(u,{stage:0,action:'select',candidate:scene.id});
 s=await api(u,{stage:1,action:'generate',mode:'mock',count:3,actions:['蹲下观察','举手互动']});let c=s.stages[1].candidates[0];assert.equal(c.parent,scene.id);assert.equal(c.sourceKind,'mock');assert.match(c.label,/未生成人物/);
 const image=Buffer.from(await (await fetch(base+scene.url)).arrayBuffer()).toString('base64');
 s=await api(u,{stage:1,action:'generate',mode:'import',images:[{name:'manual.png',data:'data:image/png;base64,'+image}],actions:['跑步']});let imported=s.stages[1].candidates.at(-1);assert.equal(imported.sourceKind,'import');assert.equal(imported.action,'跑步');
 s=await api(u,{stage:1,action:'select',candidate:imported.id});
 s=await api(u,{stage:2,action:'generate',mode:'typeset',title:'奇异的蘑菇',subtitle:'探索知识',cta:'点我开通',style:'light'});let final=s.stages[2].candidates[0];assert.equal(final.parent,imported.id);assert.ok((await fetch(base+final.url)).ok);
 s=await api(u,{stage:2,action:'select',candidate:final.id});assert.ok(s.stages.every(t=>t.selected));
 s=await api(u,{stage:0,action:'select',candidate:s.stages[0].candidates[1].id});assert.equal(s.stages[1].selected,null);assert.equal(s.stages[2].selected,null);assert.equal(s.stages[2].candidates.length,1);
 await api(u,{stage:1,action:'select',candidate:imported.id},400);await api(u,{stage:1,action:'generate',mode:'api'},400);
 s=await api(u);assert.equal(s.stages[0].candidates.length,2);console.log('PASS: 三轮、手工导入、占位标记、文字真实排版、确认门控、历史保留、父图变更失效及无API保护');
}finally{child.kill()}
