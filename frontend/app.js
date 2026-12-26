import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ---------- three.js 预览 ----------
const el=$('view');
const scene=new THREE.Scene();scene.background=new THREE.Color(0x14141c);
const cam=new THREE.PerspectiveCamera(45,el.clientWidth/el.clientHeight,0.01,100);
const CAM_HOME=new THREE.Vector3(2,1.5,2.5);cam.position.copy(CAM_HOME);
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.setSize(el.clientWidth,el.clientHeight);el.appendChild(renderer.domElement);
const controls=new OrbitControls(cam,renderer.domElement);
controls.enableDamping=true;controls.autoRotateSpeed=2.5;
scene.add(new THREE.AmbientLight(0xffffff,1.2));
const dl1=new THREE.DirectionalLight(0xffffff,2);dl1.position.set(3,5,2);scene.add(dl1);
const dl2=new THREE.DirectionalLight(0xffffff,0.8);dl2.position.set(-3,2,-2);scene.add(dl2);
scene.add(new THREE.GridHelper(4,20,0x33334a,0x22222f));
let model=null,wire=false;
function applyWire(){model?.traverse(o=>{if(o.isMesh)o.material.wireframe=wire;});}
function loadGLB(url){
  new GLTFLoader().load(url,g=>{
    if(model)scene.remove(model);
    model=g.scene;
    const box=new THREE.Box3().setFromObject(model);
    const c=box.getCenter(new THREE.Vector3()),s=box.getSize(new THREE.Vector3()).length()||1;
    model.position.sub(c);model.scale.setScalar(2/s);
    applyWire();scene.add(model);
    $('viewEmpty').style.display='none';
  },undefined,()=>setStatus('模型加载失败','err'));
}
addEventListener('resize',()=>{
  cam.aspect=el.clientWidth/el.clientHeight;cam.updateProjectionMatrix();
  renderer.setSize(el.clientWidth,el.clientHeight);
});
(function loop(){requestAnimationFrame(loop);controls.update();renderer.render(scene,cam);})();

$('btnWire').onclick=e=>{wire=!wire;applyWire();e.target.classList.toggle('on',wire);};
$('btnSpin').onclick=e=>{controls.autoRotate=!controls.autoRotate;e.target.classList.toggle('on',controls.autoRotate);};
$('btnReset').onclick=()=>{cam.position.copy(CAM_HOME);controls.target.set(0,0,0);};

// ---------- 选项卡 ----------
document.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{
  document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===t));
  document.querySelectorAll('.panel').forEach(p=>p.classList.toggle('active',p.id==='tab-'+t.dataset.tab));
});

// ---------- 上传区 ----------
const drop=$('drop'),imgInput=$('img');
drop.onclick=()=>imgInput.click();
['dragover','dragenter'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('over');}));
['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('over');}));
drop.addEventListener('drop',e=>{
  const f=e.dataTransfer.files[0];
  if(f){imgInput.files=e.dataTransfer.files;showPreview(f);}
});
imgInput.onchange=()=>{if(imgInput.files[0])showPreview(imgInput.files[0]);};
function showPreview(f){
  const p=$('preview');p.src=URL.createObjectURL(f);p.hidden=false;
  $('dropHint').hidden=true;
  if(!$('name').value)$('name').value=f.name.replace(/\.[^.]+$/,'');
}
for(const id of ['vFront','vSide','vBack']){
  $(id).onchange=e=>{
    const f=e.target.files[0],im=e.target.parentElement.querySelector('img');
    if(f){im.src=URL.createObjectURL(f);im.hidden=false;}
  };
}

// ---------- 登录 / 游客状态 ----------
async function refreshAuth(){
  const auth=$('auth');
  let s;
  try{s=await (await fetch('/api/me')).json();}
  catch{auth.textContent='连不上后端服务';return;}
  if(s.owner){
    auth.innerHTML=`<span class="badge owner">所有者</span><b>无限次生成</b>
      <div class="keyRow"><span class="muted">API Key</span><code>${esc(s.key||'(未配置)')}</code>
      <button id="copyKey">复制</button><button id="logout">退出登录</button></div>`;
    $('copyKey').onclick=async e=>{
      try{await navigator.clipboard.writeText(s.key||'');e.target.textContent='已复制';}
      catch{e.target.textContent='复制失败';}
      setTimeout(()=>e.target.textContent='复制',1500);
    };
    $('logout').onclick=async()=>{await fetch('/api/logout',{method:'POST'});refreshAuth();};
  }else{
    auth.innerHTML=`<span class="badge guest">游客</span><b>免费生成 1 次</b>
      <span class="muted">${s.guest_used?'已用完，登录后无限次':'失败不算次数'}</span>
      <form id="lf" class="row"><input type="password" name="password" placeholder="所有者密码" autocomplete="current-password">
      <button class="primary">登录</button><span class="status err" id="le"></span></form>`;
    $('lf').onsubmit=async e=>{
      e.preventDefault();
      const r=await fetch('/api/login',{method:'POST',body:new FormData(e.target)});
      if(r.ok)refreshAuth();
      else $('le').textContent=(await r.json().catch(()=>({}))).error||'登录失败';
    };
  }
}
refreshAuth();

// ---------- 模型库（localStorage 索引 + IndexedDB 存 GLB） ----------
const LIB_KEY='shark3d_library';
const libIndex=()=>{try{return JSON.parse(localStorage.getItem(LIB_KEY))||[];}catch{return[];}};
const saveIndex=a=>localStorage.setItem(LIB_KEY,JSON.stringify(a));
function idb(){
  return new Promise((res,rej)=>{
    const r=indexedDB.open('shark3d',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('models');
    r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);
  });
}
async function idbPut(id,blob){
  const db=await idb();
  return new Promise((res,rej)=>{
    const tx=db.transaction('models','readwrite');
    tx.objectStore('models').put(blob,id);
    tx.oncomplete=res;tx.onerror=()=>rej(tx.error);
  });
}
async function idbGet(id){
  const db=await idb();
  return new Promise((res,rej)=>{
    const rq=db.transaction('models').objectStore('models').get(id);
    rq.onsuccess=()=>res(rq.result);rq.onerror=()=>rej(rq.error);
  });
}
async function idbDel(id){
  const db=await idb();
  return new Promise(res=>{
    const tx=db.transaction('models','readwrite');
    tx.objectStore('models').delete(id);tx.oncomplete=res;tx.onerror=res;
  });
}
const fmtSize=b=>b>1048576?(b/1048576).toFixed(1)+' MB':Math.round(b/1024)+' KB';
let currentUrl=null,currentName='model';
function setCurrent(blob,name){
  if(currentUrl)URL.revokeObjectURL(currentUrl);
  currentUrl=URL.createObjectURL(blob);currentName=name||'model';
  $('dl').disabled=false;loadGLB(currentUrl);
}
$('dl').onclick=()=>{
  const a=document.createElement('a');
  a.href=currentUrl;a.download=currentName+'.glb';a.click();
};
function renderLibrary(){
  const items=libIndex(),box=$('library');
  if(!items.length){box.innerHTML='<p class="muted">暂无模型，生成第一个吧。</p>';return;}
  box.innerHTML=items.map(m=>`<div class="libItem">
    <div class="libMeta"><b>${esc(m.name)}</b>
    <span class="muted">${new Date(m.time).toLocaleString('zh-CN')} · ${fmtSize(m.size)} · ${esc(m.source)}</span></div>
    <button data-act="view" data-id="${m.id}">预览</button>
    <button data-act="dl" data-id="${m.id}">下载 GLB</button>
    <button data-act="del" data-id="${m.id}">删除</button></div>`).join('');
  box.querySelectorAll('button').forEach(b=>b.onclick=async()=>{
    const m=libIndex().find(x=>x.id===b.dataset.id);if(!m)return;
    if(b.dataset.act==='del'){
      saveIndex(libIndex().filter(x=>x.id!==m.id));await idbDel(m.id);renderLibrary();return;
    }
    const blob=await idbGet(m.id);
    if(!blob){setStatus('模型文件已不在本浏览器中','err');return;}
    if(b.dataset.act==='view'){setCurrent(blob,m.name);el.scrollIntoView({behavior:'smooth'});}
    else{
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob);a.download=m.name+'.glb';a.click();
    }
  });
}
renderLibrary();

// ---------- 生成 ----------
function setStatus(t,cls=''){const s=$('status');s.textContent=t;s.className='status '+cls;}
let timer=null;
function setGenerating(on){
  $('genStatus').hidden=!on;
  $('go').disabled=on;$('goViews').disabled=on;
  $('goText').disabled=on;$('regenText').disabled=on;$('confirmText').disabled=on;
  clearInterval(timer);
  if(on){
    const t0=Date.now();$('genTime').textContent='0';
    timer=setInterval(()=>$('genTime').textContent=Math.round((Date.now()-t0)/1000),500);
  }
}
async function generate(file,name,source){
  if(!file){setStatus('先选图片','err');return;}
  setStatus('');setGenerating(true);
  $('genText').textContent=`正在生成「${name}」…`;
  const fd=new FormData();fd.append('file',file);
  try{
    const r=await fetch('/api/generate',{method:'POST',body:fd});
    if(!r.ok){
      setStatus((await r.json().catch(()=>({}))).error||`生成失败（${r.status}）`,'err');
    }else{
      const blob=await r.blob();
      const id=Date.now().toString(36)+Math.random().toString(36).slice(2,7);
      try{
        await idbPut(id,blob);
        const items=libIndex();
        items.unshift({id,name,time:Date.now(),size:blob.size,source});
        saveIndex(items);renderLibrary();
      }catch{/* 存库失败不影响预览下载 */}
      setCurrent(blob,name);
      setStatus(`生成完成：${name}（${fmtSize(blob.size)}），已存入模型库`,'ok');
      refreshAuth();
    }
  }catch(e){setStatus('出错: '+e.message,'err');}
  setGenerating(false);
}
$('go').onclick=()=>generate(imgInput.files[0],$('name').value.trim()||'未命名模型','上传图片');
$('goViews').onclick=()=>generate($('vFront').files[0],$('nameViews').value.trim()||'未命名模型','三视图（正面）');

// ---------- 文字描述 → 参考图 → 转 3D ----------
let refFile=null,refUrl=null;
async function genReference(){
  const prompt=$('prompt').value.trim();
  if(!prompt){setStatus('先输入文字描述','err');return;}
  setStatus('');setGenerating(true);
  $('genText').textContent='正在生成参考图…';
  try{
    const r=await fetch('/api/text2image',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({prompt}),
    });
    if(!r.ok){
      setStatus((await r.json().catch(()=>({}))).error||`参考图生成失败（${r.status}）`,'err');
    }else{
      const blob=await r.blob();
      refFile=new File([blob],'reference.png',{type:blob.type||'image/png'});
      if(refUrl)URL.revokeObjectURL(refUrl);
      refUrl=URL.createObjectURL(blob);
      $('refPreview').src=refUrl;
      $('refBox').hidden=false;
      if(!$('nameText').value)$('nameText').value=prompt.slice(0,30);
      setStatus('参考图生成好了，满意就点「确认，转 3D」，不满意可重新生成','ok');
    }
  }catch(e){setStatus('出错: '+e.message,'err');}
  setGenerating(false);
}
$('goText').onclick=genReference;
$('regenText').onclick=genReference;
$('confirmText').onclick=()=>{
  if(!refFile){setStatus('先生成参考图','err');return;}
  generate(refFile,$('nameText').value.trim()||$('prompt').value.trim().slice(0,30)||'未命名模型','文字描述');
};
