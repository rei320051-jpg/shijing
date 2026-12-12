"use strict";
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
