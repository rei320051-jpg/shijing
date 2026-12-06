"use strict";
const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const sec = n => Number(n).toFixed(1) + "s";
const apiOrigin = document.querySelector('meta[name="shijing-api"]')?.content;
const homePath = apiOrigin ? "./" : "/";
const networkError = apiOrigin ? "无法连接拾镜云端，请稍后重试" : "无法连接拾镜工作站，请确认电脑端仍在运行。手机和电脑需连接同一局域网。";
function fetchAPI(path, options={}){
  if(!apiOrigin)return fetch(path,options);
  const key="shijing-client:"+apiOrigin;
  let token=localStorage.getItem(key);
  if(!/^[0-9a-f]{64}$/.test(token || "")){
    token=Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,"0")).join("");
    localStorage.setItem(key,token);
  }
  const headers=new Headers(options.headers);
  headers.set("Authorization","Bearer "+token);
  return fetch(new URL(path,apiOrigin),{...options,headers,credentials:"omit"});
}
let project, clips = new Map(), replacing = 0, busy = false, messageTimer, playback = 0, renderedPreview, layerDraft;
const saved = () => JSON.parse(localStorage.getItem("shijing-projects") || "{}");
const mobileLayout = matchMedia("(max-width: 760px)");
function switchPane(name, scroll=false){
  for(const pane of document.querySelectorAll("[data-work-pane]")){
    pane.toggleAttribute("data-mobile-hidden",pane.dataset.workPane!==name);
  }
  for(const button of $("mobileWorkNav").querySelectorAll("button")){
    if(button.dataset.workTab===name)button.setAttribute("aria-current","true");
    else button.removeAttribute("aria-current");
  }
  if(scroll && mobileLayout.matches) $("work").scrollIntoView({block:"start"});
}
$("mobileWorkNav").onclick=event=>{
  const pane=event.target.closest("[data-work-tab]")?.dataset.workTab;
  if(pane)switchPane(pane,true);
};
$("jumpExport").onclick=()=>{
  switchPane("export");
  $("aspect").closest("[data-work-pane]").scrollIntoView({block:"start"});
  $("aspect").focus({preventScroll:true});
};
$("tutorial").onclick=()=>$("tutorialDialog").showModal();
$("closeTutorial").onclick=()=>$("tutorialDialog").close();
$("tutorialDialog").onclick=event=>{
  const target=event.target.closest("[data-tutorial-jump]")?.dataset.tutorialJump;
  if(!target)return;
  $("tutorialDialog").close();
  if($("work").hidden){
    $("start").focus();
    $("start").scrollIntoView({block:"center"});
    notice("创建项目后即可使用工作台中的这些工具");
    return;
  }
  const pane=$(target).closest("[data-work-pane]");
  if(pane)switchPane(pane.dataset.workPane);
  for(let parent=$(target).parentElement;parent;parent=parent.parentElement){
    if(parent instanceof HTMLDetailsElement)parent.open=true;
  }
  $(target).scrollIntoView({block:"center"});
  if($(target).tagName==="BUTTON") $(target).focus({preventScroll:true});
};
if($("tutorialDemo"))$("tutorialDemo").onclick=()=>{
  $("tutorialDialog").close();
  newProject(true);
};
$("touchFeedback").checked=localStorage.getItem("shijing-touch-feedback")==="on";
$("touchFeedback").onchange=()=>localStorage.setItem("shijing-touch-feedback",
  $("touchFeedback").checked?"on":"off");
document.addEventListener("pointerdown",event=>{
  if(!$("touchFeedback").checked || event.button!==0) return;
  const spot=document.createElement("div");
  spot.className="pointer-spot";
  spot.setAttribute("aria-hidden","true");
  spot.style.left=event.clientX+"px";
  spot.style.top=event.clientY+"px";
  const dialog=event.target.closest("dialog[open]");
  // A modal is painted on top of the document. Keep its click indicator in the same layer.
  (dialog || document.body).append(spot);
  setTimeout(()=>spot.remove(),600);
},true);
function remember() {
  const items = saved();
  items[project.id] = project.assets[0]?.name || "新短片";
  localStorage.setItem("shijing-projects", JSON.stringify(items));
  localStorage.setItem("shijing-active",project.id);
  $("projects").innerHTML = Object.entries(items).reverse().map(([id,name])=>'<option value="'+esc(id)+'">'+esc(name)+'</option>').join("");
  $("projects").value = project.id;
}
function notice(text, keep=false) {
  clearTimeout(messageTimer); $("notice").hidden = false; $("notice").textContent = text;
  if (!keep) messageTimer = setTimeout(()=>$("notice").hidden=true,5500);
}
async function task(label,fn) {
  if (busy) return;
  busy=true; document.body.setAttribute("aria-busy","true"); notice(label,true);
  try { await fn(); $("notice").hidden=true; }
  catch(e){ notice(e.message || "操作失败，请重试"); }
  finally { busy=false; document.body.removeAttribute("aria-busy"); }
}
async function request(url,body,method) {
  const options={method:method || (body===undefined?"GET":"POST"),headers:{}};
  if (project) options.headers["X-Revision"]=String(project.revision);
  if (body instanceof FormData) options.body=body;
  else if(body!==undefined){options.headers["Content-Type"]="application/json";options.body=JSON.stringify(body);}
  let r;
  try { r=await fetchAPI(url,options); }
  catch { throw Error(networkError); }
  const data=await r.json().catch(()=>null);
  if(!r.ok || !data) throw Error(data?.error || "工作站暂时无法响应，请重试");
  return r.status===202?waitForCloudJob(data.job):data;
}
async function waitForCloudJob(job){
  for(let count=0;count<600;count++){
    await new Promise(resolve=>setTimeout(resolve,1400));
    let response;
    try { response=await fetchAPI("/api/cloud-jobs/"+encodeURIComponent(job)); }
    catch { continue; }
    if(response.status===202 || [502,503,504].includes(response.status))continue;
    const result=await response.json().catch(()=>null);
    if(!response.ok || !result)throw Error(result?.error || "云端任务未能完成");
    return result;
  }
  throw Error("等待云端任务超时，请稍后刷新项目检查结果");
}
$("assets").onclick=e=>{
  const b=e.target.closest("[data-cap]");if(!b)return;
  const asset=b.dataset.cap,index=Number(b.dataset.index);
  task("保存字幕校对…",async()=>draw(await request(api("/caption"),{asset,index,text:$("cap"+asset+index).value})));
};
const api = path => "/api/"+project.id+path;
const media = file => mediaURL("/media/"+project.id+"/"+file);
function mediaURL(path){
  const url=new URL(path,apiOrigin || location.href);
  if(project.mediaAccess)url.searchParams.set("access",project.mediaAccess);
  return apiOrigin ? url.href : url.pathname+url.search;
}
function stopPlayer() {
  playback++; const v=$("viewer"); v.pause(); v.ontimeupdate=null; v.onended=null; v.onloadedmetadata=null;
}
function playClip(s, next, label) {
  $("musicPlayer").pause();
  stopPlayer(); const token=playback, v=$("viewer"), c=clips.get(s.cid);
  $("emptyScreen").hidden=true; $("playing").textContent=label;
  v.muted=!!s.mute;
  let finished=false;
  const finish=()=>{if(finished || token!==playback)return;finished=true;v.pause();if(next)next();};
  v.onended=finish;
  v.ontimeupdate=()=>{if(token===playback && v.currentTime>=s.end-.035)finish();};
  v.onloadedmetadata=async()=>{if(token!==playback)return;v.currentTime=s.start;try{await v.play();}catch{if(token===playback)notice("点预览区的播放键继续");}};
  v.src=media(c.asset+".mp4"); v.load();
}
function playIndex(i,sequence=false) {
  const s=project.shots[i];if(!s)return;
  playClip(s,sequence && i+1<project.shots.length?()=>playIndex(i+1,true):null,"镜头 "+(i+1));
}
function resetPreview() {
  stopPlayer(); const v=$("viewer");v.removeAttribute("src");v.removeAttribute("poster");v.load();
  $("emptyScreen").hidden=false;$("playing").textContent="";
  v.parentElement.style.removeProperty("--preview-ratio");
}
$("viewer").addEventListener("loadedmetadata",()=>{
  const v=$("viewer");
  if(v.videoHeight>0)v.parentElement.style.setProperty("--preview-ratio",v.videoWidth+" / "+v.videoHeight);
});
$("viewer").addEventListener("error",()=>{
  if(!$("viewer").getAttribute("src"))return;
  $("emptyScreen").textContent="预览加载失败，请重试，或在「导出」中下载成片播放";
  $("emptyScreen").hidden=false;
});
function buttons(i,s) {
  const tags=[["watch","预览"],["transform","关键帧"],["align_end","片尾对齐"],["lock",s.locked?"解锁":"锁定"],["replace","替换"],["mute",s.mute?"恢复原声":"静音"],["up","上移"],["down","下移"],["remove","移除"]];
  return tags.map(([cmd,label])=>'<button data-i="'+i+'" data-cmd="'+cmd+'" '+(s.locked && !["watch","lock"].includes(cmd) || cmd==="up" && (i===0||project.shots[i-1]?.locked) || cmd==="down" && (i===project.shots.length-1||project.shots[i+1]?.locked)?"disabled":"")+'>'+label+'</button>').join("");
}
const speeds={normal:"原速",slow:"0.5×",fast:"2×",ramp:"曲线变速",freeze:"定格"};
const effects={none:"无",warm:"暖色",mono:"黑白",shake:"震动",ripple:"摆动",flash:"闪光",
  depth_near:"AI 景深 · 近处清晰",depth_far:"AI 景深 · 远处清晰",depth_map:"AI 深度图",
  wheel_spin:"车轮 · 旋转",wheel_shrink:"车轮 · 缩小",wheel_retract:"车轮 · 缩进"};
const transitions={none:"直接切换",dissolve:"交叉叠化",black:"淡出至黑",white:"淡出至白",rainbow:"彩虹闪切"};
const cues={none:"无",sweep:"掠过",pulse:"脉冲"};
const colorProfiles={none:"保持素材色彩",slog3_cine:"S-Log3 / S-Gamut3.Cine → Rec.709",
  slog3_sgamut:"S-Log3 / S-Gamut3 → Rec.709"};
const options=(values,selected)=>Object.entries(values).map(([value,label])=>
  '<option value="'+value+'"'+(value===selected?" selected":"")+'>'+label+'</option>').join("");
function appearance(i,s,c) {
  const disabled=s.locked?"disabled":"";
  return '<details><summary>变速与效果</summary><div class="parameter-grid">'+
    '<label>播放速度<select id="speed'+i+'" '+(c.kind==="photo"?"disabled":disabled)+'>'+options(c.kind==="photo"?{normal:"原速"}:speeds,s.speed||"normal")+'</select></label>'+
    '<label>特效<select id="effect'+i+'" '+disabled+'>'+options(effects,s.effect||"none")+'</select></label>'+
    '<label>特效强度（%）<input id="intensity'+i+'" type="number" min="0" max="100" value="'+(s.intensity??50)+'" '+disabled+'></label>'+
    '<label>相机 Log 还原<select id="colorProfile'+i+'" '+(c.kind==="photo"?"disabled":disabled)+'>'+
      options(c.kind==="photo"?{none:"保持素材色彩"}:colorProfiles,s.colorProfile||"none")+'</select></label>'+
    '<label>结尾转场<select id="transition'+i+'" '+disabled+'>'+options(transitions,s.transition||"none")+'</select></label>'+
    '<label>叠化时长（秒）<input id="overlap'+i+'" type="number" min=".07" max=".8" step=".01" value="'+(s.overlap??.33)+'" '+disabled+'></label>'+
    '<label>结尾音效<select id="transitionSound'+i+'" '+disabled+'>'+options(cues,s.transitionSound||"none")+'</select></label>'+
    '<button data-i="'+i+'" data-cmd="appearance" '+disabled+'>保存效果</button></div></details>';
}
function needsRender() {
  return project.music || project.lut || project.layers.length || project.shots.some(s=>
    s.transform || s.style || (s.speed && s.speed!=="normal") || (s.effect && s.effect!=="none") ||
    (s.transition && s.transition!=="none") || (s.transitionSound && s.transitionSound!=="none") ||
    (s.colorProfile && s.colorProfile!=="none"));
}
function durationOf(p) {
  const last=p.shots.at(-1);
  return last ? p.shotStarts.at(-1)+last.outputDuration : 0;
}
function drawLayers(p) {
  const length=Math.max(1,durationOf(p),
    ...p.layers.map(layer=>layer.start+layer.length));
  const durationBar=(start,time)=>'left:'+(start/length*100)+'%;width:'+(time/length*100)+'%';
  const rail=(name,children)=>'<div class="track"><span>'+esc(name)+'</span><div class="track-rail">'+children+'</div></div>';
  let primary="";
  for(const [index,item] of p.shots.entries()){
    primary+='<span class="track-clip" style="'+durationBar(p.shotStarts[index],item.outputDuration)+'">'+(index+1)+'</span>';
  }
  let rows=rail("主轨",primary);
  const tracks=new Map();
  for(const layer of [...p.layers].sort((a,b)=>(a.track||11)-(b.track||11)||a.start-b.start)){
    const caption=layer.kind==="caption";
    const name=caption?layer.text:clips.get(layer.cid).name;
    const label=(caption?"字幕":layer.anchor?"跟随讲解的展示画面":"视频轨 "+layer.track)+" · "+name+" · "+sec(layer.start)+" – "+sec(layer.start+layer.length);
    const button='<button class="track-clip" title="'+esc(label)+'" aria-label="'+esc(label)+'" data-layer="'+layer.id+
      '" style="'+durationBar(layer.start,layer.length)+'">'+esc(name)+'</button>';
    if(caption) tracks.set(layer.id,["字幕",button]);
    else {
      const group=tracks.get(layer.track) || [layer.anchor?"展示 "+layer.track:"视频 "+layer.track,""];
      group[1]+=button;
      tracks.set(layer.track,group);
    }
  }
  for(const [label,children] of tracks.values()) rows+=rail(label,children);
  $("layers").innerHTML='<div class="track ruler"><span></span><div>'+[0,.25,.5,.75,1].map(fraction=>
    '<span>'+sec(length*fraction)+'</span>').join("")+'</div></div>'+rows;
}
const soundNames={Applause:"掌声",Clapping:"鼓掌",Speech:"说话",Music:"音乐",Cheering:"欢呼",Singing:"歌声"};
function draw(p,initial=false) {
  const was=project?.id;project=p;clips=new Map(p.candidates.map(c=>[c.id,c]));remember();
  $("welcome").hidden=true;$("work").hidden=false;
  if(initial || was!==p.id)switchPane(p.shots.length?"edit":"materials",true);
  $("projectTitle").textContent=p.assets[0]?.name.replace(/\.[a-z0-9]+$/i,"") || "新短片";
  $("assetSummary").textContent=p.assets.length?p.assets.length+" 个素材 · "+p.candidates.length+" 个候选片段":"添加照片或视频。首次仅添加照片时会自动初剪。";
  $("assets").innerHTML=p.assets.map(a=>'<div class="asset">'+esc(a.name)+' <span>· '+sec(a.duration)+(a.audio?" · 有原声":" · 无音轨")+'</span>'+(a.speech.length?'<details><summary>校对台词字幕</summary>'+a.speech.map((line,i)=>'<label class="caption">'+sec(line.start)+' – '+sec(line.end)+'<input id="cap'+a.id+i+'" value="'+esc(line.text)+'"><button data-cap="'+a.id+'" data-index="'+i+'">保存</button></label>').join("")+'</details>':'')+'</div>').join("");
  if(initial || was!==p.id || !$("intent").value)$("intent").value=p.intent;
  $("total").textContent="共 "+sec(durationOf(p));
  $("count").textContent=p.shots.length+" 个镜头";$("undo").disabled=!p.canUndo;
  for (const id of ["play","refine","export"])$(id).disabled=!p.shots.length;
  $("plan").disabled=$("cloudPlan").disabled=!p.candidates.length;
  $("calm").disabled=$("fast").disabled=!p.candidates.length;
  $("speech").disabled=!p.assets.some(a=>a.speech.length);
  $("narration").disabled=$("speech").disabled;
  const narrations=p.shots.filter(s=>s.uid).length;
  const cutaways=p.layers.filter(layer=>layer.anchor).length;
  $("narrationSummary").hidden=!narrations;
  $("narrationSummary").textContent=cutaways
    ? narrations+" 段讲解 · "+cutaways+" 段跟随讲解的展示画面"
    : narrations+" 段讲解 · 暂无展示画面";
  $("clearMusic").hidden=!p.music;
  $("musicName").textContent=p.music?.name || "未添加配乐";
  drawMusicSettings(p);
  $("lutName").textContent=p.lut?.name || "未导入 LUT";
  $("clearLut").hidden=!p.lut;
  $("beatList").innerHTML=(p.markers || []).map(second=>
    '<button data-beat="'+second+'" title="移除此踩点">'+sec(second)+' ×</button>').join("");
  $("play").textContent=needsRender() ? "▶ 预览成片" : "▶ 连播时间线";
  $("addVideoLayer").disabled=!p.candidates.length;
  $("downloadTemplate").disabled=!p.shots.length;
  drawLayers(p);
  const openClips=new Set(was===p.id?Array.from($("shots").querySelectorAll(".clip[open]"),row=>row.dataset.clip):[]);
  $("shots").innerHTML=p.shots.map((s,i)=>{const c=clips.get(s.cid),tag=c.tags.find(t=>t.score>.15);
    const rowKey=`${i}:${c.id}`;
    return `<details class="clip" data-clip="${esc(rowKey)}"${openClips.has(rowKey)?" open":""}><summary class="cliphead">
      <img class="thumb" alt="" loading="lazy" src="${media(c.id+".jpg")}">
      <span class="clip-description"><strong class="cliptitle">${i+1}. ${esc(c.name)}${s.locked?" · 已锁定":""}</strong>
      <small>${sec(s.start)} – ${sec(s.end)}</small></span></summary>
      <div class="clip-content"><div class="cliptools">${buttons(i,s)}</div>
      <details><summary>裁切入出点</summary><div class="trim">
      <label>入点 <input type="number" step=".01" id="in${i}" value="${s.start}"></label>
      <label>出点 <input type="number" step=".01" id="out${i}" value="${s.end}"></label>
      <button data-i="${i}" data-cmd="trim" ${s.locked?"disabled":""}>保存裁切</button></div></details>
      ${appearance(i,s,c)}<details><summary>片段信息</summary><p>${esc(s.reason)}</p>
      ${c.words?`<p>台词 · ${esc(c.words)}</p>`:""}${tag?`<p>声音 · ${esc(soundNames[tag.name]||tag.name)}</p>`:""}</details></div></details>`;
  }).join("") || '<p class="muted">时间线为空，可从素材生成初剪。</p>';
  showCandidates("results",p.candidates.map(c=>c.id));
  resetPreview(); $("exported").replaceChildren();
  if(p.lastExport)showExportActions(media(p.lastExport.name),p.lastExport.revision===p.revision);
  if (p.shots.length){$("viewer").poster=media(p.shots[0].cid+".jpg");$("emptyScreen").textContent=needsRender()?"点击下方预览成片":"点击下方连播时间线";}else{$("emptyScreen").textContent="添加素材后可预览画面";}
}
function showCandidates(where,ids) {
  const replacingMode=where==="alternatives";
  $(where).innerHTML=ids.map(id=>{const c=clips.get(id);return '<div class="candidate"><img alt="" src="'+media(id+".jpg")+'" loading="lazy"><div>'+esc(c.name)+'<br><small>'+sec(c.start)+' – '+sec(c.end)+'</small></div><button data-prev="'+id+'">看原片</button><button data-use="'+id+'">'+(replacingMode?"替换":"加入")+'</button></div>';}).join("") || '<p class="muted">暂无候选片段</p>';
}
async function edit(data) {
  draw(await request(api("/edit"),data));
  if(["plan","cloud_plan","rhythm","speech","narration"].includes(data.mode))switchPane("edit",true);
}
function newProject(demo=false){return task("正在创建项目…",async()=>{draw(await request("/api/projects",{demo}),true);$("instruction").value="";});}
$("new").onclick=$("start").onclick=()=>newProject();if($("demo"))$("demo").onclick=()=>newProject(true);
$("projects").onchange=()=>task("正在打开项目…",async()=>draw(await request("/api/"+$("projects").value),true));
async function uploadRequest(url,options){
  for(let attempt=0;attempt<3;attempt++){
    let response;
    try{response=await fetchAPI(url,options);}
    catch{
      if(attempt===2)throw Error(networkError);
    }
    if(response && ![502,503,504].includes(response.status)){
      const result=await response.json().catch(()=>null);
      if(!response.ok)throw Error(result?.error || "工作站未返回上传结果");
      if(result)return response.status===202?waitForCloudJob(result.job):result;
    }
    if(attempt<2)await new Promise(resolve=>setTimeout(resolve,700*(attempt+1)));
  }
  throw Error("工作站暂时不可用");
}
async function importAsset(file,index,total){
  if(!file.size)throw Error("文件为空或尚未保存到本机");
  if(file.size>500*1024*1024)throw Error("单个素材最多 500 MB");
  const uid=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");
  for(let offset=0;offset<file.size;){
    const block=file.slice(offset,offset+4*1024*1024);
    const result=await uploadRequest(api("/chunks/"+uid+"?offset="+offset),{method:"POST",body:block});
    if(!Number.isInteger(result.offset) || result.offset<=offset || result.offset>file.size){
      throw Error("上传进度不一致，请重新添加此素材");
    }
    offset=result.offset;
    notice("上传 "+index+"/"+total+" · "+Math.round(offset/file.size*100)+"% · "+file.name,true);
  }
  notice("分析 "+index+"/"+total+" · "+file.name,true);
  draw(await uploadRequest(api("/finish/"+uid),{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:file.name,size:file.size})
  }));
}
$("files").onchange=()=>task("正在读取素材…",async()=>{
  const files=[...$("files").files];
  $("files").value="";
  const firstBatch=project.assets.length===0 && project.shots.length===0;
  const errors=[];
  for(const [index,file] of files.entries()){
    try{await importAsset(file,index+1,files.length);}
    catch(error){errors.push({name:file.name,message:error.message || "导入失败"});}
  }
  if(firstBatch && project.assets.length && project.assets.every(a=>a.kind==="photo") && !project.shots.length){
    await edit({mode:"plan",query:$("intent").value,target:$("duration").value});
  }
  if(errors.length){
    const {name,message}=errors[0];
    throw Error((files.length-errors.length)+" 个素材已导入，"+errors.length+" 个失败："+name+"（"+message+"）");
  }
});
$("cloudPlan").onclick=()=>task("AI粗剪中…",()=>edit({mode:"cloud_plan",query:$("intent").value,target:$("duration").value}));
$("plan").onclick=()=>task("按创作意图检索镜头…",()=>edit({mode:"plan",query:$("intent").value,target:$("duration").value}));
$("refine").onclick=()=>task("正在应用局部修改…",()=>edit({mode:"refine",query:$("instruction").value}));
$("undo").onclick=()=>task("正在恢复上一版…",()=>edit({mode:"undo"}));
for (const style of ["calm","fast"]) {
  $(style).onclick=()=>task("正在分析音乐重音并编排镜头…",()=>edit({
    mode:"rhythm", style, query:$("intent").value, target:$("duration").value,
    smooth:$("smoothRhythm").checked
  }));
}
$("musicFile").onchange=()=>task("正在导入配乐…",async()=>{
  const file=$("musicFile").files[0];
  $("musicFile").value="";
  if (!file) return;
  if (file.size>50*1024*1024) throw Error("配乐文件最多 50 MB");
  const form=new FormData();
  form.append("file",file);
  draw(await request(api("/music"),form));
});
$("clearMusic").onclick=()=>task("正在移除配乐…",()=>edit({mode:"clear_music"}));
function drawMusicSettings(p) {
  const music=p.music;
  $("musicPlayer").pause();
  $("musicPlayer").removeAttribute("src");
  $("musicPlayer").load();
  $("playMusic").textContent="试听选段";
  $("musicSettings").hidden=!music?.duration;
  if(!music?.duration)return;
  const seconds=value=>Math.floor((value+1e-8)*1000)/1000;
  $("musicIn").value=seconds(music.start ?? 0);
  $("musicOut").value=seconds(music.end ?? music.duration);
  $("musicIn").max=$("musicOut").max=seconds(music.duration);
  $("musicVolume").value=music.volume ?? 28;
  $("musicLoop").checked=music.loop ?? true;
}
$("musicForm").onsubmit=event=>{
  event.preventDefault();
  task("正在保存配乐选段…",()=>edit({
    mode:"music_settings",start:$("musicIn").value,end:$("musicOut").value,
    volume:$("musicVolume").value,loop:$("musicLoop").checked
  }));
};
$("playMusic").onclick=()=>{
  const player=$("musicPlayer");
  if(!player.paused){player.pause();return;}
  if(!$("musicForm").reportValidity())return;
  const start=Number($("musicIn").value),end=Number($("musicOut").value);
  if(end-start<.25)return notice("配乐片段至少保留 0.25 秒");
  stopPlayer();
  player.src=media(project.music.file);
  player.currentTime=start;
  player.volume=Number($("musicVolume").value)/100;
  player.ontimeupdate=()=>{if(player.currentTime>=end)player.pause();};
  player.onended=player.onpause=()=>{$("playMusic").textContent="试听选段";};
  player.onplay=()=>{$("playMusic").textContent="暂停试听";};
  player.play().catch(()=>notice("配乐暂时无法试听"));
};
$("lutFile").onchange=()=>task("正在导入调色文件…",async()=>{
  const file=$("lutFile").files[0];
  $("lutFile").value="";
  if (!file) return;
  const form=new FormData();
  form.append("file",file);
  draw(await request(api("/lut"),form));
});
$("clearLut").onclick=()=>task("正在移除 LUT…",()=>edit({mode:"clear_lut"}));
function getPlayhead() {
  const label=$("playing").textContent;
  const time=$("viewer").currentTime;
  const shot=label.match(/^镜头 (\d+)$/);
  if (shot) {
    const index=Number(shot[1])-1;
    const item=project.shots[index];
    if (!item.speed || item.speed==="normal"){
      return project.shotStarts[index]+Math.max(0,Math.min(item.outputDuration,time-item.start));
    }
  } else if (label==="成片预览" || label==="导出成片"){
    return time;
  }
  return null;
}
$("markPlayhead").onclick=()=>{
  const time=getPlayhead();
  if (time===null) {
    return notice("请先预览或导出成片，然后在成片中定位到踩点时间");
  }
  $("beatSecond").value=time.toFixed(2);
};
$("addBeat").onclick=()=>task("正在保存踩点…",()=>edit({mode:"marker",second:$("beatSecond").value}));
$("beatList").onclick=event=>{
  const second=event.target.closest("[data-beat]")?.dataset.beat;
  if (second!==undefined) task("正在移除踩点…",()=>edit({mode:"marker",second,remove:true}));
};
$("downloadTemplate").onclick=()=>{
  if(!apiOrigin){location.href=api("/template");return;}
  return task("正在下载模板…",async()=>{
    const template=await request(api("/template"));
    const url=URL.createObjectURL(new Blob([JSON.stringify(template)],{type:"application/json"}));
    const link=document.createElement("a");
    link.href=url;link.download="shijing-template.json";link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
};
$("templateFile").onchange=()=>task("正在应用镜头效果模板…",async()=>{
  const file=$("templateFile").files[0];
  $("templateFile").value="";
  if (!file) return;
  if (file.size>1024*1024) throw Error("模板文件最多 1 MB");
  let template;
  try { template=JSON.parse(await file.text()); }
  catch { throw Error("无法读取模板 JSON"); }
  await edit({mode:"apply_template",template});
});
$("speech").onclick=()=>task("正在根据台词时间裁切口播…",()=>edit({mode:"speech"}));
const narrationRoles={auto:"自动识别",narration:"讲解原声",visual:"展示画面",skip:"忽略"};
$("narration").onclick=()=>{
  if(busy) return;
  $("narrationRoles").innerHTML=project.assets.map(asset=>{
    const roles=asset.speech.length?narrationRoles:{auto:"自动识别",visual:"展示画面",skip:"忽略"};
    const selected=project.speechRoles?.[asset.id] || "auto";
    return '<label class="material-role"><span>'+esc(asset.name)+'</span><select data-role="'+asset.id+'">'+
      options(roles,selected)+'</select></label>';
  }).join("");
  $("narrationDialog").showModal();
};
$("closeNarration").onclick=()=>$("narrationDialog").close();
$("narrationForm").onsubmit=event=>{
  event.preventDefault();
  const roles=Object.fromEntries(Array.from($("narrationRoles").querySelectorAll("[data-role]"),
    select=>[select.dataset.role,select.value]));
  $("narrationDialog").close();
  task("正在组织讲解并匹配展示画面…",()=>edit({mode:"narration",query:$("intent").value,roles}));
};
$("play").onclick=()=>{
  if (!needsRender()) return playIndex(0,true);
  return task("正在渲染成片预览…",async()=>{
    const settings=renderSettings();
    const key=JSON.stringify([project.id,project.revision,settings]);
    if (renderedPreview?.key!==key) {
      const result=await request(api("/export"),{...settings,preview:true});
      renderedPreview={key,url:mediaURL(result.url)};
    }
    showRendered(renderedPreview.url,"成片预览");
    await $("viewer").play().catch(()=>{});
  });
};
$("shots").onclick=e=>{
  const b=e.target.closest("button");if(!b)return;
  const i=Number(b.dataset.i),cmd=b.dataset.cmd;
  if(cmd==="watch")return playIndex(i);
  if(cmd==="transform")return openShotTransform(i);
  if(cmd==="align_end"){
    const second=getPlayhead();
    if(second===null)return notice("请先播放时间线，把播放头停在想要的镜头结尾");
    return task("正在将片尾对齐播放头…",()=>edit({mode:cmd,index:i,second}));
  }
  if(cmd==="replace"){
    stopPlayer();replacing=i;$("altSearch").value=project.shots[i].query || "";
    $("picker").showModal();return search("alternatives","altSearch");
  }
  const args={mode:cmd,index:i};
  if(cmd==="up"||cmd==="down"){args.mode="move";args.to=i+(cmd==="up"?-1:1);}
  if(cmd==="trim"){args.start=$("in"+i).value;args.end=$("out"+i).value;}
  if(cmd==="appearance"){for(const key of ["speed","effect","intensity","transition","transitionSound","overlap","colorProfile"])args[key]=$(key+i).value;}
  task("保存修改…",()=>edit(args));
};
const layerFields={track:"layerTrack",mask:"layerMask",blend:"layerBlend",fit:"layerFit",text:"layerText",
  cid:"layerSource",start:"layerStart",length:"layerLength",x:"layerX",y:"layerY",
  size:"layerSize",opacity:"layerOpacity",rotation:"layerRotation",volume:"layerVolume",blur:"layerBlur",
  sourceTime:"stillSourceTime"};
const easingNames={linear:"线性",smooth:"缓入缓出",hold:"保持至此帧"};
function openShotTransform(index) {
  const item=project.shots[index];
  const transform=item.transform;
  const length=item.outputDuration;
  const keyframes=(transform?.keyframes || []).map(point=>({
    ...point,time:Math.floor((point.at*length+1e-8)*1000)/1000
  }));
  openLayer("shot",{kind:"shot",index,start:project.shotStarts[index],length,hasTransform:!!transform,
    x:50,y:50,size:100,opacity:100,rotation:0,...transform,keyframes});
}
function openLayer(kind,existing) {
  if (busy) return;
  const caption=kind==="caption";
  const main=kind==="shot";
  const reserved=new Set(project.layers.filter(layer=>layer.anchor).map(layer=>layer.track));
  const track=Array.from({length:9},(_,i)=>i+2).find(i=>!reserved.has(i)) || 2;
  layerDraft=existing || {kind, track, mask:"rect", blend:"normal", text:"",volume:0,
    cid:project.candidates[0]?.id, start:0, length:2, x:caption?50:95, y:caption?88:8,
    size:caption?40:35, opacity:100};
  $("layerHeading").textContent=main?"镜头 "+(layerDraft.index+1)+" · 关键帧":caption?"字幕轨":"视频叠加轨";
  $("videoLayerFields").hidden=caption||main;
  $("captionLayerFields").hidden=!caption;
  $("narrationLink").hidden=!existing?.anchor;
  $("linkedWords").textContent=existing?.anchor?.text || "";
  $("followNarration").checked=!!existing?.anchor;
  updateNarrationBinding();
  $("shotPositionEditor").hidden=!main;
  $("layerStartField").hidden=$("layerLengthField").hidden=main;
  $("layerStart").disabled=$("layerLength").disabled=main;
  $("layerSize").max=main?300:100;
  $("removeLayer").hidden=main?!existing.hasTransform:!existing;
  $("removeLayer").textContent=main?"清除关键帧与变换":"移除图层";
  $("layerSource").innerHTML=project.candidates.map(c=>'<option value="'+c.id+'">'+esc(c.name)+
    ' · '+sec(c.start)+'</option>').join("");
  for (const [key,id] of Object.entries(layerFields)) $(id).value=layerDraft[key] ?? ({volume:0,blur:60,rotation:0,fit:"contain"}[key] ?? "");
  setLayerLengthLimit();
  refreshStillSource();
  $("layerKeyframes").replaceChildren();
  $("layerKeyframeDetails").open=false;
  for (const point of layerDraft.keyframes || []) addKeyframe(point);
  if(main){
    const portrait=$("aspect").value==="portrait";
    $("shotPositionStage").style.aspectRatio=portrait?"9/16":"16/9";
    $("shotPositionStage").style.width=portrait?"min(100%, 15vh)":"min(100%, 48vh)";
    $("shotPositionImage").src=media(project.shots[layerDraft.index].cid+".jpg");
    updatePositionOptions("base");
  }
  $("layerDialog").showModal();
}
function updateNarrationBinding(){
  $("layerStart").readOnly=$("layerLength").readOnly=$("followNarration").checked;
}
$("followNarration").onchange=updateNarrationBinding;
function addKeyframe(point) {
  const row=document.createElement("div");
  row.className="parameter-grid";
  const maxSize=layerDraft.kind==="shot"?300:100;
  row.innerHTML='<label>距入点（秒）<input data-point="time" type="number" min=".01" step=".001" required></label>'+
    '<label>水平（%）<input data-point="x" type="number" min="0" max="100" placeholder="沿用"></label>'+
    '<label>垂直（%）<input data-point="y" type="number" min="0" max="100" placeholder="沿用"></label>'+
    '<label>大小（%）<input data-point="size" type="number" min="10" max="'+maxSize+'" placeholder="沿用"></label>'+
    '<label>不透明度（%）<input data-point="opacity" type="number" min="0" max="100" placeholder="沿用"></label>'+
    '<label>旋转（度）<input data-point="rotation" type="number" min="-720" max="720" placeholder="沿用"></label>'+
    '<label>到达方式<select data-point="easing">'+options(easingNames,point.easing||"linear")+'</select></label>'+
    '<button type="button">移除此点</button>';
  for(const input of row.querySelectorAll("input")) input.value=point[input.dataset.point] ?? "";
  row.querySelector("button").onclick=()=>{
    row.remove();
    if(layerDraft.kind==="shot") updatePositionOptions("base");
  };
  $("layerKeyframes").append(row);
  row.closest("details").open=true;
  if(layerDraft.kind==="shot") updatePositionOptions(String($("layerKeyframes").children.length-1));
}
function updatePositionOptions(selected=$("activePosition").value) {
  const chooser=$("activePosition");
  chooser.replaceChildren(new Option("起始画面","base"));
  for (const [i,row] of Array.from($("layerKeyframes").children).entries()){
    chooser.add(new Option("关键帧 "+(i+1)+" · "+sec(row.querySelector('[data-point="time"]').value),String(i)));
  }
  chooser.value=selected;
  drawPositionStage();
}
function positionEditorInputs(){
  const selection=$("activePosition").value;
  const row=selection==="base"?null:$("layerKeyframes").children[Number(selection)];
  return Object.fromEntries(["x","y","size","opacity","rotation"].map(prop=>
    [prop,row?.querySelector('[data-point="'+prop+'"]') || $(layerFields[prop])]));
}
function drawPositionStage(){
  if($("shotPositionEditor").hidden) return;
  const fields=positionEditorInputs();
  const read=prop=>Number(fields[prop].value || $(layerFields[prop]).value);
  const image=$("shotPositionImage");
  image.style.left=read("x")+"%";image.style.top=read("y")+"%";
  image.style.transform="translate(-50%, -50%) rotate("+read("rotation")+"deg) scale("+read("size")/100+")";
  image.style.opacity=read("opacity")/100;
}
function movePosition(event) {
  const stage=$("shotPositionStage");
  const bounds=stage.getBoundingClientRect();
  const fields=positionEditorInputs();
  const percent=(offset,extent)=>Math.round(Math.max(0,Math.min(100,100*offset/extent)));
  fields.x.value=percent(event.clientX-bounds.left,bounds.width);
  fields.y.value=percent(event.clientY-bounds.top,bounds.height);
  drawPositionStage();
}
$("shotPositionStage").onpointerdown=event=>{
  $("shotPositionStage").setPointerCapture(event.pointerId);
  movePosition(event);
};
$("shotPositionStage").onpointermove=event=>{
  if ($("shotPositionStage").hasPointerCapture(event.pointerId)) movePosition(event);
};
$("activePosition").onchange=drawPositionStage;
$("layerForm").oninput=event=>{
  if ($("shotPositionEditor").hidden) return;
  if (event.target.dataset.point==="time") updatePositionOptions();
  else drawPositionStage();
};
$("appendKeyframe").onclick=()=>{
  const length=Number($("layerLength").value);
  const position=$("viewer").currentTime-Number($("layerStart").value);
  const global=["成片预览","导出成片"].includes($("playing").textContent);
  const prior=Array.from($("layerKeyframes").querySelectorAll('[data-point="time"]'),input=>Number(input.value));
  const last=Math.floor((length+1e-8)*1000)/1000;
  const midpoint=Math.max(.01,Math.floor(last*500)/1000);
  const time=global && position>=.01 && position<=length
    ? Math.min(last,Math.round(position*1000)/1000) : prior.includes(last) ? midpoint : last;
  addKeyframe({time,x:$("layerX").value,y:$("layerY").value,size:$("layerSize").value,
    opacity:$("layerOpacity").value,rotation:$("layerRotation").value});
};
const movingMasks=["subject_motion","subject_blur"];
function setLayerLengthLimit(){
  const candidate=clips.get($("layerSource").value);
  const length=$("layerLength");
  const limit=layerDraft.kind==="video" && movingMasks.includes($("layerMask").value) && candidate
    ? Math.floor((candidate.end-candidate.start)*100+.0001)/100 : 120;
  length.max=limit;
  if(Number(length.value)>limit) length.value=limit;
  $("blurControl").hidden=$("layerMask").value!=="subject_blur";
}
function resetStillSource(){
  const player=$("stillSourcePlayer");
  player.pause();
  player.onloadedmetadata=null;
  player.removeAttribute("src");
  player.load();
  player.hidden=true;
  $("takeStillPlayhead").disabled=true;
}
function refreshStillSource(){
  resetStillSource();
  const candidate=clips.get($("layerSource").value);
  const active=layerDraft.kind==="video" && $("layerMask").value==="subject" &&
    candidate && candidate.kind!=="photo";
  $("stillSourceFields").hidden=!active;
  const input=$("stillSourceTime");
  input.disabled=!active;
  if(!active){input.value="";return;}
  input.min=candidate.start;
  input.max=candidate.end;
  if(input.value!=="" && (Number(input.value)<candidate.start || Number(input.value)>candidate.end))input.value="";
}
$("layerSource").onchange=()=>{
  $("stillSourceTime").value="";
  setLayerLengthLimit();
  refreshStillSource();
};
$("layerMask").onchange=()=>{
  setLayerLengthLimit();
  refreshStillSource();
};
$("loadStillSource").onclick=()=>{
  const candidate=clips.get($("layerSource").value);
  const player=$("stillSourcePlayer");
  player.hidden=false;
  player.onloadedmetadata=()=>{
    player.currentTime=Number($("stillSourceTime").value || candidate.start);
    $("takeStillPlayhead").disabled=false;
  };
  player.src=media(candidate.asset+".mp4");
  player.load();
};
$("takeStillPlayhead").onclick=()=>{
  const candidate=clips.get($("layerSource").value);
  const player=$("stillSourcePlayer");
  player.pause();
  $("stillSourceTime").value=Math.min(candidate.end,Math.max(candidate.start,player.currentTime)).toFixed(3);
};
$("layerDialog").addEventListener("close",resetStillSource);
$("addVideoLayer").onclick=()=>openLayer("video");
$("addCaptionLayer").onclick=()=>openLayer("caption");
$("layers").onclick=event=>{
  const id=event.target.closest("[data-layer]")?.dataset.layer;
  const layer=project.layers.find(item=>item.id===id);
  if (layer) openLayer(layer.kind,layer);
};
$("closeLayer").onclick=()=>$("layerDialog").close();
$("layerForm").onsubmit=event=>{
  event.preventDefault();
  const values=Object.fromEntries(Object.entries(layerFields).map(([key,id])=>[key,$(id).value]));
  values.keyframes=[...$("layerKeyframes").children].map(row=>Object.fromEntries(
    [...row.querySelectorAll("[data-point]")].map(input=>[input.dataset.point,input.value])));
  $("layerDialog").close();
  if (layerDraft.kind==="shot") return task("正在保存主轨关键帧…",()=>edit({
    mode:"transform_shot",index:layerDraft.index,...values
  }));
  const label=layerDraft.kind==="video" && movingMasks.includes(values.mask)
    ? "正在本机逐帧处理视频抠像，首次生成需要等候…" : "正在保存图层…";
  task(label,()=>edit({mode:"layer",id:layerDraft.id,kind:layerDraft.kind,...values,
    followNarration:$("followNarration").checked}));
};
$("removeLayer").onclick=()=>{
  $("layerDialog").close();
  if (layerDraft.kind==="shot") return task("正在清除主轨关键帧…",()=>edit({
    mode:"transform_shot",index:layerDraft.index,reset:true
  }));
  task("正在移除图层…",()=>edit({mode:"layer",id:layerDraft.id,remove:true}));
};
function search(panel,input){return task("正在检索…",async()=>{const r=await request(api("/search"),{query:$(input).value});showCandidates(panel,r.ids);});}
$("find").onclick=()=>search("results","search");$("altFind").onclick=()=>search("alternatives","altSearch");
$("picker").addEventListener("close",()=>{const v=$("altPlayer");v.pause();v.onloadedmetadata=null;v.ontimeupdate=null;v.removeAttribute("src");v.load();v.hidden=true;});
$("close").onclick=()=>$("picker").close();
for(const panel of ["results","alternatives"])$(panel).onclick=e=>{
  const b=e.target.closest("button");if(!b)return;
  if(b.dataset.prev){const c=clips.get(b.dataset.prev);if(panel==="alternatives"){
    const preview=$("altPlayer");preview.hidden=false;preview.src=media(c.asset+".mp4");
    preview.ontimeupdate=()=>{if(preview.currentTime>=c.end)preview.pause();};
    preview.onloadedmetadata=()=>{preview.currentTime=c.start;preview.play().catch(()=>{});};
    preview.load();return;
  }playClip({cid:c.id,start:c.start,end:c.end},null,"原片预览");$("viewer").scrollIntoView({block:"center"});return;}
  if(b.dataset.use){if(panel==="alternatives")$("picker").close();task("保存镜头…",()=>edit({mode:panel==="alternatives"?"replace":"append",cid:b.dataset.use,index:replacing}));}
};
function renderSettings() {
  return {aspect:$("aspect").value,resolution:$("resolution").value,captions:$("captions").checked};
}
const waveform=$("waveform").getContext("2d");
const sample=document.createElement("canvas");
sample.width=256;sample.height=80;
const sampleContext=sample.getContext("2d",{willReadFrequently:true});
function updateWaveform() {
  if (!$("scope").open) return;
  const viewer=$("viewer");
  waveform.clearRect(0,0,256,100);
  if (viewer.readyState<2) return;
  sampleContext.drawImage(viewer,0,0,256,80);
  const rgba=sampleContext.getImageData(0,0,256,80).data;
  const mode=$("scopeMode").value;
  if(mode==="vector"){
    waveform.strokeStyle="#516359";
    waveform.strokeRect(79.5,.5,97,97);
    waveform.beginPath();waveform.moveTo(79,49.5);waveform.lineTo(177,49.5);
    waveform.moveTo(128.5,0);waveform.lineTo(128.5,99);waveform.stroke();
  }
  const graph=waveform.createImageData(256,100);
  function plot(x,y,r,g,b) {
    const offset=(Math.round(y)*256+Math.round(x))*4;
    graph.data[offset]=r;graph.data[offset+1]=g;graph.data[offset+2]=b;
    graph.data[offset+3]=Math.min(245,graph.data[offset+3]+42);
  }
  for(let i=0;i<rgba.length;i+=4){
    const r=rgba[i], g=rgba[i+1], b=rgba[i+2];
    const luma=.2126*r+.7152*g+.0722*b;
    const column=(i/4)%256;
    if(mode==="rgb"){
      const x=Math.floor(column*84/256);
      plot(x,99-r*99/255,255,93,96);
      plot(86+x,99-g*99/255,121,234,143);
      plot(172+x,99-b*99/255,122,174,255);
    } else if(mode==="vector"){
      const cb=(b-luma)/1.8556;
      const cr=(r-luma)/1.5748;
      plot(128+cb*96/255,49-cr*96/255,r*.72+60,g*.72+60,b*.72+60);
    } else {
      plot(column,99-luma*99/255,174,240,187);
    }
  }
  // Preserve the graticule drawn behind the vectorscope samples.
  if(mode==="vector"){
    const background=waveform.getImageData(0,0,256,100);
    for(let i=0;i<graph.data.length;i+=4){
      if(!graph.data[i+3]) graph.data.set(background.data.subarray(i,i+4),i);
    }
  }
  waveform.putImageData(graph,0,0);
}
for (const event of ["loadeddata","timeupdate","seeked","emptied"]) $("viewer").addEventListener(event,updateWaveform);
$("scope").addEventListener("toggle",updateWaveform);
$("scopeMode").addEventListener("change",updateWaveform);
function showRendered(url,label) {
  $("musicPlayer").pause();
  stopPlayer();$("viewer").muted=false;$("viewer").src=url;$("emptyScreen").hidden=true;$("playing").textContent=label;
}
$("export").onclick=()=>task("正在渲染成片…",async()=>{
  const r=await request(api("/export"),renderSettings());
  const url=mediaURL(r.url);
  showRendered(url,"导出成片");
  project.lastExport={name:new URL(url,location.href).pathname.split("/").at(-1),revision:r.revision};
  showExportActions(url,true);
});
function showExportActions(url,current){
  const download=document.createElement("a");
  const attachment=new URL(url,location.href);
  attachment.searchParams.set("download","1");
  download.href=attachment.href;
  download.download="拾镜-短片.mp4";
  download.textContent=current?"下载成片 MP4 ↓":"下载上次导出的版本 ↓";
  const preview=document.createElement("button");
  preview.type="button";
  preview.textContent="查看成片";
  preview.onclick=()=>{
    switchPane("edit",true);
    showRendered(url,"导出成片");
    $("viewer").play().catch(()=>{});
  };
  $("exported").replaceChildren(download,preview);
}
if($("pair"))$("pair").onclick=()=>{$("qr").src="/pair.png?project="+(project?.id||"");$("pairDialog").showModal();};
$("pairClose").onclick=()=>$("pairDialog").close();
document.querySelector(".brand").onclick=e=>{e.preventDefault();if(busy)return;stopPlayer();$("welcome").hidden=false;$("work").hidden=true;};
$("discard").onclick=()=>{if(!project||!confirm("删除本项目的原始素材副本、剪辑记录和已导出的文件？此操作无法撤销。"))return;
  task("删除项目…",async()=>{await request(api("/discard"),{});const items=saved();delete items[project.id];localStorage.setItem("shijing-projects",JSON.stringify(items));localStorage.removeItem("shijing-active");location.replace(homePath);});
};
const active=new URLSearchParams(location.search).get("project") || localStorage.getItem("shijing-active");
if(active)task("恢复项目…",async()=>{draw(await request("/api/"+active),true);});

