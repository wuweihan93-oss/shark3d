import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

// ---- three.js 预览 ----
const el=document.getElementById('view');
const scene=new THREE.Scene();scene.background=new THREE.Color(0x181820);
const cam=new THREE.PerspectiveCamera(45,el.clientWidth/el.clientHeight,0.01,100);
cam.position.set(2,1.5,2.5);
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setSize(el.clientWidth,el.clientHeight);el.appendChild(renderer.domElement);
const controls=new OrbitControls(cam,renderer.domElement);
scene.add(new THREE.AmbientLight(0xffffff,1.2));
const dl=new THREE.DirectionalLight(0xffffff,2);dl.position.set(3,5,2);scene.add(dl);
let model=null;
function loadGLB(url){
  new GLTFLoader().load(url,g=>{
    if(model)scene.remove(model);
    model=g.scene;
    const box=new THREE.Box3().setFromObject(model);
    const c=box.getCenter(new THREE.Vector3()),s=box.getSize(new THREE.Vector3()).length();
    model.position.sub(c);model.scale.setScalar(2/s);
    scene.add(model);
  });
}
(function loop(){requestAnimationFrame(loop);controls.update();renderer.render(scene,cam);})();

// ---- 登录 / 游客状态 ----
const auth=document.getElementById('auth');
async function refreshAuth(){
  const s=await (await fetch('/api/me')).json();
  if(s.owner){
    auth.innerHTML=`<b>所有者模式</b> · 无限次<br><span class="muted">API Key: ${s.key||'(未配置)'} </span>
    <button id="logout">退出</button>`;
    document.getElementById('logout').onclick=async()=>{
      await fetch('/api/logout',{method:'POST'});refreshAuth();
    };
  }else{
    auth.innerHTML=`<b>游客模式</b> · 免费生成 1 次 ${s.guest_used?'(已用完)':''}
    <form id="lf" style="margin-top:8px"><input type="password" name="password" placeholder="所有者密码">
    <button>登录</button> <span class="muted" id="le"></span></form>`;
    document.getElementById('lf').onsubmit=async e=>{
      e.preventDefault();
      const r=await fetch('/api/login',{method:'POST',body:new FormData(e.target)});
      if(r.ok) refreshAuth();
      else document.getElementById('le').textContent=(await r.json()).error;
    };
  }
}
refreshAuth();

// ---- 上传生成 ----
let glbUrl=null;
document.getElementById('go').onclick=async()=>{
  const f=document.getElementById('img').files[0];
  const st=document.getElementById('status');
  if(!f){st.textContent='先选图片';return;}
  const btn=document.getElementById('go');btn.disabled=true;
  st.textContent='生成中，约1分钟…';
  const fd=new FormData();fd.append('file',f);
  try{
    const r=await fetch('/api/generate',{method:'POST',body:fd});
    if(!r.ok){st.textContent=(await r.json()).error;}
    else{
      const blob=await r.blob();
      glbUrl=URL.createObjectURL(blob);
      document.getElementById('dl').disabled=false;
      st.textContent='生成完成';
      loadGLB(glbUrl);
      refreshAuth();
    }
  }catch(e){st.textContent='出错: '+e;}
  btn.disabled=false;
};
document.getElementById('dl').onclick=()=>{
  const a=document.createElement('a');a.href=glbUrl;a.download='model.glb';a.click();
};
