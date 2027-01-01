# 笔记地图 NoteAtlas 管理后台

这是独立的 Vite 前端项目，调用 `admin-backend/` 中的管理 API。先在根目录运行 `npm run admin:api` 启动管理后端。

```sh
npm ci
npm run dev
```

开发服务器在 `http://localhost:5174`，会把 `/api` 请求代理到 `http://127.0.0.1:8082`。Compose 部署时，独立 Nginx 服务在 `http://localhost:8001/` 提供后台页面，并将 `/api` 代理到 admin-api 服务；主地图由宿主机 `8000` 提供。

管理员可管理邀请码、用户状态和数据库用户的管理员角色，也可导入当前浏览器保存的标注并发布全局地图广播。顶级 `admin` 账号不出现在用户列表或数据库用户表中。

主应用和后台使用身份服务签发的共享会话。部署时请使用相同主机名，退出任一端会退出共享会话。
