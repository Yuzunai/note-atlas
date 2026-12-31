# FieldMap Go 后端

这是一个独立的 Go API 项目，负责账号登录、邀请码、管理员权限、地图同步和高德地图服务代理。独立运行默认使用 SQLite；项目根目录的 Docker Compose 部署使用 MariaDB，并在首次启动时导入旧 SQLite 账号、会话和标注。

## 本地运行

需要 Go 1.27 或更新版本。

```sh
cd backend
cp .env.example .env
go run .
```

服务默认监听 `http://localhost:8080`。首次启动会创建 SQLite 数据库和所需表。`GET /healthz` 可用于检查服务状态。

主要配置项：

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `PORT` | `8080` | HTTP 监听端口 |
| `DATABASE_DRIVER` | `sqlite` | `sqlite` 或 `mariadb` |
| `DATABASE_PATH` | `./data/fieldmap.sqlite` | SQLite 数据库文件 |
| `DB_HOST`, `DB_PORT` | `127.0.0.1`, `3306` | MariaDB 连接地址 |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | `fieldmap`, `fieldmap_app`, 空 | 应用专用 MariaDB 账号 |
| `ADMIN_PASSWORD` | 空 | 顶级虚拟管理员密码；留空时生成并写入日志 |
| `ADMIN_PASSWORD_FILE` | `./data/admin.password` | 随机管理员密码的持久化文件 |
| `AMAP_KEY` | 空 | 高德 Web JS API Key |
| `AMAP_SECURITY_CODE` | 空 | 高德安全密钥 |
| `STATIC_DIR` | `dist` | 可选的前端静态文件目录 |

相对路径按 `.env` 所在目录解析。独立运行时，可以不配置 `STATIC_DIR`，只提供 API。

## 构建二进制

```sh
cd backend
go build -trimpath -o fieldmap .
./fieldmap
```

## Docker

从项目根目录执行：

```sh
docker build -t fieldmap-go-backend ./backend
docker run --rm -p 8080:8080 \
  -v "$(pwd)/backend/data:/app/data" \
  --env-file backend/.env \
  fieldmap-go-backend
```

`docker compose up -d --build` 会启动 MariaDB 和 Go 服务。MariaDB 使用 `.env` 中的 `DB_USER`/`DB_PASSWORD` 作为应用账号；Go 服务不使用 root 数据库账号。首次启动会从 `./data/fieldmap.sqlite` 导入旧数据；若旧 Compose 命名卷存在，也会检查旧卷里的 SQLite 文件。源 SQLite 文件保持不变，MariaDB 内的迁移标记防止重复导入。

主地图在 `http://localhost:8080/`，独立管理前端在 `http://localhost:8081/`。顶级管理员 `admin` 不写入用户表；`ADMIN_PASSWORD` 留空时，随机密码保存到持久化文件并写入 Go 服务日志，可用 `docker compose logs fieldmap` 查看。管理后台可以生成/撤销邀请码、禁用/删除用户、调整普通用户管理员角色，并更新全局广播标注。

独立管理前端源文件位于项目根目录的 `admin/`，可用 `npm --prefix admin run dev` 开发或 `npm --prefix admin run build` 单独构建。它在 Compose 中作为独立服务监听 8081，并通过 Nginx 代理到 Go API。

## API

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `GET /api/auth/me`
- `POST /api/auth/logout`
- `GET /api/public-map`（无需登录，只返回管理员广播标注）
- `POST /api/admin/auth/login`
- `POST /api/admin/auth/refresh`
- `POST /api/admin/auth/logout`
- `/api/admin/*`（仅后台管理员）
- `GET /api/sync`
- `PUT /api/sync`
- `GET /api/amap-config`
- `GET /healthz`

登录成功后，后端通过 `HttpOnly` Cookie 保存会话令牌；前端不会把令牌保存在 `localStorage`。Cookie 默认有效 30 天，应用启动时和每 12 小时调用 `POST /api/auth/refresh` 延长会话。刷新接口也接受旧版 `Authorization: Bearer <token>`，首次访问时会将旧令牌迁移到 Cookie。

主应用拒绝 `admin` 账号登录，只使用 `fieldmap_session` 普通会话 Cookie。管理后台使用独立的 `fieldmap_admin_session` Cookie（限定 `/api/admin` 路径），并只接受 `/api/admin/auth/*` 会话；在管理后台退出不会退出主应用，主应用退出也不会退出管理后台。

未登录的访客可以打开地图浏览管理员广播标注，但不能创建、编辑、拖动、导入或删除标注；登录后才可编辑个人标注并同步。
