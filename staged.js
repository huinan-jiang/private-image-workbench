import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';

const names=['场景生成','人物重绘','文字排版'];
const actionDefaults=['男孩蹲下观察主题物体，猴子在旁指向发现，神情好奇','男孩伸手介绍场景中的知识点，猴子侧身仔细聆听，神情惊喜','男孩和猴子自然行走探索，人物分处画面两侧，表情开心','男孩手持观察工具认真探索，猴子在一旁做出回应','男孩转身向猴子招手，猴子举起手回应，身体方向与前几张不同'];
const clean=(s,max=10000)=>String(s??'').slice(0,max);
const esc=s=>clean(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const clamp=(n,a,b,d)=>Number.isFinite(+n)?Math.max(a,Math.min(b,Math.round(+n))):d;
const provider=()=>({key:process.env.MODAI_API_KEY,cookie:process.env.MODAI_COOKIE,base:process.env.MODAI_BASE_URL,upload:process.env.MODAI_UPLOAD_URL,model:process.env.MODAI_MODEL||'doubao-seedream-4.5'});
const agentPlan=()=>({key:process.env.AGENT_API_KEY,base:(process.env.ARK_BASE_URL||'https://ark.cn-beijing.volces.com/api/plan/v3').replace(/\/+$/,''),model:process.env.ARK_IMAGE_MODEL||'doubao-seedream-5.0-flash'});
const ready=()=>{const a=agentPlan();return !!a.key};
const modelName=()=>agentPlan().model;
const timeoutMs=()=>clamp(process.env.ARK_IMAGE_TIMEOUT_MS,1000,1800000,600000);
const timeout=()=>AbortSignal.timeout(timeoutMs());
const timedOut=e=>['TimeoutError','AbortError'].includes(e?.name);
async function upstream(label,fn){
 try{return await fn()}catch(e){
  if(timedOut(e))throw Error(label+'超过 '+Math.round(timeoutMs()/1000)+' 秒，已停止等待。上游可能已受理，请核对用量后再手动重试。');
  throw e;
 }
}
async function upload(file,p){
 const f=new FormData();f.append('file',new Blob([await fs.readFile(file)],{type:'image/'+(file.endsWith('.jpg')||file.endsWith('.jpeg')?'jpeg':'png')}),path.basename(file));let u=new URL(p.upload);
 let r=await fetch(u,{method:'POST',body:f,headers:{cookie:p.cookie,origin:u.origin,referer:u.origin+'/'},signal:timeout()});if(!r.ok)throw Error('素材上传失败：HTTP '+r.status);let d=await r.json();if(!d.success||!d.url)throw Error('素材上传未返回 URL');return d.url;
}
async function makeSingleReference(refs){
 // Seedream 5.0 Flash accepts one input image for image-to-image. When the
 // workflow has multiple references, compose them into one clearly separated
 // reference board instead of sending an unsupported image array.
 const buffers=[];
 for(const file of refs){
  const b=await sharp(file,{limitInputPixels:30000000}).resize({width:1000,height:1000,fit:'inside',withoutEnlargement:true}).png().toBuffer();
  buffers.push(b);
 }
 if(!buffers.length)return null;
 if(buffers.length===1)return buffers[0];
 const cellW=1024,cellH=1024,cols=buffers.length===2?2:3,rows=Math.ceil(buffers.length/cols);
 const composites=[];
 for(let i=0;i<buffers.length;i++){
  const x=(i%cols)*cellW,y=Math.floor(i/cols)*cellH;
  const fit=await sharp(buffers[i]).resize(cellW-32,cellH-32,{fit:'contain',background:'#ffffff'}).png().toBuffer();
  composites.push({input:fit,left:x+16,top:y+16});
 }
 return sharp({create:{width:cols*cellW,height:rows*cellH,channels:3,background:'#f4f4f4'}}).composite(composites).png().toBuffer();
}
async function generate(prompt,refs,w,h,progress=async()=>{}){
 const a=agentPlan();
 if(!a.key)throw Error('未配置 Agent Plan 专属 API Key。请在项目根目录 .env 中设置 AGENT_API_KEY。');
 await progress("正在准备参考图");
 const reference=await makeSingleReference(refs);
 const payload={model:a.model,prompt:prompt+'\n横向5:4画幅。',size:'2K',response_format:'b64_json',watermark:true,output_format:'png'};
 if(reference)payload.image='data:image/png;base64,'+reference.toString('base64');
 await progress('已开始请求火山方舟，等待模型返回');
 const data=await upstream('模型请求',async()=>{
 const res=await fetch(a.base+'/images/generations',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+a.key},body:JSON.stringify(payload),signal:timeout()});
 if(!res.ok){let detail='';try{const err=await res.json();detail=err.error?.message||err.message||JSON.stringify(err)}catch{detail=await res.text().catch(()=> '')}throw Error('火山方舟 Agent Plan 调用失败（HTTP '+res.status+'）'+(detail?'：'+String(detail).slice(0,700):'。请检查 Agent Plan Key、模型权限和请求参数。'));}
 return await res.json();
 });
 await progress("模型已返回，正在处理图片");
 const entry=data.data?.[0];if(!entry)throw Error('Agent Plan 未返回图片数据。');let bytes;
 if(entry.b64_json)bytes=Buffer.from(entry.b64_json,'base64');else if(entry.url){bytes=await upstream('图片下载',async()=>{const r=await fetch(entry.url,{signal:timeout()});if(!r.ok)throw Error('下载模型结果失败：HTTP '+r.status);return Buffer.from(await r.arrayBuffer())})}else throw Error('Agent Plan 返回结果中没有 b64_json 或 url。');
 return sharp(bytes,{limitInputPixels:30000000}).resize(w,h,{fit:'contain',background:'#fff'}).png().toBuffer();
}
function sceneMock(w,h,index){
 let pal=[['#98cee4','#f2e5a8','#619b75','#3d7961'],['#b4c8ee','#f6d7a8','#7b9eb3','#52828f'],['#96c9c2','#d3e7b2','#7cba92','#477e6f'],['#c5b9e8','#f6d7b4','#a091b7','#6b779d']][index%4];
 let svg='<svg width="'+w+'" height="'+h+'" viewBox="0 0 1000 800"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="'+pal[0]+'"/><stop offset="1" stop-color="'+pal[1]+'"/></linearGradient></defs><rect width="1000" height="800" fill="url(#sky)"/><circle cx="'+(750-index%3*150)+'" cy="240" r="80" fill="#fff" opacity=".5"/><path d="M0 510 Q200 340 400 540 T800 485 T1000 510 V800 H0Z" fill="'+pal[2]+'"/><path d="M0 660 Q250 535 530 655 T1000 635 V800 H0Z" fill="'+pal[3]+'"/><path d="M490 800 Q670 620 550 540 Q780 650 700 800Z" fill="#f5e7c5" opacity=".75"/></svg>';
 return sharp(Buffer.from(svg)).png().toBuffer();
}
async function typography(buf,w,h,config){
 const title=clean(config.title,40),sub=clean(config.subtitle,60),cta=clean(config.cta,22),style=['dark','light'].includes(config.style)?config.style:'dark';
 const tf=Math.min(w*.083,w*.85/Math.max(1,[...title].length)),sf=Math.min(w*.041,w*.82/Math.max(1,[...sub].length)),cf=Math.min(w*.042,w*.47/Math.max(1,[...cta].length));
 const foreground=style==='light'?'#1f4a3d':'#fff',background=style==='light'?'#fff9e9':'#18554a';
 const font='Microsoft YaHei, PingFang SC, Noto Sans CJK SC, sans-serif';
 const svg='<svg width="'+w+'" height="'+h+'"><g text-anchor="middle" font-family="'+font+'" font-weight="bold"><rect x="'+w*.065+'" y="'+h*.065+'" width="'+w*.87+'" height="'+h*.22+'" rx="'+w*.032+'" fill="'+background+'" opacity=".97"/><text x="'+w/2+'" y="'+h*.165+'" font-size="'+tf+'" fill="'+foreground+'">'+esc(title)+'</text><text x="'+w/2+'" y="'+h*.235+'" font-size="'+sf+'" fill="'+foreground+'">'+esc(sub)+'</text>'+(cta?'<rect x="'+w*.28+'" y="'+h*.855+'" width="'+w*.44+'" height="'+h*.09+'" rx="'+h*.035+'" fill="#ef8748"/><text x="'+w*.5+'" y="'+h*.913+'" font-size="'+cf+'" fill="#fff">'+esc(cta)+'</text>':'')+'</g></svg>';
 return sharp(buf).resize(w,h,{fit:'contain',background:'#fff'}).composite([{input:Buffer.from(svg),top:0,left:0}]).png().toBuffer();
}
async function readImported(data,w,h){const m=String(data||'').match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);if(!m)throw Error('请导入 PNG、JPEG 或 WebP');let b=Buffer.from(m[2],'base64');if(b.length>6*1024*1024)throw Error('单张图不能超过 6 MB');return sharp(b,{limitInputPixels:30000000}).resize(w,h,{fit:'contain',background:'#fff'}).png().toBuffer()}

export async function stagedRoutes({out,source,themes,assets,body,json,watermark}){
 const states=new Map(),locks=new Set();
 const dir=s=>path.join(out,s.id);
 const save=async s=>{s.updated=new Date().toISOString();const f=path.join(dir(s),'staged.json'),tmp=f+'.tmp';await fs.writeFile(tmp,JSON.stringify(s,null,2));await fs.rename(tmp,f)};
 const log=(s,msg)=>s.logs.push({time:new Date().toISOString(),msg});
 for(const id of await fs.readdir(out)){
  let s;try{s=JSON.parse(await fs.readFile(path.join(out,id,'staged.json'),'utf8'))}catch{continue}
  if(s.generation?.status==='running'){
   Object.assign(s.generation,{status:'interrupted',step:'服务已重启，任务中断',error:'已保存的候选图可继续使用；未完成请求不会自动重试。',finishedAt:new Date().toISOString()});
   log(s,'服务重启，后台任务已中断，不自动重试');await save(s);
  }
  states.set(s.id,s);
 }
 const ref=p=>path.join(source,p);
 const chosen=(s,n)=>s.stages[n]?.candidates.find(c=>c.id===s.stages[n].selected);
 const unlink=(s,n)=>{for(let i=n;i<3;i++)s.stages[i].selected=null};
 const currentParent=(s,n)=>n===0?null:chosen(s,n-1)?.id;
 const list=()=>[...states.values()].sort((a,b)=>b.updated.localeCompare(a.updated)).map(s=>({id:s.id,title:s.config.title,updated:s.updated,progress:s.stages.filter(x=>x.selected).length,generation:s.generation??null}));
 function makePrompts(s){
  return [
   '生成 '+s.config.scene+' 的精美儿童百科3D卡通场景背景。只生成环境、自然物、建筑、知识主题道具。不要出现人类、猴子、IP形象、文字、数字或按钮。上方约25%与底部约15%留作后续文字和按钮，中下部留出人物活动空间。参考图仅用于主题和画风，移除原图人物和文字。',
   '对选中的场景图进行图生图重绘。参考图1是上一轮确认的场景，必须保留其主体、透视、色调、镜头和构图；参考图2小男孩、参考图3猴子，仅参考两者IP造型、服装、配色和身份，不复制参考图的固定姿势。结合环境重新绘制两个角色的动作、表情、视线、比例、站位与互动，保持光影和接地关系，避免拼贴感，人物手脚完整、动作符合常理。保留顶部和底部留白，不生成任何文字。',
   '精确排版大标题、小标题和按钮，沿用已确认的人物场景，不重新生成画面。'
  ];
 }
 return async(req,res,p)=>{
  if(!p.startsWith('/api/staged'))return false;
  if(p==='/api/staged/status'){json(res,{configured:ready(),model:modelName(),provider:ready()?'火山方舟 Agent Plan':'未配置',apiMode:'agent-plan',baseUrl:agentPlan().base,actions:actionDefaults});return true}
  if(p==='/api/staged'&&req.method==='GET'){json(res,list());return true}
  if(p==='/api/staged'&&req.method==='POST'){
   const b=await body(req),theme=themes.find(t=>t.id===b.theme)||themes[0];
   const kind=b.kind==='member'?'member':'course',w=2600,h=2080;
   const config={kind,theme:theme.id,title:clean(b.title??(kind==='course'?theme.title:'新人首月59元'),40),subtitle:clean(b.subtitle??(kind==='course'?theme.subtitle:'连续包月首月直降50元'),60),cta:clean(b.cta??(kind==='course'?'点我0.1元开通':'点我开通'),22),scene:clean(b.scene||theme.scene,2000),style:'dark',w,h,themeRef:'小课包群发图/'+theme.referenceImage};
   let s={id:randomUUID(),created:new Date().toISOString(),updated:new Date().toISOString(),config,stages:names.map((name,i)=>({name,index:i,candidates:[],selected:null})),logs:[]};s.prompts=makePrompts(s);await fs.mkdir(dir(s),{recursive:true});states.set(s.id,s);await save(s);json(res,s);return true;
  }
  const id=p.split('/')[3],s=states.get(id);if(!s)throw Error('未找到多轮任务');
  if(req.method==='GET'){json(res,s);return true}
  if(req.method!=='POST')throw Error('不支持的操作');if(locks.has(id))throw Error('任务正在运行，请稍后');locks.add(id);
  let background=false;
  try{
   const b=await body(req),n=Number(b.stage);if(![0,1,2].includes(n))throw Error('无效轮次');
   const st=s.stages[n],parent=currentParent(s,n);if(n>0&&!parent)throw Error('请先确认上一轮的候选图');
   if(b.action==='select'){
    let c=st.candidates.find(x=>x.id===b.candidate);if(!c||c.parent!==parent)throw Error('候选图不属于当前输入分支');if(st.selected!==c.id){unlink(s,n);st.selected=c.id;s.logs.push({time:new Date().toISOString(),msg:'确认 '+names[n]+' · '+c.id.slice(0,8)})}
   }else if(b.action==='generate'){
    let mode=b.mode||'mock',cnt=n===2?1:clamp(b.count,1,5,2);
    if(n===2)mode='typeset';if(n===1&&mode==='mock')cnt=1;
    if(!['mock','import','api','typeset'].includes(mode))throw Error('生成模式无效');if(mode==='api'&&!ready())throw Error('未配置真实 API');
    const prompt=clean(b.prompt??s.prompts[n],20000),base=chosen(s,n-1),w=s.config.w,h=s.config.h;
    let imports=Array.isArray(b.images)?b.images.slice(0,5):[];if(mode==='import'){if(!imports.length)throw Error('请先选择图片');cnt=imports.length}
    let actions=(Array.isArray(b.actions)?b.actions:actionDefaults).map(a=>clean(a,500));if(!actions.length)actions=actionDefaults;
    const isApi=mode==='api';
    const g=isApi?{id:randomUUID(),stage:n,status:'running',total:cnt,completed:0,current:1,step:'正在准备参考图',startedAt:new Date().toISOString(),error:null}:null;
    const progress=async step=>{if(g){g.step=step;await save(s)}};
    const execute=async()=>{
    let results=[];
    for(let i=0;i<cnt;i++){
     if(g){g.current=i+1;await progress('正在准备第 '+(i+1)+' 张参考图')}
     const cid=randomUUID(),name=cid+'.png',preview=cid+'_preview.png';let buf,label,usedPrompt=prompt,sourceKind;
     if(n===2){
      const c={title:clean(b.title??s.config.title,40),subtitle:clean(b.subtitle??s.config.subtitle,60),cta:clean(b.cta??s.config.cta,22),style:b.style==='light'?'light':'dark'};
      buf=await typography(await fs.readFile(path.join(dir(s),base.file)),w,h,c);label='代码排版';sourceKind=base.sourceKind==='mock'?'mock':'typeset';usedPrompt=JSON.stringify(c);
     }else if(mode==='import'){
      buf=await readImported(imports[i].data,w,h);label='手工导入 · '+clean(imports[i].name,100);sourceKind='import';if(n===1)usedPrompt+='\n本候选动作：'+(actions[i]||actionDefaults[i%5]);
     }else if(mode==='api'){
      const refs=n===0?[ref(s.config.themeRef)]:[path.join(dir(s),base.file),...assets.map(ref)];
      if(n===1)usedPrompt+='\n本候选动作：'+(actions[i]||actionDefaults[i%5]);
      else usedPrompt+='\n构图方案：'+['开阔全景，主体居中远置','略低视角的探索路径，有清晰前景与远景','自然侧视角，知识物件位于画面两侧','平视开阔环境，主题物件分布有层次','纵深视角，留出人物探索空间'][i%5]+'。';
      buf=await generate(usedPrompt,refs,w,h,progress);label='AI 生成';sourceKind='api';
     }else if(n===0){
      buf=await sceneMock(w,h,i+(st.candidates.length%4));label='离线场景占位';sourceKind='mock';
     }else{
      buf=await fs.readFile(path.join(dir(s),base.file));label='未生成人物 · 流程占位';sourceKind='mock';usedPrompt+='\n待模型执行动作：'+actions.join('；');
     }
     await fs.writeFile(path.join(dir(s),name),buf);await fs.writeFile(path.join(dir(s),preview),sourceKind==='mock'?await watermark(buf):buf);
     const candidate={id:cid,parent:parent??null,file:name,url:'/runs/'+s.id+'/'+preview,label,sourceKind,prompt:usedPrompt,created:new Date().toISOString(),action:n===1?(actions[i]||actionDefaults[i%5]):null};
     results.push(candidate);
     if(g){if(g.completed===0)unlink(s,n);st.candidates.push(candidate);g.completed++;g.step="第 "+g.completed+" 张已保存";log(s,names[n]+" · 第 "+g.completed+"/"+cnt+" 张已保存");await save(s)}
    }
    if(!g){st.candidates.push(...results);s.prompts[n]=prompt;unlink(s,n)}
    log(s,names[n]+' 新增 '+results.length+' 张（'+mode+'），待人工确认');
    };
    if(g){
     s.generation=g;s.prompts[n]=prompt;log(s,names[n]+' 后台任务已启动，共 '+cnt+' 张');await save(s);
     json(res,s,202);background=true;
     setImmediate(async()=>{
      try{await execute();Object.assign(g,{status:'completed',step:'全部候选图已保存',finishedAt:new Date().toISOString()})}
      catch(e){Object.assign(g,{status:'failed',step:'生成未全部完成',error:clean(e.message||String(e),1000),finishedAt:new Date().toISOString()});log(s,'生成失败：'+g.error)}
      finally{try{await save(s)}catch(e){console.error('后台任务保存失败',e.message)}locks.delete(id)}
     });
     return true;
    }
    await execute();
    if(s.generation?.stage===n)delete s.generation;
   }else throw Error('无效操作');
   await save(s);json(res,s);return true;
  }finally{if(!background)locks.delete(id)}
 }
}
