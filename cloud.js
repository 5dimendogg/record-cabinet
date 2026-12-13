(async () => {
  const config = window.cabinetConfig;
  const login = $("#login"), main = $(".cabinet"), notice = $("#notice");
  const dialog = $("dialog"), form = $("#editor"), picker = $("#file"), song = $("#song");
  const canvas = $("#crop"), zoom = $("#zoom"), progress = $("progress");
  const editNote = $("#edit-note");
  if (!config?.url.startsWith("https://") || !config.publishableKey || !window.supabase) {
    $("#login-note").textContent = "请填写 config.js 的项目地址和公开密钥，并检查网络连接。";
    login.querySelector("button").disabled = true;
    return;
  }
  const client = supabase.createClient(config.url,config.publishableKey);
  const bucket = client.storage.from("cabinet-private");
  let activeUser, role, generation = 0, requestNumber = 0;
  function unwrap(result) {
    if (result.error) throw result.error;
    return result.data;
  }
  async function list(folder) {
    const files = [];
    for (let offset=0;;offset+=100) {
      const page=unwrap(await bucket.list(folder,{limit:100,offset,sortBy:{column:"name",order:"desc"}}));
      files.push(...page.filter(item=>item.id));
      if(page.length<100)return files;
    }
  }
  function decodeTitle(filename) {
    const encoded=filename.split("_")[2]?.split(".")[0];
    if (!encoded || !/^(?:[0-9a-f]{2})+$/.test(encoded)) return filename;
    return new TextDecoder().decode(Uint8Array.from(encoded.match(/../g),b=>parseInt(b,16)));
  }
  async function urls(paths) {
    const result = new Map();
    for (let start=0;start<paths.length;start+=100) {
      const rows=unwrap(await bucket.createSignedUrls(paths.slice(start,start+100),3600));
      for(const row of rows) if(row.signedUrl)result.set(row.path,row.signedUrl);
    }
    return result;
  }
  async function refresh() {
    const seq=++requestNumber;
    try {
      const [audio,covers]=await Promise.all([list("audio"),list("covers")]);
      const paths=[...audio.map(f=>"audio/"+f.name),...covers.map(f=>"covers/"+f.name)];
      const signed=await urls(paths);
      if(seq!==requestNumber || !activeUser)return;
      const nodes=new Map(records.map(c=>[c.dataset.id,c]));
      const ordered=[];
      for(const file of audio) {
        const id=file.name;
        const uri=signed.get("audio/"+id);
        if(!uri)throw Error("读取录音失败");
        const card=nodes.get(id)||record.cloneNode(true);
        card.dataset.id=id; card.dataset.url=uri;
        card.querySelector(".song-name").textContent=decodeTitle(id);
        const image=signed.get("covers/"+id+".jpg");
        if(image)card.querySelector(".window").style.background='url("'+image+'") center / cover';
        if(!card.isConnected)stack.append(card);
        ordered.push(card);
      }
      for(const old of records)if(!ordered.includes(old))old.remove();
      records.splice(0,records.length,...ordered);
      arrangeRecords(); $("#cover").disabled=!records.length;
      notice.textContent=records.length?"":"唱片柜还是空的。";
    }catch(error){ if(seq===requestNumber)notice.textContent="同步失败："+error.message; }
  }
  function setupSongRequests() {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-haspopup", "dialog");
    $(".tools").insertBefore(button, $("#logout"));

    const paper = document.createElement("dialog");
    paper.id = "song-requests";
    paper.setAttribute("aria-labelledby", "requests-title");
    paper.innerHTML = `
      <h2 id="requests-title">点歌小纸条</h2>
      <form id="request-form" hidden>
        <label>想听哪首歌？<input name="title" required maxlength="100"></label>
        <label>留句话（选填）<textarea name="message" rows="2" maxlength="400"></textarea></label>
        <button type="submit">递给你</button>
      </form>
      <p role="status" id="request-feedback"></p>
      <h3>收到的小纸条</h3>
      <ul id="requests-list"></ul>
      <p role="status" id="requests-status"></p>
      <button type="button" id="requests-more" hidden>看更早的小纸条</button>
      <button type="button" id="requests-refresh">刷新</button>
      <button type="button" id="requests-close">合上</button>`;
    document.body.append(paper);
    const style = document.createElement("style");
    style.textContent = `
      #song-requests { width:min(92vw, 420px); max-height:85vh; max-height:85dvh; overflow:auto; }
      #song-requests h2 { margin:0 0 1em; }
      #song-requests h3 { font-size:1em; margin:1.4em 0 .6em; }
      #song-requests input, #song-requests textarea {
        width:100%; box-sizing:border-box; font:inherit; font-size:16px; color:inherit;
        padding:9px; margin-top:5px; background:#fffaf0; border:1px solid #cbbba3; border-radius:5px;
      }
      #song-requests textarea { display:block; resize:vertical; }
      #requests-list { padding:0; list-style:none; }
      #requests-list li { padding:12px; margin:.6em 0; border-left:2px solid #ae855a;
        background:#f4ead8; overflow-wrap:anywhere; }
      #requests-list p { white-space:pre-wrap; margin:.5em 0; }
      #requests-list time { display:block; margin-top:.4em; font-size:.8em; color:#735f4d; }`;
    document.head.append(style);

    const form = paper.querySelector("form");
    const feedback = $("#request-feedback");
    const status = $("#requests-status");
    const list = $("#requests-list");
    const more = $("#requests-more");
    const table = () => client.from("cabinet_song_requests");
    let requestVersion = 0, page = 0, submitting = false, draft;
    const pageSize = 20;

    async function readNotes(nextPage = 0) {
      const version = ++requestVersion;
      more.disabled = true;
      status.textContent = "正在打开小纸条…";
      const start = nextPage * pageSize;
      try {
        const rows = unwrap(await table().select("id,title,message,created_at")
          .order("created_at", {ascending:false}).order("id", {ascending:false}).range(start, start + pageSize));
        if (version !== requestVersion) return;
        if (!nextPage) list.replaceChildren();
        const seen = new Set(Array.from(list.children, item => item.dataset.id));
        for (const row of rows.slice(0, pageSize)) {
          if (seen.has(row.id)) continue;
          const item = document.createElement("li");
          const title = document.createElement("strong");
          const date = document.createElement("time");
          item.dataset.id = row.id;
          title.textContent = row.title;
          item.append(title);
          if (row.message) {
            const message = document.createElement("p");
            message.textContent = row.message;
            item.append(message);
          }
          date.dateTime = row.created_at;
          date.textContent = new Date(row.created_at).toLocaleDateString("zh-CN");
          item.append(date);
          list.append(item);
        }
        page = nextPage;
        more.hidden = rows.length <= pageSize;
        status.textContent = list.children.length ? "" : "还没有小纸条。";
      } catch (error) {
        if (version === requestVersion) status.textContent = "小纸条暂时没能加载，可以点刷新。";
      } finally {
        if (version === requestVersion) more.disabled = false;
      }
    }

    form.onsubmit = async event => {
      event.preventDefault();
      if (submitting || role !== "listener") return;
      const title = form.elements.title.value.trim();
      const message = form.elements.message.value.trim();
      if (!title) { form.elements.title.focus(); return; }
      if (!draft || draft.title !== title || draft.message !== message)
        draft = {id:crypto.randomUUID(), title, message};
      submitting = true;
      for (const field of form.elements) field.disabled = true;
      feedback.textContent = "正在递小纸条…";
      try {
        const result = await table().insert(draft);
        if (result.error && result.error.code !== "23505") throw result.error;
        draft = null;
        form.reset();
        feedback.textContent = "小纸条递到啦。";
        await readNotes();
      } catch (error) {
        feedback.textContent = "暂时没能确认送达，文字已保留，可以再试一次。";
      } finally {
        submitting = false;
        for (const field of form.elements) field.disabled = false;
      }
    };
    more.onclick = () => readNotes(page + 1);
    $("#requests-refresh").onclick = () => readNotes();
    $("#requests-close").onclick = () => paper.close();
    button.onclick = () => {
      if (!submitting) feedback.textContent = "";
      paper.showModal();
      readNotes();
    };
    return function showFor(memberRole) {
      const listener = memberRole === "listener";
      button.textContent = listener ? "给我录这首" : "点歌小纸条";
      form.hidden = !listener;
      paper.querySelector("h3").textContent = listener ? "我点过的歌" : "她想听的歌";
    };
  }
  const showRequestsFor = setupSongRequests();

  async function enter(user) {
    const token=++generation;
    const row=unwrap(await client.from("cabinet_members").select("role").eq("id",user.id).maybeSingle());
    if(!row)throw Error("这个账号还没有唱片柜权限。");
    if(token!==generation)return;
    activeUser=user.id; role=row.role;
    showRequestsFor(role);
    login.hidden=true; main.hidden=false; $("#add").hidden=role!=="owner";
    await refresh();
  }
  login.onsubmit=async e=>{
    e.preventDefault();
    login.querySelector("button").disabled=true;
    try {
      const {user}=unwrap(await client.auth.signInWithPassword({email:$("#email").value.trim(),password:$("#password").value}));
      $("#password").value=""; await enter(user);
    }catch(err){$("#login-note").textContent="登录失败："+err.message;}
    finally{login.querySelector("button").disabled=false;}
  };
  $("#logout").onclick=async()=>{
    const result=await client.auth.signOut({scope:"local"});
    if(result.error)notice.textContent=result.error.message;
    else location.reload();
  };
  client.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT" && activeUser)location.reload();});
  $("#reload").onclick=refresh;
  // Renew playback URLs on return and before their one-hour expiry.
  document.addEventListener("visibilitychange",()=>{if(!document.hidden && activeUser && !dialog.open)refresh();});
  setInterval(()=>{if(activeUser&&!document.hidden&&!dialog.open)refresh();},45*60*1000);

  let mode, target, picture, dx=0, dy=0, pointer, imageVersion=0, busy=false;
  function openEditor(kind) {
    mode=kind; target=records[0]?.dataset.id;
    form.reset(); imageVersion++; picture=null; pointer=null;
    canvas.hidden=$("#zoom-field").hidden=progress.hidden=true;
    $("#song-field").hidden=kind==="cover";
    picker.accept=kind==="cover"?"image/*":"audio/*,.m4a,.mp3,.wav,.aac,.ogg";
    form.querySelector("h2").textContent=kind==="cover"?"换封面":"上传录音";
    $("#save").textContent=kind==="cover"?"保存封面":"放进唱片柜";
    editNote.textContent=""; dialog.showModal();
  }
  $("#cover").onclick=()=>openEditor("cover"); $("#add").onclick=()=>openEditor("audio");
  $("#cancel").onclick=()=>dialog.close();
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  dialog.onclose=()=>{imageVersion++;picture=null;};
  function draw() {
    if(!picture)return;
    const s=512, ratio=Math.max(s/picture.width,s/picture.height)*Number(zoom.value);
    const w=ratio*picture.width,h=ratio*picture.height;
    dx=Math.max((s-w)/2,Math.min((w-s)/2,dx)); dy=Math.max((s-h)/2,Math.min((h-s)/2,dy));
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="#f6f0e4";ctx.fillRect(0,0,s,s);
    ctx.drawImage(picture,(s-w)/2+dx,(s-h)/2+dy,w,h);
  }
  zoom.oninput=draw;
  canvas.onpointerdown=e=>{if(!e.isPrimary)return;pointer=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);};
  canvas.onpointermove=e=>{if(!pointer||!e.isPrimary)return;
    const ratio=512/canvas.getBoundingClientRect().width;
    dx+=(e.clientX-pointer[0])*ratio;dy+=(e.clientY-pointer[1])*ratio;pointer=[e.clientX,e.clientY];draw();};
  canvas.onlostpointercapture=()=>{pointer=null;};
  picker.onchange=async()=>{
    const file=picker.files[0];if(!file)return;
    if(mode==="audio"){song.value=file.name.replace(/\.[^.]+$/,"").slice(0,80);return;}
    const version=++imageVersion, url=URL.createObjectURL(file);
    picture=null;canvas.hidden=$("#zoom-field").hidden=true;
    try{const img=new Image();img.src=url;await img.decode();if(version!==imageVersion)return;
      picture=img;dx=dy=0;zoom.value=1;draw();canvas.hidden=$("#zoom-field").hidden=false;editNote.textContent="";
    }catch{editNote.textContent="无法打开，请试试 JPG 或 PNG。";}finally{URL.revokeObjectURL(url);}
  };
  async function upload(path,blob,type,overwrite) {
    const session=unwrap(await client.auth.getSession()).session;
    if(!session)throw Error("请重新登录。");
    await new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      xhr.open("POST",config.url.replace(/\/$/,"")+"/storage/v1/object/cabinet-private/"+path);
      xhr.setRequestHeader("apikey",config.publishableKey);
      xhr.setRequestHeader("Authorization","Bearer "+session.access_token);
      xhr.setRequestHeader("Content-Type",type);
      xhr.setRequestHeader("x-upsert",String(overwrite));
      xhr.upload.onprogress=e=>{if(e.lengthComputable)progress.value=100*e.loaded/e.total;};
      xhr.onload=()=>xhr.status>=200&&xhr.status<300?resolve():reject(Error("上传未完成（"+xhr.status+"），请检查权限和文件大小。"));
      xhr.onerror=()=>reject(Error("网络中断，请刷新唱片确认是否已上传。"));
      xhr.send(blob);
    });
  }
  form.onsubmit=async e=>{
    e.preventDefault();if(busy)return;
    const file=picker.files[0],name=song.value.trim();if(!file)return;
    if(mode==="audio"&&!name){song.focus();return;}
    if(mode==="cover"&&!picture){editNote.textContent="请先选一张可以预览的图片。";return;}
    busy=true;
    const fields=[...form.elements];fields.forEach(el=>el.disabled=true);
    progress.hidden=false;progress.value=0;editNote.textContent="正在上传…";
    try {
      if(mode==="audio"){
        const hex=Array.from(new TextEncoder().encode(name),b=>b.toString(16).padStart(2,"0")).join("");
        const ext=file.name.match(/\.([a-zA-Z0-9]{1,8})$/)?.[1].toLowerCase()||"audio";
        const id=Date.now()+"_"+crypto.randomUUID()+"_"+hex+"."+ext;
        await upload("audio/"+id,file,file.type||"application/octet-stream",false);
      }else{
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.9));
        if(!blob)throw Error("无法生成封面");
        await upload("covers/"+target+".jpg",blob,"image/jpeg",true);
      }
      dialog.close();await refresh();
    }catch(err){editNote.textContent=err.message;}
    finally{fields.forEach(el=>el.disabled=false);busy=false;}
  };
  try{const session=unwrap(await client.auth.getSession()).session;if(session)await enter(session.user);}
  catch(err){$("#login-note").textContent=err.message;}
})();
