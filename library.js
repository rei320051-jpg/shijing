"use strict";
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
  const uploadKey="shijing-upload:"+project.id+":"+[file.name,file.size,file.lastModified].join(":");
  const uid=localStorage.getItem(uploadKey)||Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");
  localStorage.setItem(uploadKey,uid);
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
  localStorage.removeItem(uploadKey);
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
