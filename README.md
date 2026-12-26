# Shark3D

图片转 3D 模型（GLB）Web 应用。前端上传图片，后端代理到 TRELLIS GPU 服务生成，three.js 在线预览并下载。

## 架构

```
浏览器
  │  http://服务器:8899
  ▼
backend/main.py  (FastAPI)
  ├─ 托管 frontend/ 静态文件 (index.html / app.js / style.css)
  ├─ /api/me /api/login /api/logout   登录与游客状态
  └─ /api/generate ──代理──► TRELLIS 服务 (GPU, POST /generate, X-API-Key)
```

- 游客：cookie 限 1 次成功生成。
- 所有者：`OWNER_PASSWORD` 登录，无限次，页面显示 API Key。
- Key 只存在服务器环境变量里，不进仓库、不下发给游客。

## 目录

```
frontend/          前端（原生 HTML/JS/CSS + three.js CDN）
  index.html
  app.js           登录、上传生成、three.js 预览
  style.css
backend/
  main.py          FastAPI 后端
  requirements.txt
deploy.sh          一键部署（Ubuntu + systemd）
```

## 部署（腾讯云 Ubuntu）

```bash
git clone https://github.com/wuweihan93-oss/shark3d.git
cd shark3d
nano deploy.sh   # 改顶部 TRELLIS_URL / TRELLIS_KEY / OWNER_PASSWORD 三行
sudo bash deploy.sh
```

然后在腾讯云控制台安全组放行入站 TCP 8899，浏览器打开 `http://服务器IP:8899`。

改配置后重跑 `sudo bash deploy.sh` 即可。看日志：`journalctl -u shark3d -f`。

## 本地运行

```bash
pip install -r backend/requirements.txt
TRELLIS_URL=https://你的隧道地址 TRELLIS_KEY=你的Key OWNER_PASSWORD=自设密码 \
  python3 backend/main.py
```

## 环境变量

| 变量 | 说明 |
|---|---|
| `TRELLIS_URL` | TRELLIS 生成服务地址（如 pinggy 隧道，过期需更新） |
| `TRELLIS_KEY` | TRELLIS 服务 API Key |
| `OWNER_PASSWORD` | 所有者登录密码，至少 8 位 |
| `PORT` | 监听端口，默认 8899 |
