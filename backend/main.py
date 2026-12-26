#!/usr/bin/env python3
"""Shark3D backend - FastAPI.

- 托管 frontend/ 静态文件
- 代理生成请求到 TRELLIS 服务 (TRELLIS_URL / TRELLIS_KEY)
- 游客 cookie 限 1 次成功生成；所有者 OWNER_PASSWORD 登录无限次并可见 Key
Env: TRELLIS_URL, TRELLIS_KEY, OWNER_PASSWORD, PORT (default 8899)
"""
import os, secrets, time
from pathlib import Path

import httpx
from fastapi import FastAPI, UploadFile, File, Request, Form, Body
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

TRELLIS_URL = os.environ.get("TRELLIS_URL", "").rstrip("/")
TRELLIS_KEY = os.environ.get("TRELLIS_KEY", "")
OWNER_PASSWORD = os.environ.get("OWNER_PASSWORD", "")
PORT = int(os.environ.get("PORT", "8899"))
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"

app = FastAPI(title="Shark3D")
sessions = {}  # token -> expiry


def is_owner(req: Request) -> bool:
    t = req.cookies.get("owner_session", "")
    return t in sessions and sessions[t] > time.time()


@app.get("/api/me")
def me(req: Request):
    owner = is_owner(req)
    return {
        "owner": owner,
        "guest_used": req.cookies.get("guest_used") == "1",
        "key": TRELLIS_KEY if owner else None,
    }


@app.post("/api/login")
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


@app.post("/api/logout")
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
                files={"file": (file.filename or "image.png", data,
                                file.content_type or "image/png")},
                headers={"X-API-Key": TRELLIS_KEY},
            )
    except Exception as e:
        return JSONResponse({"error": f"连不上生成服务: {e}"}, 502)
    if resp.status_code != 200:
        return JSONResponse(
            {"error": f"生成服务返回 {resp.status_code}: {resp.text[:300]}"}, 502)
    r = Response(resp.content, media_type="model/gltf-binary",
                 headers={"Content-Disposition": "attachment; filename=model.glb"})
    if not owner:
        r.set_cookie("guest_used", "1", max_age=365 * 86400, samesite="lax")
    return r


@app.post("/api/text2image")
async def text2image(req: Request, payload: dict = Body(...)):
    # 权限同 /api/generate：游客次数已用完则拒绝；但生成参考图不扣 3D 次数（不写 guest_used）
    if not is_owner(req) and req.cookies.get("guest_used") == "1":
        return JSONResponse({"error": "游客免费次数已用完，登录后无限次"}, 403)
    if not TRELLIS_URL:
        return JSONResponse({"error": "服务器未配置 TRELLIS_URL"}, 500)
    prompt = str(payload.get("prompt") or "").strip()
    if not prompt:
        return JSONResponse({"error": "先输入文字描述"}, 400)
    if len(prompt) > 1000:
        return JSONResponse({"error": "描述太长（最多 1000 字）"}, 400)
    try:
        async with httpx.AsyncClient(timeout=300) as c:
            resp = await c.post(
                TRELLIS_URL + "/text2image",
                json={"prompt": prompt},
                headers={"X-API-Key": TRELLIS_KEY},
            )
    except Exception as e:
        return JSONResponse({"error": f"连不上生成服务: {e}"}, 502)
    if resp.status_code != 200:
        return JSONResponse(
            {"error": f"文生图服务返回 {resp.status_code}: {resp.text[:300]}"}, 502)
    return Response(resp.content,
                    media_type=resp.headers.get("content-type", "image/png"))


@app.get("/health")
def health():
    return {"ok": True, "trellis_configured": bool(TRELLIS_URL)}


@app.get("/")
def index():
    return FileResponse(FRONTEND_DIR / "index.html")


app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=PORT)
