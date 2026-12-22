const $=id=>document.getElementById(id);
const enc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const asset=p=>'/assets/'+p.split('/').map(encodeURIComponent).join('/');
const request=async(url,data)=>{const r=await fetch(url,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const j=await r.json();if(!r.ok)throw Error(j.error||r.statusText);return j};
let catalog,flow='course',tasks=[],prompts=[],activeIndex=0,job=null,pollTimer,dirty=true,renderedResults=0,historyMode=false,extraRefs=[];
const titles={course:['小课包群发图','从课程主题、角色参考到批量素材输出。'],member:['会员素材','按日期生产群发图或朋友圈图，验证固定素材合成。'],poster:['活动海报','配置活动数据、分段设计、长图拼接与渠道切图。']};
const statusNames={queued:'排队中',running:'运行中',completed:'已完成',failed:'失败',interrupted:'已中断'};
const notify=msg=>{$('toast').textContent=msg;$('toast').style.display='block';clearTimeout(notify.timer);notify.timer=setTimeout(()=>$('toast').style.display='none',3600)};
const opts=(list)=>list.map(x=>'<option value="'+enc(x[0])+'">'+enc(x[1])+'</option>').join('');
const field=(label,html,wide=false)=>'<div class="'+(wide?'wide':'')+'"><label>'+label+'</label>'+html+'</div>';
const select=(id,list)=>'<select id="'+id+'">'+opts(list)+'</select>';
const inp=(id,value,type='text',extra='')=>'<input id="'+id+'" type="'+type+'" value="'+enc(value)+'" '+extra+'>';
function setupFields(){
 let form='';
 if(flow==='course'){
  form=field('课程主题',select('theme',[...catalog.themes.map(t=>[t.id,t.title]),['all','全部主题（批量）']]),true)+field('候选数量',inp('count',3,'number','min="1" max="5"'))+field('原模型 / 分辨率','<input disabled value="Seedream 4.5 · 2600×2080">')+field('大标题',inp('courseTitle',''))+field('小标题',inp('courseSubtitle',''))+field('场景要求','<textarea id="scene" rows="3"></textarea>',true);
 }else if(flow==='member'){
  form=field('素材类型',select('channel',[['qunfa','会员群发图'],['pyq','会员朋友圈图']]))+field('起始日期',inp('start',new Date().toISOString().slice(0,10),'date'))+field('生成天数',inp('days',3,'number','min="1" max="14"'))+field('每日候选图',inp('count',3,'number','min="1" max="5"'))+field('指定场景（可选，留空随机）',inp('scene',''),true);
 }else{
  form=field('活动配置',select('activity',catalog.activities.map(a=>[a.id,a.label])),true)+field('制作方式',select('method',[['compose','AI 商品素材 + 代码排版'],['segments','AI 分段生成 + 拼接']]),true)+field('活动数据（JSON，可编辑 SKU、赠品、权益、规则）','<textarea id="activityData" rows="12"></textarea>',true);
 }
 $('fields').innerHTML='<div class="formgrid">'+form+'</div>';
 if(flow==='course'){$('theme').onchange=loadTheme;loadTheme()}
 if(flow==='poster'){$('activity').onchange=loadActivity;loadActivity()}
 $('fields').oninput=()=>{dirty=true;$('taskCount').textContent='配置已变更';};$('fields').onchange=()=>{dirty=true;};
}
function loadTheme(){let t=catalog.themes.find(t=>t.id===$('theme').value);for(const [id,v] of [['courseTitle',t?.title],['courseSubtitle',t?.subtitle],['scene',t?.scene]]){$(id).value=v||'';$(id).disabled=!t}dirty=true}
function loadActivity(){let d=catalog.activities.find(a=>a.id===$('activity').value);$('activityData').value=JSON.stringify(d.data,null,2);$('method').value=d.data.template?'compose':'segments';dirty=true}
function params(){
 let p={workflow:flow,mode:'offline'};
 if(flow==='course')Object.assign(p,{theme:$('theme').value,count:+$('count').value,courseData:{title:$('courseTitle').value,subtitle:$('courseSubtitle').value,scene:$('scene').value}});
 if(flow==='member')Object.assign(p,{channel:$('channel').value,start:$('start').value,days:+$('days').value,count:+$('count').value,scene:$('scene').value.trim()});
 if(flow==='poster')Object.assign(p,{activity:$('activity').value,method:$('method').value,activityData:JSON.parse($('activityData').value)});
 return p;
}
function openImage(url,label){$('dialogTitle').textContent=label;$('dialogBody').innerHTML='<img src="'+enc(url)+'" alt="'+enc(label)+'">';$('dialog').showModal()}
function refCards(paths,el,labels){el.innerHTML=paths.length?paths.map((p,i)=>'<button class="ref" data-src="'+enc(asset(p))+'" data-label="'+enc(labels?.[i]||p.split('/').pop())+'"><img src="'+enc(asset(p))+'" alt=""><span>'+enc(labels?.[i]||p.split('/').pop())+'</span></button>').join(''):'<p class="muted">本任务无参考图，按 Prompt 生成背景或商品（离线使用占位素材）。</p>';el.querySelectorAll('[data-src]').forEach(b=>b.onclick=()=>openImage(b.dataset.src,b.dataset.label))}
function paintTask(){
 let t=tasks[activeIndex];$('prompt').value=prompts[activeIndex]||'';$('refCount').textContent=(t?.refs.length||0)+' 张参考图';refCards(t?.refs||[],$('refs'),flow==='course'?['人物参考','猴子 IP','课程主题参考']:flow==='member'?['人物参考','猴子 IP']:undefined);
 $('fixedRefs').innerHTML='';
 if(t?.pyq){$('fixedRefs').innerHTML='<div class="fixedtitle">后期固定合成素材</div><div id="fixedgrid" class="refgrid"></div>';refCards(catalog.fixed,$('fixedgrid'),['猴子及胶片','权益卡','二维码'])}
}
async function preview(){try{let p=params();tasks=await request('/api/plan',p);prompts=tasks.map(t=>t.prompt);activeIndex=0;$('taskSelect').innerHTML=opts(tasks.map((t,i)=>[i,t.label]));$('taskCount').textContent=tasks.length+' 项任务';dirty=false;paintTask();document.querySelectorAll('.step')[1].classList.add('selected');return true}catch(e){notify(e.message);return false}}
$('taskSelect').onchange=()=>{activeIndex=+$('taskSelect').value;paintTask()};
$('prompt').oninput=()=>{prompts[activeIndex]=$('prompt').value};
$('previewBtn').onclick=preview;
$('extraInput').onchange=async()=>{try{let files=[...$('extraInput').files].slice(0,5);if(files.some(f=>f.size>6*1024*1024))throw Error('单张参考图最大 6MB');extraRefs=await Promise.all(files.map(f=>new Promise((resolve,reject)=>{let r=new FileReader();r.onload=()=>resolve({name:f.name,data:r.result});r.onerror=reject;r.readAsDataURL(f)})));$('extraRefs').innerHTML=extraRefs.map((r,i)=>'<button class="ref" data-extra="'+i+'"><img src="'+enc(r.data)+'"><span>'+enc(r.name)+'</span></button>').join('');$('extraRefs').querySelectorAll('[data-extra]').forEach(b=>b.onclick=()=>openImage(extraRefs[+b.dataset.extra].data,extraRefs[+b.dataset.extra].name))}catch(e){notify(e.message)}};
async function chooseFlow(f){flow=f;historyMode=false;document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.flow===f));$('title').textContent=titles[f][0];$('subtitle').textContent=titles[f][1];$('workspace').hidden=false;$('history').hidden=true;setupFields();await preview()}
document.querySelectorAll('[data-flow]').forEach(b=>b.onclick=()=>chooseFlow(b.dataset.flow));
function paintJob(j,force=false){job=j;$('runStatus').textContent=statusNames[j.status]||j.status;$('bar').style.width=(j.total?Math.round(j.done/j.total*100):0)+'%';$('progressLabel').textContent=j.done+' / '+j.total+' 模拟生成任务 · '+(statusNames[j.status]||j.status);$('logs').textContent=j.logs.map(l=>new Date(l.time).toLocaleTimeString()+'  '+l.msg).join('\n');$('logs').scrollTop=$('logs').scrollHeight;const running=['queued','running'].includes(j.status);$('runBtn').disabled=running;$('resultActions').hidden=!j.results.length;
 if(force||renderedResults!==j.results.length){renderedResults=j.results.length;const r=$('results');r.className='results'+(!j.results.length?' empty':'');r.innerHTML=j.results.length?j.results.map((x,i)=>'<article class="result"><img loading="lazy" data-index="'+i+'" src="'+enc(x.url)+'" alt="'+enc(x.label)+'"><div class="resultbody"><h3>'+enc(x.label)+'</h3><span class="tag">离线输出</span><div><a href="'+enc(x.url)+'" download>下载</a>'+(x.raw?'<a href="'+enc(x.raw)+'" target="_blank">原始模拟图</a>':'')+'</div><label><input type="checkbox" data-index="'+i+'" '+(x.selected?'checked':'')+'> 保留</label><select data-index="'+i+'">'+opts([[0,'未评分'],[1,'1 · 不可用'],[2,'2 · 需大改'],[3,'3 · 基本合格'],[4,'4 · 良好'],[5,'5 · 优秀']])+'</select><input data-note="'+i+'" placeholder="评测备注" value="'+enc(x.note||'')+'"></div></article>').join(''):'<div class="emptyIcon">▧</div><p>等待任务结果…</p>';
 r.querySelectorAll('img[data-index]').forEach(im=>im.onclick=()=>{let x=j.results[+im.dataset.index];openImage(x.url,x.label)});
 r.querySelectorAll('select[data-index]').forEach(s=>{s.value=j.results[+s.dataset.index].rating;s.onchange=()=>rate(j.results[+s.dataset.index],{rating:+s.value})});
 r.querySelectorAll('input[type=checkbox]').forEach(s=>s.onchange=()=>rate(j.results[+s.dataset.index],{selected:s.checked}));
 r.querySelectorAll('[data-note]').forEach(s=>s.onchange=()=>rate(j.results[+s.dataset.note],{note:s.value}));
 }
}
async function rate(r,change){try{let j=await request('/api/jobs/'+job.id,{name:r.name,...change});job=j;Object.assign(r,change);notify('评测已保存')}catch(e){notify(e.message)}}
async function watch(id){clearTimeout(pollTimer);try{let j=await request('/api/jobs/'+id);paintJob(j);if(['running','queued'].includes(j.status))pollTimer=setTimeout(()=>watch(id),650)}catch(e){notify(e.message);$('runBtn').disabled=false}}
$('runBtn').onclick=async()=>{try{if(dirty&&!await preview())return;$('runBtn').disabled=true;document.querySelectorAll('.step')[2].classList.add('selected');let j=await request('/api/jobs',{params:params(),prompts,preview:tasks,extraRefs});renderedResults=-1;paintJob(j,true);watch(j.id)}catch(e){notify(e.message);$('runBtn').disabled=false}};
$('exportBtn').onclick=async()=>{if(!job)return;let j=await request('/api/jobs/'+job.id);const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(j,null,2)],{type:'application/json'}));a.download='evaluation_'+j.id+'.json';a.click();URL.revokeObjectURL(a.href)};
async function history(){historyMode=true;$('workspace').hidden=true;$('history').hidden=false;$('title').textContent='历史记录';$('subtitle').textContent='查看已保存的任务、输出及评测。';document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.id==='historyBtn'));let js=await request('/api/jobs');$('historyList').innerHTML=js.length?js.map(j=>'<div class="historyrow"><div><b>'+enc(titles[j.params.workflow]?.[0]||j.params.workflow)+'</b> <span class="tag">'+enc(statusNames[j.status])+'</span><br><small>'+enc(new Date(j.created).toLocaleString())+' · '+j.done+'/'+j.total+'</small></div><button class="secondary" data-job="'+enc(j.id)+'">查看结果</button></div>').join(''):'<p class="muted">尚无历史任务。</p>';$('historyList').querySelectorAll('[data-job]').forEach(b=>b.onclick=async()=>{let j=await request('/api/jobs/'+b.dataset.job);await chooseFlow(j.params.workflow);paintJob(j,true);if(['running','queued'].includes(j.status))watch(j.id)})}
$('historyBtn').onclick=history;$('refreshHistory').onclick=history;
$('settingsBtn').onclick=()=>{$('dialogTitle').textContent='接口状态';$('dialogBody').innerHTML='<p><b>离线模式已启用。</b> 原魔袋 API 代码保留于 source/ 各模块中，当前没有有效凭据，不调用外部接口。</p><p>后续取得可用 API 后，应实现真实生成适配器并验证鉴权、上传与返回格式。目前仅验证任务配置、Prompt、文件保存、合成与评测流程。</p>';$('dialog').showModal()};
$('closeDialog').onclick=()=>$('dialog').close();
try{catalog=await request('/api/catalog');await chooseFlow('course')}catch(e){notify('初始化失败：'+e.message)}
