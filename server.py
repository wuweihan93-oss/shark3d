#!/usr/bin/env python3
"""Shark3D - single-file 3D generation web app.
Frontend + backend proxy to a TRELLIS service.
Env: TRELLIS_URL, TRELLIS_KEY, OWNER_PASSWORD, PORT (default 8899)
"""
import os, secrets, hashlib, time
import httpx
from fastapi import FastAPI, UploadFile, File, Request, Form
from fastapi.responses import HTMLResponse, JSONResponse, Response

TRELLIS_URL = os.environ.get("TRELLIS_URL", "").rstrip("/")
TRELLIS_KEY = os.environ.get("TRELLIS_KEY", "")
OWNER_PASSWORD = os.environ.get("OWNER_PASSWORD", "")
PORT = int(os.environ.get("PORT", "8899"))

app = FastAPI()
sessions = {}  # token -> expiry

def is_owner(req: Request) -> bool:
    t = req.cookies.get("owner_session", "")
    return t in sessions and sessions[t] > time.time()

@app.get("/", response_class=HTMLResponse)
def index(req: Request):
    owner = is_owner(req)
    guest_used = req.cookies.get("guest_used") == "1"
    return HTML.replace("__OWNER__", "true" if owner else "false") \
               .replace("__GUEST_USED__", "true" if guest_used else "false") \
               .replace("__KEY__", TRELLIS_KEY if owner else "")

@app.post("/login")
def login(password: str = Form(...)):
    if not OWNER_PASSWORD:
        return JSONResponse({"ok": False, "error": "服务器未设置 OWNER_PASSWORD"}, 500)
    if not secrets.compare_digest(password, OWNER_PASSWORD):
        return JSONResponse({"ok": False, "error": "密码不对"}, 401)
    token = secrets.token_urlsafe(32)
    sessions[token] = time.time() + 7 * 86400
    r = JSONResponse({"ok": True})
    r.set_cookie("owner_session", token, httponly=True, max_age=7 * 86400, samesite="lax")
    return r

@app.post("/logout")
def logout(req: Request):
    sessions.pop(req.cookies.get("owner_session", ""), None)
    r = JSONResponse({"ok": True})
    r.delete_cookie("owner_session")
    return r

@app.post("/api/generate")
async def generate(req: Request, file: UploadFile = File(...)):
    owner = is_owner(req)
    if not owner and req.cookies.get("guest_used") == "1":
        return JSONResponse({"error": "游客免费次数已用完，登录后无限次"}, 403)
    if not TRELLIS_URL:
        return JSONResponse({"error": "服务器未配置 TRELLIS_URL"}, 500)
    data = await file.read()
    try:
        async with httpx.AsyncClient(timeout=300) as c:
            resp = await c.post(
                TRELLIS_URL + "/generate",
                files={"file": (file.filename or "image.png", data, file.content_type or "image/png")},
                headers={"X-API-Key": TRELLIS_KEY},
            )
    except Exception as e:
        return JSONResponse({"error": f"连不上生成服务: {e}"}, 502)
    if resp.status_code != 200:
        return JSONResponse({"error": f"生成服务返回 {resp.status_code}: {resp.text[:300]}"}, 502)
    r = Response(resp.content, media_type="model/gltf-binary",
                 headers={"Content-Disposition": "attachment; filename=model.glb"})
    if not owner:
        r.set_cookie("guest_used", "1", max_age=365 * 86400, samesite="lax")
    return r

@app.get("/health")
def health():
    return {"ok": True, "trellis_configured": bool(TRELLIS_URL)}

HTML = r"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Shark3D 生成</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;background:#111;color:#eee}
.wrap{max-width:900px;margin:auto;padding:20px}
.card{background:#1c1c22;border-radius:12px;padding:16px;margin:12px 0}
button{background:#4f7cff;color:#fff;border:0;padding:10px 18px;border-radius:8px;cursor:pointer;font-size:15px}
button:disabled{background:#555}
input[type=text],input[type=password]{padding:9px;border-radius:8px;border:1px solid #444;background:#222;color:#eee}
#view{width:100%;height:460px;background:#000;border-radius:12px}
.muted{color:#999;font-size:13px}
</style>
<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.160.0/build/three.module.js","three/addons/":"https://unpkg.com/three@0.160.0/examples/jsm/"}}</script>
</head><body><div class="wrap">
<h2>Shark3D 生成</h2>
<div class="card" id="auth"></div>
<div class="card">
  <p><b>上传图片生成 3D</b> <span class="muted">单物体、白底效果最好</span></p>
  <input type="file" id="img" accept="image/*">
  <button id="go">生成 3D</button>
  <span id="status" class="muted"></span>
  <p class="muted">文字描述生成：先用任意文生图工具生成白底参考图，再上传到这里转 3D。</p>
</div>
<div class="card"><div id="view"></div>
<p><button id="dl" disabled>下载 GLB</button></p></div>
</div>
<script>
const OWNER=__OWNER__, GUEST_USED=__GUEST_USED__, KEY="__KEY__";
const auth=document.getElementById('auth');
if(OWNER){
  auth.innerHTML=`<b>所有者模式</b> · 无限次<br><span class="muted">API Key: ${KEY||'(未配置)'} </span>
  <button onclick="fetch('/logout',{method:'POST'}).then(()=>location.reload())">退出</button>`;
}else{
  auth.innerHTML=`<b>游客模式</b> · 免费生成 1 次 ${GUEST_USED?'(已用完)':''}
  <form id="lf" style="margin-top:8px"><input type="password" name="password" placeholder="所有者密码">
  <button>登录</button> <span class="muted" id="le"></span></form>`;
  document.getElementById('lf').onsubmit=async e=>{
    e.preventDefault();
    const r=await fetch('/login',{method:'POST',body:new FormData(e.target)});
    if(r.ok) location.reload();
    else document.getElementById('le').textContent=(await r.json()).error;
  };
}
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
    if(!r.ok){st.textContent=(await r.json()).error;btn.disabled=false;return;}
    const blob=await r.blob();
    glbUrl=URL.createObjectURL(blob);
    document.getElementById('dl').disabled=false;
    st.textContent='生成完成';
    window.loadGLB(glbUrl);
  }catch(e){st.textContent='出错: '+e;}
  btn.disabled=false;
};
document.getElementById('dl').onclick=()=>{
  const a=document.createElement('a');a.href=glbUrl;a.download='model.glb';a.click();
};
</script>
<script type="module">
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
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
window.loadGLB=url=>{
  new GLTFLoader().load(url,g=>{
    if(model)scene.remove(model);
    model=g.scene;
    const box=new THREE.Box3().setFromObject(model);
    const c=box.getCenter(new THREE.Vector3()),s=box.getSize(new THREE.Vector3()).length();
    model.position.sub(c);model.scale.setScalar(2/s);
    scene.add(model);
  });
};
(function loop(){requestAnimationFrame(loop);controls.update();renderer.render(scene,cam);})();
</script>
</body></html>"""

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=PORT)
