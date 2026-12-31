# FieldMap Go 后端

这是一个独立的 Go API 项目，负责账号登录、会话、账号地图数据同步和高德地图服务代理。数据默认保存在 SQLite 文件中；前端可以单独运行，或由主项目的 Docker 镜像提供。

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
| `DATABASE_PATH` | `./data/fieldmap.sqlite` | SQLite 数据库文件 |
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

容器内数据库路径固定为 `/app/data/fieldmap.sqlite`，将 `/app/data` 挂载到宿主机可保留数据。

## API

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/auth/logout`
- `GET /api/sync`
- `PUT /api/sync`
- `GET /api/amap-config`
- `GET /healthz`

登录成功后，后端通过 `HttpOnly` Cookie 保存会话令牌；前端不会把令牌保存在 `localStorage`。Cookie 默认有效 30 天，应用启动时和每 12 小时调用 `POST /api/auth/refresh` 延长会话。刷新接口也接受旧版 `Authorization: Bearer <token>`，首次访问时会将旧令牌迁移到 Cookie。
