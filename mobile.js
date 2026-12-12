"use strict";
(()=>{
  const icon=path=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
  const navIcons=["M3 5h7l2 3h9v12H3z M3 10h18","M3 5h18v14H3z M9 3v18 M15 3v18 M3 9h6 M15 15h6","M12 15V3m-5 5 5-5 5 5 M4 13v7h16v-7"];
  document.querySelectorAll("#mobileWorkNav button").forEach((b,i)=>b.insertAdjacentHTML("afterbegin",icon(navIcons[i])));
  const back=$("phoneHome"),menu=$("phoneMenu"),sheet=$("phoneSheet");
  back.innerHTML=icon("M15 5l-7 7 7 7");
  menu.innerHTML=icon("M4 12h.5 M12 12h.5 M20 12h.5");
  back.onclick=()=>{document.querySelector(".brand").click();window.scrollTo(0,0);};
  menu.onclick=()=>sheet.showModal();
  sheet.addEventListener("click",e=>{if(e.target.closest("button")||e.target===sheet)sheet.close();},true);
  sheet.addEventListener("change",e=>{if(e.target.id==="projects")sheet.close();},true);
  const moves=[];
  function move(node,where){
    const marker=document.createComment("desktop");
    node.before(marker);where.append(node);
    moves.push(()=>marker.replaceWith(node));
  }
  const icons={undo:"M9 5 3 11l6 6 M3 11h11a6 6 0 0 1 6 6v2",redo:"M15 5l6 6-6 6 M21 11H10a6 6 0 0 0-6 6v2"};
  function layout(){
    if(!mobileLayout.matches){
      sheet.close();
      while(moves.length)moves.pop()();
      $("undo").textContent="撤销";$("redo").textContent="重做";
      return;
    }
    for(const id of ["saveCut","renameCut","compare","expert","projects","new","savedState"]){
      move($(id),$("sheetActions"));
    }
    const help=document.createElement("button");
    help.textContent="使用帮助";
    help.onclick=()=>$("tutorial").click();
    $("sheetActions").insertBefore(help,$("savedState"));
    moves.push(()=>help.remove());
    for(const id of Object.keys(icons)){
      $(id).setAttribute("aria-label",$(id).textContent);
      $(id).innerHTML=icon(icons[id]);
      move($(id),$("phoneHistory"));
    }
    move($("cutSelect"),$("phoneVersion"));
    move($("filmstrip"),$("phoneStrip"));
    move($("count"),$("phoneVersion"));
    if(project)mobilePreview(project);
  }
  const output=$("export").parentElement;
  const preview=document.createElement("button");
  preview.id="outputPreview";
  preview.className="phoneOnly";
  preview.onclick=()=>switchPane("edit",true);
  output.before(preview);
  for(const [id,title] of [["aspect","画面比例"],["resolution","清晰度"]]){
    const label=document.createElement("label");
    label.htmlFor=id;label.className="phoneOnly";
    label.textContent=title;$(id).before(label);
  }
  function mobilePreview(p){
    if(!mobileLayout.matches)return;
    const sources=new Map();
    for(const c of p.candidates)if(!sources.has(c.asset))sources.set(c.asset,c.id);
    document.querySelectorAll("#assets .asset").forEach((node,i)=>{
      const cid=sources.get(p.assets[i].id);
      if(!cid||node.querySelector("img"))return;
      const img=new Image();img.alt="";img.loading="lazy";img.className="phoneOnly";
      img.src=media(cid+".jpg");
      node.prepend(img);
    });
    const s=p.shots[0];
    preview.hidden=!s;
    if(s)preview.innerHTML='<img alt="" src="'+media(s.cid+".jpg")+'"><span><strong>'+esc($("cutSelect").selectedOptions[0].text)+'</strong><small>'+p.shots.length+' 个镜头 · '+sec(durationOf(p))+'</small></span>'+icon("m9 5 7 7-7 7");
  }
  new MutationObserver(()=>{if(project)mobilePreview(project);}).observe($("assets"),{childList:true});
  layout(); mobileLayout.addEventListener("change",layout);
})();
