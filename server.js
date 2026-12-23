import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import sharp from 'sharp';
import {stagedRoutes} from './staged.js';
import {themes,characterImages} from './source/小课包群发图/themes.js';
import sale from './source/活动海报图/templates/售卖页.js';
import summer from './source/活动海报图/activities/7月暑期知识狂欢节.js';
import school from './source/活动海报图/activities/8月开学季.js';
import old from './source/活动海报图/activities/7月百科周年庆.js';
import {composeHeader,composeBenefit1,composeBenefit2,composeBenefit3,composeRules} from './source/活动海报图/lib/composer.js';
import {verticalConcat,sliceLongImage,standardizeAll,trimEdges} from './source/活动海报图/lib/image-process.js';
import {overlaySubtitle} from './source/小课包群发图/lib/overlay.js';
import {buildPrompt,buildPyqPrompt,buildQunfaPrompt,scenes} from './prompts.js';

const ROOT=path.dirname(fileURLToPath(import.meta.url)), source=path.join(ROOT,'source'), out=path.join(ROOT,'runs');
// Load project-local .env without an extra dependency. Existing Windows environment variables take precedence.
try {
 const envText=await fs.readFile(path.join(ROOT,'.env'),'utf8');
 for (const line of envText.split(/\r?\n/)) {
  const m=line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
  if (!m || m[1].startsWith('#') || process.env[m[1]]!==undefined) continue;
  let value=m[2];
  if ((value.startsWith('\"') && value.endsWith('\"')) || (value.startsWith("'") && value.endsWith("'"))) value=value.slice(1,-1);
  process.env[m[1]]=value;
 }
} catch (e) { if (e.code!=='ENOENT') console.warn('读取 .env 失败：'+e.message); }
const course='小课包群发图', member='会员素材', poster='活动海报图';
const assets=characterImages.map(x=>course+'/'+x);
const sampleNames=['新课_01.jpg','新课_02.png','新课_03.png','新课_04.jpg','新课_05.jpg','新课_06.jpg','新课_07.jpg'];
const samples=sampleNames.map(x=>poster+'/sample/'+x);
const blanks=['header','benefit1','benefit2','benefit3','rules'].map(x=>poster+'/templates/blanks/blank_'+x+'.png');
const fixed=['monkey_film.png','rights_card.jpg','qrcode.png'].map(x=>member+'/assets/'+x);
const activities=[{id:'summer',label:'7月暑期知识狂欢节',data:summer},{id:'school',label:'8月开学季',data:school},{id:'old',label:'7月百科周年庆（完整分段配置）',data:old}];
export const catalog={themes:themes.map(t=>({...t,refs:[...assets,course+'/'+t.referenceImage]})),activities,scenes,fixed,samples};
const bounded=(v,lo,hi,d)=>Number.isFinite(+v)?Math.min(hi,Math.max(lo,Math.round(+v))):d;
const dateStr=d=>d.toISOString().slice(0,10);
function dates(start,days){const d=new Date(start+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!Number.isFinite(+d)||dateStr(d)!==start)throw Error('日期格式不正确');return Array.from({length:days},(_,i)=>dateStr(new Date(+d+86400000*i)))}
function fileRef(rel){const p=path.resolve(source,rel);if(!p.startsWith(source+path.sep))throw Error('非法素材路径');return p}
function xml(s){return String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[x]))}
export function plan(p){
 let tasks=[], count=bounded(p.count,1,5,3);
 if(p.workflow==='course'){
  const selected=p.theme==='all'?themes:themes.filter(t=>t.id===p.theme);
  if(!selected.length)throw Error('请选择课程主题');
  tasks=selected.map(t=>({id:t.id,label:t.title,refs:[...assets,course+'/'+t.referenceImage],prompt:buildPrompt({...t,...(selected.length===1&&p.courseData?p.courseData:{})},count),sample:course+'/'+t.referenceImage,width:2600,height:2080,count,overlay:t.overlaySubtitle?t.subtitle:null}));
 }else if(p.workflow==='member'){
  let selected=[...scenes];for(let i=selected.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[selected[i],selected[j]]=[selected[j],selected[i]]}
  const pyq=p.channel==='pyq';
  tasks=dates(p.start,bounded(p.days,1,14,7)).map((day,i)=>({id:day,label:day+' · '+(p.scene||selected[i]),refs:pyq?[]:assets,prompt:(pyq?buildPyqPrompt:buildQunfaPrompt)(p.scene||selected[i],count),sample:course+'/'+themes[i%themes.length].referenceImage,width:pyq?2048:2600,height:pyq?3072:2080,count,pyq}));
 }else if(p.workflow==='poster'){
  let data=p.activityData||activities.find(a=>a.id===p.activity)?.data;if(!data)throw Error('请选择活动');
  if(p.method==='compose'){
   if(!data.skus?.length||!data.physicalGift||!Array.isArray(data.benefits)||!Array.isArray(data.rules))throw Error('代码合成模式需要 SKU、赠品、权益及规则数据');
   tasks=[{id:'hero',label:'头图商品素材',prompt:'在纯白背景上生成商品组合展示图：'+data.heroProducts+'。3D 渲染，居中，不要文字。',width:1024,height:1024,count:1,refs:[],sample:fixed[0]},{id:'gift',label:'赠品展示素材',prompt:'纯白背景商品展示：'+data.physicalGift.name+'；'+data.physicalGift.description+'。不要文字。',width:1024,height:1024,count:1,refs:[],sample:fixed[1]}];
  }else{
   const segs=data.template?sale.segments.map((s,i)=>({...s,prompt:s.buildPrompt(data),refs:[blanks[i]]})):data.segments;
   if(!segs?.length)throw Error('活动没有分段配置');
   tasks=segs.map((s,i)=>{const [width,height]=(s.size||data.defaultSize||'1088x1344').split('x').map(Number);return {id:'seg'+(i+1),label:s.label,prompt:[data.promptPrefix,s.prompt,data.promptSuffix].filter(Boolean).join('\n'),refs:data.template?s.refs:[samples[0],samples[i]||samples[0]],sample:blanks[i]||samples[i%samples.length],width,height,count:1,trimTop:s.trimTop,trimBottom:s.trimBottom}});
  }
 }else throw Error('无效工作流');
 return tasks;
}
const jobs=new Map();
await fs.mkdir(out,{recursive:true});
for(const id of await fs.readdir(out)){try{const j=JSON.parse(await fs.readFile(path.join(out,id,'job.json'),'utf8'));if(j.status==='running'||j.status==='queued')j.status='interrupted';jobs.set(id,j)}catch{}}
async function save(j){await fs.writeFile(path.join(out,j.id,'job.json'),JSON.stringify(j,null,2))}
function log(j,msg){j.logs.push({time:new Date().toISOString(),msg});}
const imageURL=(id,name)=>'/runs/'+id+'/'+encodeURIComponent(name);
async function mock(t,idx){
 // 离线使用真实参考或无内容背景，绝不伪装为模型绘制。
 if(t.pyq){
  const palettes=[['#75B5D8','#FBE6AF'],['#8BB9A0','#F8D77F'],['#7D9BCB','#F8C5BB']];const [a,b]=palettes[idx%3];
  const svg='<svg width="'+t.width+'" height="'+t.height+'"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="'+a+'"/><stop offset="1" stop-color="'+b+'"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="1650" cy="620" r="280" fill="#ffffff" opacity=".35"/><path d="M0 2400 Q 650 1600 1300 2350 T 2048 2100 V3072 H0Z" fill="#fff" opacity=".25"/><g font-family="Microsoft YaHei,Noto Sans CJK SC,sans-serif" text-anchor="middle" font-weight="bold" fill="#684020"><text x="1024" y="280" font-size="150">会员首月59元</text><text x="1024" y="460" font-size="115">畅看百科全部主题</text></g></svg>';
  return sharp(Buffer.from(svg)).png().toBuffer();
 }
 return sharp(fileRef(t.sample)).resize(t.width,t.height,{fit:'contain',background:'#f4f1ea'}).png().toBuffer();
}
async function watermark(buf){const m=await sharp(buf).metadata(),w=m.width,h=m.height,fh=Math.max(24,Math.round(w/29));const svg=Buffer.from('<svg width="'+w+'" height="'+h+'"><rect x="0" y="0" width="'+w+'" height="'+(fh*1.7)+'" fill="#172525" opacity=".9"/><text x="'+Math.round(w/2)+'" y="'+Math.round(fh*1.2)+'" text-anchor="middle" fill="#fff" font-size="'+fh+'" font-family="sans-serif" font-weight="bold">OFFLINE SIMULATION · NOT AI GENERATED</text></svg>');return sharp(buf).composite([{input:svg,top:0,left:0}]).png().toBuffer()}
async function pyqCompose(buf){
 const W=2048,H=3072;
 const a=await sharp(fileRef(fixed[0])).resize({width:900}).png().toBuffer();
 const b=await sharp(fileRef(fixed[1])).resize({height:750}).png().toBuffer();const bm=await sharp(b).metadata();
 const c=await sharp(fileRef(fixed[2])).resize(320,320).png().toBuffer();
 return sharp(buf).resize(W,H,{fit:'cover'}).composite([{input:a,left:50,top:Math.round(H*.38)},{input:b,left:W-bm.width-80,top:Math.round(H*.32)},{input:c,left:Math.round((W-320)/2-200),top:H-320-120}]).png().toBuffer()
}
async function run(j){
 try{
  j.status='running';await save(j);const dir=path.join(out,j.id);let raw=[];
  for(const t of j.tasks){
   log(j,'读取素材 · '+t.label);for(const r of t.refs)await fs.access(fileRef(r));if(j.extraRefs?.length)log(j,'已保存 '+j.extraRefs.length+' 张额外参考图（离线不上传 OSS）');log(j,'组装 Prompt · '+t.label);
   for(let i=0;i<t.count;i++){
    log(j,'离线模拟生成 '+(i+1)+'/'+t.count+'（不调用模型）');
    let b=await mock(t,i);let name=t.id+'_'+(i+1);
    const rawName=name+'_raw.png';await fs.writeFile(path.join(dir,rawName),await watermark(b));
    if(t.pyq){log(j,'Sharp 合成猴子、权益卡、二维码');b=await pyqCompose(b)}
    if(t.overlay){const tmp=path.join(dir,name+'_tmp.png');await fs.writeFile(tmp,b);await overlaySubtitle(tmp,t.overlay,tmp+'.png');b=await fs.readFile(tmp+'.png');await fs.unlink(tmp);await fs.unlink(tmp+'.png')}
    raw.push(b);const final=name+'.png';await fs.writeFile(path.join(dir,final),await watermark(b));
    j.results.push({name:final,url:imageURL(j.id,final),raw:imageURL(j.id,rawName),label:t.label,task:t.id,rating:0,selected:false});j.done++;await save(j);
   }
  }
  if(j.params.workflow==='poster'){
   const data=j.params.activityData||activities.find(a=>a.id===j.params.activity).data;let segments;
   if(j.params.method==='compose'){
    log(j,'调用原 composer.js：合成五段海报（商品为离线占位素材）');
    segments=[await composeHeader(data,raw[0]),await composeBenefit1(data),await composeBenefit2(data,raw[1]),await composeBenefit3(data),await composeRules(data)];
   }else{
    log(j,'统一边框、裁切边缘');segments=await standardizeAll(raw,data.border||sale.defaults.border);segments=await Promise.all(segments.map((b,i)=>trimEdges(b,i===0?0:(j.tasks[i].trimTop??data.trimOverlap??0),i===segments.length-1?0:(j.tasks[i].trimBottom??data.trimOverlap??0))));
   }
   for(let i=0;i<segments.length;i++){const n='segment_'+(i+1)+'.png';await fs.writeFile(path.join(dir,n),await watermark(segments[i]));j.results.push({name:n,url:imageURL(j.id,n),label:'海报段落 '+(i+1),rating:0,selected:false})}
   const long=path.join(dir,'long.jpg');await verticalConcat(segments,long);const marked=await watermark(await fs.readFile(long));await sharp(marked).jpeg({quality:95}).toFile(path.join(dir,'long_final.jpg'));j.results.unshift({name:'long_final.jpg',url:imageURL(j.id,'long_final.jpg'),label:'完整售卖长图',rating:0,selected:false});
   log(j,'按固定高度切图');let sliced=await sliceLongImage(long,data.sliceHeight||1088,dir,'slice');for(const s of sliced){const marked=await watermark(await fs.readFile(s));await sharp(marked).jpeg({quality:95}).toFile(s+'.marked');await fs.rename(s+'.marked',s);const n=path.basename(s);j.results.push({name:n,url:imageURL(j.id,n),label:'渠道切图',rating:0,selected:false})}await fs.unlink(long);
  }
  j.status='completed';log(j,'流程完成：离线模拟，无 API 消耗');
 }catch(e){j.status='failed';log(j,'错误：'+e.message)}finally{await save(j)}
}
async function body(req){let chunks=[],size=0;for await(const c of req){size+=c.length;if(size>32*1024*1024)throw Error('请求过大');chunks.push(c)}return JSON.parse(Buffer.concat(chunks).toString()||'{}')}
function json(res,data,code=200){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
async function serve(res,base,rel){const p=path.resolve(base,rel);if(!p.startsWith(base+path.sep))throw Error('路径无效');const data=await fs.readFile(p);const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpeg':'image/jpeg','.jpg':'image/jpeg'};res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream'});res.end(data)}
const handleStaged=await stagedRoutes({out,source,themes,assets,body,json,watermark});
const server=http.createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost'),p=decodeURIComponent(u.pathname);
 
const allowedOrigins = new Set([
  'http://127.0.0.1:' + PORT,
  'http://localhost:' + PORT,
  'https://private-image-workbench-production.up.railway.app'
]);

const origin = req.headers.origin;

if (
  req.method === 'POST' &&
  origin &&
  !allowedOrigins.has(origin)
) {
  return json(res, { error: '禁止跨站请求' }, 403);
}
 if(await handleStaged(req,res,p))return;
 if(p==='/api/catalog')return json(res,catalog);
 if(p==='/api/plan'&&req.method==='POST')return json(res,plan(await body(req)));
 if(p==='/api/jobs'&&req.method==='GET')return json(res,[...jobs.values()].reverse().map(({id,status,created,params,done,total})=>({id,status,created,params,done,total})));
 if(p==='/api/jobs'&&req.method==='POST'){
 const b=await body(req);if(b.params.mode!=='offline')throw Error('当前版本仅离线模拟，尚未接入真实 API');
 const original=plan(b.params);let tasks=original.map((t,i)=>({...t,prompt:String(b.prompts?.[i]??t.prompt).slice(0,30000)}));
 if(b.taskId&&b.params.workflow!=='poster')tasks=tasks.filter(t=>t.id===b.taskId);if(!tasks.length)throw Error('无有效任务');
 // 会员场景以预览任务为准，避免预览和执行时再次随机。
 if(b.params.workflow==='member'&&Array.isArray(b.preview)){tasks=tasks.map(t=>{const v=b.preview.find(x=>x.id===t.id);return v?{...t,label:String(v.label).slice(0,250)}:t})}
 const id=randomUUID(),j={id,status:'queued',created:new Date().toISOString(),params:b.params,tasks,logs:[],results:[],done:0,total:tasks.reduce((s,t)=>s+t.count,0)};
 await fs.mkdir(path.join(out,id));
 const uploads=Array.isArray(b.extraRefs)?b.extraRefs.slice(0,5):[];j.extraRefs=[];for(let i=0;i<uploads.length;i++){const match=String(uploads[i].data||'').match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);if(!match)throw Error('仅支持 PNG/JPG/WebP 参考图');const buffer=Buffer.from(match[2],'base64');if(buffer.length>6*1024*1024)throw Error('单张参考图不能超过 6 MB');const name='extra_'+(i+1)+'.png';await sharp(buffer,{limitInputPixels:30000000}).resize({width:2600,height:3072,fit:'inside',withoutEnlargement:true}).png().toFile(path.join(out,id,name));j.extraRefs.push({name:String(uploads[i].name).slice(0,180),url:imageURL(id,name)})}jobs.set(id,j);await save(j);json(res,j);run(j).catch(console.error);return;
 }
 if(p.startsWith('/api/jobs/')){const j=jobs.get(p.split('/')[3]);if(!j)return json(res,{error:'未找到任务'},404);
 if(req.method==='POST'){const b=await body(req);const r=j.results.find(x=>x.name===b.name);if(!r)throw Error('未找到图片');if(b.rating!==undefined)r.rating=bounded(b.rating,0,5,0);if(b.selected!==undefined)r.selected=!!b.selected;if(b.note!==undefined)r.note=String(b.note).slice(0,500);await save(j)}
 return json(res,j)}
 if(p.startsWith('/assets/'))return await serve(res,source,p.slice(8));
 if(p.startsWith('/runs/'))return await serve(res,out,p.slice(6));
 if(p==='/')return await serve(res,path.join(ROOT,'public'),'staged.html');
 return await serve(res,path.join(ROOT,'public'),p.slice(1));
 }catch(e){if(!res.headersSent)json(res,{error:e.message},400);else res.end()}});

const PORT = Number(process.env.PORT) || 8765;
const HOST = process.env.PORT ? '0.0.0.0' : '127.0.0.1';

if (process.env.WORKBENCH_TEST !== '1') {
  server.listen(PORT, HOST, () => {
    const url = `http://${HOST}:${PORT}`;
    console.log('图片工作台：' + url);

    if (process.platform === 'win32' && process.env.OPEN_BROWSER === '1') {
      const localUrl = 'http://127.0.0.1:' + PORT;
      const child = spawn('cmd.exe', ['/c', 'start', '', localUrl], {
        stdio: 'ignore',
        windowsHide: true
      });
      child.on('error', () => console.log('请手动打开 ' + localUrl));
    }
  });
}

