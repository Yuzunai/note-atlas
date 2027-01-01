# 笔记地图 NoteAtlas

[English](README.md)

笔记地图基于高德地图、Vite 前端和 Go API，提供独立管理后台，支持 SQLite 和 MariaDB。

## 功能

- 在地图上创建和编辑地点、区域及楼栋标注。
- 登录后同步个人标注。
- 访客可浏览公开广播。
- 在后台管理账号、邀请码、权限和广播。

## Docker 快速启动

需要 Docker 和支持 `include` 的 Docker Compose。

```bash
cp .env.example .env
# 启动前编辑 .env
docker compose up -d --build
```

将 `AMAP_KEY` 和 `AMAP_SECURITY_CODE` 设置为高德 Web JS API 凭据。示例默认使用 SQLite。使用 MariaDB 时设置 `DATABASE_DRIVER=mariadb`，并将两个数据库密码替换为不同的强密码。

主应用位于 http://localhost:8000 ，管理后台位于 http://localhost:8001 。通过 `docker compose ps` 查看状态，API 健康检查地址为 http://localhost:8000/healthz 。

在 `.env` 中设置顶级 `admin` 账号的 `ADMIN_PASSWORD`。留空时服务会生成密码并保存到管理员密钥卷，首次生成时可从 fieldmap 服务日志获取。普通用户注册需要邀请码。

## 身份服务与单点登录

身份服务独立保存账号并签发 RS256 令牌。主应用和后台在同一主机名下共享会话。已有部署请先按[身份迁移说明](identity/README.md)导入账号。

## 数据存储

| 模式 | 宿主机存储 |
| --- | --- |
| SQLite | `./data/fieldmap.sqlite` |
| MariaDB | `./data/${DB_NAME:-fieldmap}` |
| Docker 开发环境 | `./data/fieldmap_dev` |

不要将数据库文件、密码和备份提交到 Git。切换数据库前请备份并停止写入。修改驱动不会同步已有数据。迁移脚本和覆盖选项见[数据库迁移说明](backend/README.md#双向迁移与切库)。使用新的目录挂载前，旧命名数据库卷需要先迁移。

## 开发

Docker 热更新开发需要在 `.env` 中配置 MariaDB 密码，然后运行

```bash
docker compose -f compose.dev.yml up -d
docker compose -f compose.dev.yml logs -f api web admin
```

主应用使用 http://localhost:3000 ，后台使用 http://localhost:5174 ，API 使用 http://localhost:3001 。通过 `docker compose -f compose.dev.yml down` 停止。详情见 [DEV.md](DEV.md)。

原生开发需要 Node.js 22 和 Go 1.27。准备好 `.env` 后，在不同终端运行

```bash
npm ci
npm --prefix admin ci
npm run api
```

```bash
npm run dev
```

```bash
npm run admin:dev
```

原生 API 启动前先运行 `go -C identity run .`。Vite 使用 5173 和 5174 端口，主 API 使用 3001 端口。另开终端运行 `npm run admin:api`，管理 API 使用 8082 端口。

## 构建

```bash
npm run build
npm run admin:build
go -C backend build -o /tmp/fieldmap .
go -C admin-backend build -o /tmp/fieldmap-admin .
```

## 项目结构

- `src.js`、`style.css` 主地图界面
- `admin/` 独立管理前端
- `backend/`、`admin-backend/` 独立 Go 服务入口
- `server/` 共享数据库、认证和 API 实现
- `identity/` 身份服务与账号迁移
- `compose.*.yml` 部署与开发服务
- `scripts/` 开发和数据库迁移脚本

API 接口和配置见[后端说明](backend/README.md)。
