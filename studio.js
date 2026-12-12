"use strict";
function progressHint(data,started){
  if(!data.label)return;
  const elapsed=(Date.now()-started)/1000, n=data.percent || 0;
  const eta=n>6? " · 约剩 "+Math.ceil(elapsed*(100-n)/n)+" 秒":"";
  const text=data.label+(n>1?" · "+n+"%":"")+eta;
  if($("compareDialog").open)$("compareHint").textContent=text;
  else if(busy)notice(text,true);
}
function setExpert(on){
  document.body.classList.toggle("simple",!on);
  $("expert").textContent=on?"切回简洁":"专业模式";
  $("expert").setAttribute("aria-pressed",String(on));
  localStorage.setItem("shijing-expert",String(on));
}
setExpert(localStorage.getItem("shijing-expert")==="true");
$("expert").onclick=()=>setExpert(document.body.classList.contains("simple"));
$("redo").onclick=()=>task("正在重做…",()=>edit({mode:"redo"}));
document.addEventListener("keydown",e=>{
  if(!project || $("work").hidden || document.querySelector("dialog[open]") ||
     e.target.closest("textarea,input,select,[contenteditable]") || !(e.ctrlKey||e.metaKey))return;
  const key=e.key.toLowerCase();
  if(["z","y"].includes(key)){
    e.preventDefault();
    $(key==="y"||e.shiftKey?"redo":"undo").click();
  }
});
$("instruction").onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)$("refine").click();};
const brief=()=>({query:$("intent").value,target:Number($("duration").value)});
function beatRow(b){
  const row=document.createElement("div");
  row.className="beatRow";
  row.innerHTML='<input aria-label="段落内容" maxlength="160"><input aria-label="秒数" type="number" step=".01" min=".35" max="120"><button aria-label="移除段落">×</button>';
  row.children[0].value=b.text;
  row.children[1].value=b.seconds;
  row.lastChild.onclick=()=>row.remove();
  $("beats").append(row);
}
function drawBeats(beats){
  $("storyBoard").hidden=!beats?.length;
  $("beats").replaceChildren();
  beats?.forEach(beatRow);
}
$("outline").onclick=()=>task("拆分叙事段落…",async()=>{
  drawBeats((await request(api("/studio"),{mode:"outline",...brief()})).beats);
});
$("director").onclick=()=>task("AI 正在调整分段方案…",async()=>{
  const prior=Array.from($("beats").children,row=>({text:row.children[0].value,seconds:Number(row.children[1].value)}));
  drawBeats((await request(api("/studio"),{mode:"director",...brief(),prior})).beats);
});
$("addBeatRow").onclick=()=>beatRow({text:"",seconds:3});
$("compose").onclick=()=>task("逐段选择镜头…",()=>edit({mode:"story",...brief(),
  beats:Array.from($("beats").children,row=>({text:row.children[0].value,seconds:Number(row.children[1].value)}))}));
$("variants").onclick=()=>task("生成宣传、回忆和幕后版…",async()=>{
  const p=await request(api("/cuts"),{mode:"variants",...brief()});
  draw(p);
  await compare(p.cuts.at(-3).id);
});
$("suggestScore").onclick=()=>task("匹配配乐…",()=>edit({mode:"score"}));
$("inspect").onclick=()=>task("检查画面与裁切原声…",async()=>{
  const data=await request(api("/studio"),{mode:"inspect"});
  if(data.revision!==project.revision)throw Error("项目已更新，请刷新后重新检查");
  $("audit").innerHTML=data.notes.map(n=>{
    const s=project.shots[n.index];
    return '<div class="auditRow">'+(n.flag?"待核对 · ":"参考 · ")+esc(n.text)+(s?
      '<div class="actions"><button data-see="'+n.index+'">看镜头 '+(n.index+1)+'</button>'+
      (n.flag&&!s.locked?'<button data-fix="'+n.index+'">局部重选</button>':'')+'</div>':'')+'</div>';
  }).join("")||"本次采样未发现异常，请预览确认";
});
$("audit").onclick=e=>{
  const {see,fix}=e.target.dataset;
  if(see!==undefined)playIndex(Number(see));
  if(fix!==undefined)task("重选这个镜头…",()=>edit({mode:"repair",index:Number(fix)}));
};

function drawStrip(p){
  $("filmstrip").replaceChildren();
  p.shots.forEach((s,i)=>{
    const c=clips.get(s.cid),tile=document.createElement("button");
    tile.dataset.pos=i;
    tile.title=s.reason;
    tile.className="frameTile";
    tile.innerHTML='<img draggable="false" alt="" src="'+media(c.id+".jpg")+'"><small>'+(i+1)+' · '+sec(s.outputDuration)+(s.locked?" 锁":"")+'</small>';
    if(c.waveform?.length && !s.mute){
      const wave=document.createElement("canvas");
      wave.width=112;wave.height=22;
      const ctx=wave.getContext("2d");
      ctx.fillStyle="#95513f";
      for(let x=0;x<112;x+=2){
        const t=(s.start-c.start+(s.end-s.start)*x/112)/(c.end-c.start);
        const h=10*Math.sqrt(c.waveform[Math.floor(t*c.waveform.length)]||0);
        ctx.fillRect(x,10-h,1,h*2+1);
      }
      tile.append(wave);
    }
    tile.onclick=()=>playIndex(i);
    if(!s.locked){
      const handle=document.createElement("span");
      handle.textContent="⠿";handle.className="grab";handle.title="拖动调序";
      tile.append(handle);
      handle.onpointerdown=e=>{handle.setPointerCapture(e.pointerId);tile.classList.add("moving");};
      handle.onpointermove=e=>{
        if(!handle.hasPointerCapture(e.pointerId))return;
        const strip=$("filmstrip"),rect=strip.getBoundingClientRect();
        if(e.clientX<rect.left+30)strip.scrollLeft-=14;
        if(e.clientX>rect.right-30)strip.scrollLeft+=14;
        for(const node of strip.children)node.classList.toggle("over",node===document.elementFromPoint(e.clientX,e.clientY)?.closest(".frameTile"));
      };
      handle.onlostpointercapture=()=>{tile.classList.remove("moving");$("filmstrip").querySelector(".over")?.classList.remove("over");};
      handle.onclick=e=>e.stopPropagation();
      handle.onpointerup=e=>{
        const dest=document.elementFromPoint(e.clientX,e.clientY)?.closest(".frameTile");
        if(dest&&Number(dest.dataset.pos)!==i)task("调整顺序…",()=>edit({mode:"reorder",index:i,to:Number(dest.dataset.pos)}));
      };
    }
    $("filmstrip").append(tile);
    if(!s.locked){
      const box=$("in"+i).closest(".trim");
      for(const key of ["in","out"]){
        const field=$(key+i),slider=document.createElement("input");
        Object.assign(slider,{type:"range",min:c.start,max:c.end,step:.01,value:field.value});
        slider.setAttribute("aria-label",key==="in"?"拖动入点":"拖动出点");
        slider.oninput=()=>field.value=slider.value;
        field.oninput=()=>slider.value=field.value;
        field.after(slider);
      }
    }
  });
}
function drawStudio(p,reset){
  $("resume").hidden=false;
  $("savedState").textContent="已保存 · "+p.revision;
  $("redo").disabled=!p.canRedo;
  $("compare").disabled=p.cuts.length<2;
  $("inspect").disabled=!p.shots.length;
  $("variants").disabled=!p.candidates.length;
  $("suggestScore").textContent="匹配配乐 · "+(p.suggestedMusic==="fast"?"节奏快剪":"舒缓回顾");
  $("conversation").innerHTML=(p.dialogue||[]).slice(-3).map(t=>'<p>'+esc(t.query)+'<br><small>'+esc(t.result)+'</small></p>').join("");
  $("audit").replaceChildren();
  if(reset){
    drawBeats(p.beats);
    $("duration").value=p.target||30;
    $("coverTitle").value=$("projectTitle").textContent.slice(0,32);
  }
  drawStrip(p);
  $("coverTools").hidden=!p.shots.length;
  $("coverShot").replaceChildren(...p.shots.map((s,i)=>new Option("镜头 "+(i+1),i)));
  const best=p.shots.findIndex(s=>!clips.get(s.cid).quality?.length);
  $("coverShot").selectedIndex=Math.max(0,best);
  if($("coverTools").open)refreshCover();
}

function compareColumn(id,name,state,other,right){
  const shared=new Set(other.shots.map(s=>s.cid));
  $(id).innerHTML='<h3>'+esc(name)+'</h3><video playsinline preload="metadata" '+(right?'muted':'controls')+'></video>'+
    '<p>'+esc(state.intent||"未填写要求")+'</p>'+
    (state.intentReview||[]).map(r=>'<small>'+esc(r.text)+' · '+esc(r.note)+'</small>').join("")+
    state.shots.map((s,i)=>'<div class="compareRow"><img alt="" src="'+media(s.cid+".jpg")+'"><div><b>'+
      (shared.has(s.cid)?"共用片段":"独有片段")+' · '+sec(s.end-s.start)+'</b><small>'+esc(s.reason)+'</small>'+
      (right?'<button data-copy="'+i+'">复制到当前版</button>':'')+'</div></div>').join("");
}
async function compare(cut){
  const other=await request(api("/studio"),{mode:"compare",cut});
  const options=project.cuts.filter(c=>c.id!==project.activeCut);
  $("otherCut").replaceChildren(...options.map(c=>new Option(c.name,c.id,false,c.id===cut)));
  compareColumn("leftCut",$("cutSelect").selectedOptions[0].text,project,other,false);
  compareColumn("rightCut",options.find(c=>c.id===cut).name,other,project,true);
  $("sync").disabled=!other.shots.length||!project.shots.length;
  $("compareHint").textContent="左侧为当前版，右侧静音 · 横屏对照";
  stopPlayer();
  if(!$("compareDialog").open)$("compareDialog").showModal();
}
$("compare").onclick=()=>task("读取版本…",()=>compare(project.cuts.find(c=>c.id!==project.activeCut).id));
$("otherCut").onchange=()=>task("打开对照版本…",()=>compare($("otherCut").value));
$("closeCompare").onclick=()=>$("compareDialog").close();
$("compareDialog").onclose=()=>document.querySelectorAll("#compareDialog video").forEach(v=>v.pause());
$("rightCut").onclick=e=>{
  if(e.target.dataset.copy===undefined)return;
  const cut=$("otherCut").value;
  task("复制镜头…",async()=>{
    await edit({mode:"copy_shot",cut,index:Number(e.target.dataset.copy)});
    await compare(cut);
  });
};
$("sync").onclick=()=>task("正在生成双画面…",async()=>{
  const [a,b]=document.querySelectorAll("#compareDialog video");
  const opts={...renderSettings(),aspect:"wide",preview:true,proxy:true};
  if(!a.getAttribute("src")||!b.getAttribute("src")){
    $("compareHint").textContent="正在准备两版预览…";
    const left=await request(api("/export"),opts);
    const right=await request(api("/export"),{...opts,other:$("otherCut").value});
    if(!$("compareDialog").open)return;
    a.src=mediaURL(left.url);b.src=mediaURL(right.url);
    a.onpause=()=>b.pause();
    a.onplay=()=>{if(b.currentTime<b.duration)b.play().catch(()=>{});};
    a.onseeked=a.ontimeupdate=()=>{
      if(Math.abs(a.currentTime-b.currentTime)>.16)b.currentTime=Math.min(a.currentTime,b.duration||a.currentTime);
      if(!a.paused&&b.paused&&a.currentTime<b.duration)b.play().catch(()=>{});
    };
  }
  $("compareHint").textContent="使用左侧播放器控制两版";
  if(!a.paused){a.pause();return;}
  if(a.ended)a.currentTime=b.currentTime=0;
  await Promise.all([a.play(),b.play()]);
});

let coverVersion=0;
async function drawCover(){
  const s=project?.shots[$("coverShot").selectedIndex];
  if(!s)return;
  const version=++coverVersion,img=new Image();
  const response=await fetchAPI("/media/"+project.id+"/"+s.cid+".jpg"+(project.mediaAccess?"?access="+encodeURIComponent(project.mediaAccess):""));
  if(!response.ok)throw Error("无法读取封面画面");
  img.src=URL.createObjectURL(await response.blob());
  try{await img.decode();}finally{URL.revokeObjectURL(img.src);}
  if(version!==coverVersion)return;
  const canvas=$("coverCanvas"),ctx=canvas.getContext("2d");
  const wide=$("aspect").value==="wide";
  canvas.width=wide?1280:720;canvas.height=wide?720:1280;
  const w=canvas.width,h=canvas.height,scale=Math.max(w/img.width,h/img.height);
  ctx.drawImage(img,(w-img.width*scale)/2,(h-img.height*scale)/2,img.width*scale,img.height*scale);
  const g=ctx.createLinearGradient(0,h*.45,0,h);
  g.addColorStop(0,"transparent");g.addColorStop(1,"#140f0ce6");
  ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
  ctx.fillStyle="#fff";ctx.font="bold 64px Microsoft YaHei";
  const title=Array.from($("coverTitle").value);
  const lines=[],count=wide?16:9;
  while(title.length)lines.push(title.splice(0,count).join(""));
  lines.forEach((line,i)=>ctx.fillText(line,48,h-70-82*(lines.length-1-i),w-96));
}
const refreshCover=()=>drawCover().catch(e=>notice(e.message));
$("coverTools").ontoggle=()=>{if($("coverTools").open)refreshCover();};
$("coverTitle").oninput=$("coverShot").onchange=refreshCover;
$("aspect").addEventListener("change",()=>{if($("coverTools").open)refreshCover();});
$("coverDownload").onclick=()=>task("制作封面…",async()=>{
  await drawCover();
  const a=document.createElement("a");
  a.download="拾镜封面.jpg";a.href=$("coverCanvas").toDataURL("image/jpeg",.93);a.click();
});
const active=new URLSearchParams(location.search).get("project") || localStorage.getItem("shijing-active");
$("resume").hidden=!active;
$("resume").onclick=()=>task("继续编辑…",async()=>draw(await request("/api/"+localStorage.getItem("shijing-active")),true));
if(active)task("恢复项目…",async()=>{
  draw(await request("/api/"+active),true);
  const key=Object.keys(localStorage).find(k=>k.startsWith("shijing-job:")&&localStorage.getItem(k)===active);
  if(key){
    try{await waitForCloudJob(key.split(":")[1]);}
    finally{draw(await request("/api/"+active),true);}
  }
});
