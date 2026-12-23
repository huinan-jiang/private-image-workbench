const $=x=>document.getElementById(x),e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const api=async(p,b)=>{let r=await fetch(p,b===undefined?{cache:'no-store',signal:AbortSignal.timeout(15000)}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b),...(b.mode==='api'?{signal:AbortSignal.timeout(20000)}:{})}),j;try{j=await r.json()}catch{throw Error('服务器未返回有效 JSON（HTTP '+r.status+'）')}if(!r.ok)throw Error(j.error||r.statusText);return j};
let catalog,status,state=null,stage=0,busy=false;
const names=['场景生成','人物重绘','文字排版'],desc=['纯环境 · 不含人物与文字','场景 + 两张 IP · 动作差异化','确认图 + 营销文字'];
const notify=s=>{$('toast').textContent=s;$('toast').style.display='block';clearTimeout(notify.timer);notify.timer=setTimeout(()=>$('toast').style.display='none',4000)};
function asset(p){return '/assets/'+p.split('/').map(encodeURIComponent).join('/')}
function show(url,label){$('dialogTitle').textContent=label;$('dialogBody').innerHTML='<img src="'+e(url)+'" alt="'+e(label)+'">';$('dialog').showModal()}
$('closeDialog').onclick=()=>$('dialog').close();
const selected=n=>state?.stages[n]?.candidates.find(c=>c.id===state.stages[n].selected);
function loadConfig(){let t=catalog.themes.find(t=>t.id===$('theme').value),m=$('kind').value==='member';$('titleInput').value=m?'新人首月59元':t.title;$('subtitleInput').value=m?'连续包月首月直降50元':t.subtitle;$('ctaInput').value=m?'点我开通':'点我0.1元开通';$('scene').value=t.scene}
function setView(id){for(const k of ['config','task','history'])$(k).hidden=k!==id}
$('newBtn').onclick=()=>{if(!busy)setView('config')};$('theme').onchange=loadConfig;$('kind').onchange=loadConfig;
$('createBtn').onclick=async()=>{try{$('createBtn').disabled=true;state=await api('/api/staged',{kind:$('kind').value,theme:$('theme').value,title:$('titleInput').value,subtitle:$('subtitleInput').value,cta:$('ctaInput').value,scene:$('scene').value});stage=0;setView('task');render()}catch(x){notify(x.message)}finally{$('createBtn').disabled=false}};
function inputCards(cards){return '<div class="stageInput">'+cards.map(c=>'<figure><img src="'+e(c.url)+'" alt="'+e(c.label)+'" data-preview="'+e(c.url)+'" data-label="'+e(c.label)+'"><figcaption>'+e(c.label)+'</figcaption></figure>').join('')+'</div>'}
function candidate(c,old=false){let sel=state.stages[stage].selected===c.id;return '<article class="candidate '+(sel?'chosen':'')+'"><img src="'+e(c.url)+'" data-preview="'+e(c.url)+'" data-label="'+e(c.label)+'"><div class="body"><h3>'+e(c.label)+'</h3>'+(c.action?'<p>'+e(c.action)+'</p>':'')+'<a href="'+e(c.url)+'" download>下载图片</a> · <button class="secondary detail" data-detail="'+e(c.id)+'" style="width:auto;margin:0;padding:3px 7px">记录</button>'+(old?'': '<button class="'+(sel?'secondary':'primary')+'" data-select="'+e(c.id)+'" '+(sel?'disabled':'')+'>'+(sel?'✓ 已确认':'选中并确认')+'</button>')+'</div></article>'}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function setBusy(value){
 busy=value;
 const running=state?.generation?.status==='running';
 for(const id of ['apiBtn','mockBtn','importBtn','typeBtn','nextBtn','newBtn','historyBtn','refreshHistory']){
  const el=$(id);if(el)el.disabled=value||(running&&['apiBtn','mockBtn','importBtn','typeBtn','nextBtn'].includes(id))||(id==='apiBtn'&&!status?.configured);
 }
 for(const el of document.querySelectorAll('[data-select]'))el.disabled=value||running||el.dataset.select===selected(stage)?.id;
}
function renderProgress(extra=''){
 const el=$('progressMsg'),g=state?.generation;
 if(!g||g.stage!==stage){el.textContent=extra;return}
 const elapsed=Math.max(0,Math.floor((new Date(g.finishedAt||Date.now()).getTime()-new Date(g.startedAt).getTime())/1000));
 const label={running:'正在生成',completed:'生成完成',failed:'生成失败',interrupted:'任务中断'}[g.status]||g.status;
 el.innerHTML='<div role="status" style="padding:12px;border:1px solid #b9d8c5;border-radius:8px;background:#f2faf5;color:#22513d"><strong>'+e(label)+' · '+g.completed+'/'+g.total+' 张</strong><progress style="width:100%;height:14px;accent-color:#23785c;display:block;margin:8px 0" max="'+g.total+'" value="'+g.completed+'"></progress><div>'+e(g.step)+(g.status==='running'?' · 第 '+g.current+'/'+g.total+' 张':'')+'</div><small>已用时 '+Math.floor(elapsed/60)+' 分 '+elapsed%60+' 秒</small>'+(g.error?'<p style="color:#a32929;overflow-wrap:anywhere">'+e(g.error)+'</p>':'')+(extra?'<p>'+e(extra)+'</p>':'')+(g.status==='running'?'<p>可关闭页面，稍后从任务历史继续查看；不要重复提交。</p>':'')+'</div>';
}
async function pollGeneration(){
 let errors=0;
 setBusy(true);
 try{
  while(state.generation?.status==='running'){
   await sleep(2000);
   try{state=await api('/api/staged/'+state.id);errors=0;render()}
   catch(x){errors++;renderProgress('暂时无法刷新，正在重连（'+errors+'/5）');if(errors>=5){renderProgress('连接中断。后台可能仍在运行，请从任务历史恢复查看，不要重复提交。');return false}}
  }
  if(state.generation?.status==='completed')notify('候选已保存，请人工确认');
  else if(state.generation?.error)notify(state.generation.error);
  return true;
 }finally{setBusy(false)}
}
function render(){
 $('taskTitle').textContent=state.config.title;
 $('stageNav').innerHTML=names.map((n,i)=>'<button class="stageTab '+(stage===i?'active':'')+'" data-stage="'+i+'" '+(i>0&&!selected(i-1)?'disabled':'')+'><b>'+(selected(i)?'✓':i+1)+'</b><div>'+n+'<small>'+desc[i]+'</small></div></button>').join('');
 $('stageNav').querySelectorAll('button').forEach(b=>b.onclick=()=>{if(!busy){stage=+b.dataset.stage;render()}});
 let st=state.stages[stage],prior=selected(stage-1),parent=stage===0?null:prior?.id,cur=st.candidates.filter(c=>c.parent===parent),old=st.candidates.filter(c=>c.parent!==parent);
 $('stageTitle').textContent=names[stage];$('stageState').textContent=selected(stage)?'已确认':cur.length?'待审核':'待执行';
 const t=catalog.themes.find(t=>t.id===state.config.theme);let cards=stage===0?[{url:asset(state.config.themeRef),label:'主题风格参考（只取场景）'}]:stage===1?[{url:prior?.url,label:'上一轮确认场景'},...t.refs.slice(0,2).map((p,i)=>({url:asset(p),label:i===0?'小男孩 IP（形象参考）':'猴子 IP（形象参考）'}))]:[{url:prior?.url,label:'第二轮已确认画面'}];
 $('inputRefs').innerHTML='<label>本轮输入</label>'+inputCards(cards);
 if(stage<2){
  $('promptControls').innerHTML='<label>本轮 Prompt（可修改）</label><textarea id="roundPrompt" rows="6">'+e(state.prompts[stage])+'</textarea>'+(stage===1?'<label style="margin-top:12px">人物动作方案（每行一张，逐张独立请求）</label><textarea id="actions" rows="5">'+e(status.actions.slice(0,3).join('\n'))+'</textarea><p class="minor">不复制人物素材原姿势；模型应重新绘制两位角色与场景的互动。</p>':'')+'<label style="margin-top:12px">候选数量</label><input id="count" type="number" min="1" max="5" value="3">';
  $('modeControls').innerHTML='<div class="modeRow"><button id="apiBtn" class="primary" '+(!status.configured?'disabled':'')+'>调用生图 API</button><button id="mockBtn" class="secondary">'+(stage===0?'生成离线场景':'仅测试流程（无人物）')+'</button></div><label>导入已生成的图片（最多5张，每张6MB）</label><input type="file" id="importFiles" accept="image/png,image/jpeg,image/webp" multiple><div class="modeRow"><button id="importBtn" class="secondary">导入本轮候选</button></div>';
  $('apiBtn').onclick=()=>generate('api');$('mockBtn').onclick=()=>generate('mock');$('importBtn').onclick=()=>generate('import');
 }else{
  let last=cur.at(-1),c;try{c=last?JSON.parse(last.prompt):state.config}catch{c=state.config}
  $('promptControls').innerHTML='<label>大标题</label><input id="textTitle" maxlength="40" value="'+e(c.title)+'"><label style="margin-top:12px">副标题</label><input id="textSub" maxlength="60" value="'+e(c.subtitle)+'"><label style="margin-top:12px">按钮文字</label><input id="textCta" maxlength="22" value="'+e(c.cta)+'"><label style="margin-top:12px">标题底色</label><select id="style"><option value="dark">深绿底 / 白字</option><option value="light">浅米底 / 深绿字</option></select>';
  $('style').value=c.style||'dark';$('modeControls').innerHTML='<div class="modeRow"><button id="typeBtn" class="primary">精确排版（不调用模型）</button></div>';$('typeBtn').onclick=()=>generate('typeset');
 }
 $('candidateCount').textContent=cur.length+' 张';$('candidateGrid').innerHTML=cur.map(c=>candidate(c)).join('');$('candidateEmpty').hidden=cur.length>0;$('older').hidden=!old.length;$('oldGrid').innerHTML=old.map(c=>candidate(c,true)).join('');
 $('nextActions').innerHTML=selected(stage)?stage<2?'<button class="primary" id="nextBtn">进入下一轮 →</button>':'<a class="secondary" href="'+e(selected(stage).url)+'" download>下载最终成图</a>':'';
 if($('nextBtn'))$('nextBtn').onclick=()=>{if(!busy){stage++;render()}};
 $('logs').textContent=state.logs.map(l=>new Date(l.time).toLocaleTimeString()+' '+l.msg).join('\n')||'等待任务开始…';
 document.querySelectorAll('[data-preview]').forEach(n=>n.onclick=()=>show(n.dataset.preview,n.dataset.label));
 document.querySelectorAll('[data-select]').forEach(n=>n.onclick=async()=>{if(busy)return;try{setBusy(true);state=await api('/api/staged/'+state.id,{stage,action:'select',candidate:n.dataset.select});render();notify('已确认，后续轮次使用这张图')}catch(x){notify(x.message)}finally{setBusy(false)}});
 document.querySelectorAll('[data-detail]').forEach(n=>n.onclick=()=>{let c=st.candidates.find(x=>x.id===n.dataset.detail);$('dialogTitle').textContent='图片生成记录';$('dialogBody').innerHTML='<p>来源：'+e(c.sourceKind)+' · 父图 ID：'+e(c.parent||'无')+'</p><pre style="white-space:pre-wrap">'+e(c.prompt)+'</pre>';$('dialog').showModal()});
 renderProgress();setBusy(busy);
}
async function generate(mode){if(busy||state?.generation?.status==='running')return;try{
 let b={stage,action:'generate',mode};if(stage===2)Object.assign(b,{title:$('textTitle').value,subtitle:$('textSub').value,cta:$('textCta').value,style:$('style').value});else{Object.assign(b,{prompt:$('roundPrompt').value,count:+$('count').value,actions:stage===1?$('actions').value.split('\n').filter(x=>x.trim()):undefined});if(mode==='import'){let fs=[...$('importFiles').files].slice(0,5);if(!fs.length)throw Error('请选择图片');if(fs.some(f=>f.size>6*1024*1024))throw Error('单张图不超过6MB');b.images=await Promise.all(fs.map(f=>new Promise((resolve,reject)=>{let r=new FileReader;r.onload=()=>resolve({name:f.name,data:r.result});r.onerror=reject;r.readAsDataURL(f)})))}}
 if(mode==='api'&&!confirm('将调用真实图像 API，发送本轮参考图并可能产生费用，继续吗？'))return;
 setBusy(true);$('progressMsg').textContent=mode==='api'?'正在提交后台生图任务…':'执行中，请稍候…';
 const previous=state.generation?.id;
 try{state=await api('/api/staged/'+state.id,b)}
 catch(x){
  if(mode==='api'){
   try{const latest=await api('/api/staged/'+state.id);if(latest.generation&&(latest.generation.id!==previous||latest.generation.status==='running')){state=latest;render();await pollGeneration();return}}catch{}
   $('progressMsg').textContent='提交异常：'+x.message+'。若网络中断，请先从任务历史确认是否已受理，不要立即重复提交。';
  }
  throw x;
 }
 render();
 if(mode==='api'&&state.generation?.status==='running')await pollGeneration();
 else notify('候选已保存，请人工确认');
 }catch(x){notify(x.message);if(mode!=='api')$('progressMsg').textContent=x.message}finally{setBusy(false)}}
$('exportBtn').onclick=()=>{let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));a.download='staged_'+state.id+'.json';a.click();URL.revokeObjectURL(a.href)};
async function history(){if(busy)return;try{setView('history');let list=await api('/api/staged');$('historyList').innerHTML=list.length?list.map(x=>'<div class="historyrow"><div><b>'+e(x.title)+'</b><br><small>'+e(new Date(x.updated).toLocaleString())+' · 已确认 '+x.progress+'/3 轮'+(x.generation?.status==='running'?' · 生图 '+x.generation.completed+'/'+x.generation.total:'')+'</small></div><button class="secondary" data-id="'+e(x.id)+'">继续任务</button></div>').join(''):'<p class="muted">暂无多轮任务</p>';$('historyList').querySelectorAll('[data-id]').forEach(b=>b.onclick=async()=>{state=await api('/api/staged/'+b.dataset.id);stage=['running','failed','interrupted'].includes(state.generation?.status)?state.generation.stage:selected(1)?2:selected(0)?1:state.generation?.stage??0;setView('task');render();if(state.generation?.status==='running')await pollGeneration()})}catch(x){notify(x.message)}}
$('historyBtn').onclick=history;$('refreshHistory').onclick=history;
try{[catalog,status]=await Promise.all([api('/api/catalog'),api('/api/staged/status')]);$('theme').innerHTML=catalog.themes.map(t=>'<option value="'+e(t.id)+'">'+e(t.title)+'</option>').join('');loadConfig();$('provider').textContent=status.configured?status.provider+' API 已配置':'离线测试模式';$('providerBadge').textContent=status.configured?status.model:'API 未配置';if(status.configured)$('notice').textContent='真实 API 已配置。调用前会确认，第一、二轮分别发送该轮参考图；第三轮为本地代码排版。'}catch(x){notify(x.message)}
