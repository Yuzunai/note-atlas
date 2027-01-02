# 笔记地图 NoteAtlas Go 后端

这是主应用的 Go API 项目，负责账号登录、地图同步和高德地图服务代理。身份服务位于 `identity/`，启动和迁移见 [身份服务说明](../identity/README.md)。管理 API 位于 `admin-backend/`，共享数据库和认证代码位于 `server/`。独立运行和 Docker Compose 均支持 SQLite 和 MariaDB。

## 本地运行

需要 Go 1.27 或更新版本。

```sh
cp .env.example .env
cd backend
go run .
```

原生服务默认监听 `http://localhost:8080`。首次启动会创建 SQLite 数据库和所需表。`GET /healthz` 可用于检查服务状态。

主要配置项：

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `PORT` | `8080` | HTTP 监听端口 |
| `DATABASE_DRIVER` | `sqlite` | `sqlite` 或 `mariadb` |
| `DATABASE_PATH` | `./data/note-atlas.sqlite` | SQLite 数据库文件 |
| `DB_HOST`, `DB_PORT` | `127.0.0.1`, `3306` | MariaDB 连接地址 |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | `note_atlas`, `note_atlas_app`, 空 | 应用专用 MariaDB 账号 |
| `ADMIN_PASSWORD` | 空 | 顶级虚拟管理员密码；留空时生成并写入日志 |
| `ADMIN_PASSWORD_FILE` | `./data/admin.password` | 随机管理员密码的持久化文件 |
| `REDIS_ADDR`, `REDIS_PASSWORD` | 空 | 独立运行时的 Redis 地址和可选密码 |
| `AMAP_KEY` | 空 | 高德 Web JS API Key |
| `AMAP_SECURITY_CODE` | 空 | 高德安全密钥 |
| `STATIC_DIR` | `dist` | 可选的前端静态文件目录 |

相对路径按 `.env` 所在目录解析。独立运行时，可以不配置 `STATIC_DIR`，只提供 API。

## 构建二进制

```sh
cd backend
go build -trimpath -o note-atlas .
./note-atlas
```

## Docker

在项目根目录运行 `docker compose up -d --build`。主应用使用根目录 Dockerfile，管理 API 使用 `admin-backend/Dockerfile`，主应用保存地图数据，管理前端通过 admin-api 访问身份服务。

### Compose 数据库选择

使用支持 `include` 的 Docker Compose。在项目根目录的 `.env` 中设置 `DATABASE_DRIVER`，首次部署运行 `docker compose up -d --build`。入口文件将 `compose.base.yml` 与所选数据库的配置合并。

| 配置 | 服务与存储 |
| --- | --- |
| `DATABASE_DRIVER=sqlite` | 启动 redis、identity、note-atlas、admin-api 和 admin。读写宿主机 `./data/note-atlas.sqlite`，目录需可写，无需 MariaDB 密码。容器在 `/app/data` 下自动选择数据库文件。 |
| `DATABASE_DRIVER=mariadb` | 另启动 mariadb，等待健康检查通过再启动 Go。设置 `DB_PASSWORD` 和 `MARIADB_ROOT_PASSWORD`，应用使用非 root 的 `DB_USER`。数据目录为 `./data/${DB_NAME:-note_atlas}`。 |

示例文件选择 SQLite。旧部署缺少该变量时 Compose 默认使用 MariaDB，独立 Go 默认使用 SQLite。

### Redis

生产和开发 Compose 自动启动独立 Redis，身份服务与地图 API 通过内部网络访问 `redis:6379`。Redis 不映射宿主机端口，内存上限为 128 MB，使用 LRU 淘汰，关闭持久化。缓存丢失时由数据库重建。已有部署在项目根目录执行 `docker compose up -d --build` 即可启用，身份服务启动时自动升级会话表。

独立运行时，在身份服务和主 API 的环境中设置 `REDIS_ADDR=127.0.0.1:6379`。有密码时设置 `REDIS_PASSWORD`。留空地址则直接使用数据库。每套部署使用独立 Redis 实例，避免不同地图库的广播版本冲突。

公开地图和登录同步共用广播缓存。数据库版本变化后立即使用新键，旧键在 5 分钟内过期。个人标注和颜色设置直接读取数据库。身份服务缓存刷新凭证摘要，按会话剩余有效期设置 TTL。详情见[身份服务说明](../identity/README.md)。

### 从旧名称升级

备份数据并停止旧服务，沿用原 Compose 项目名和 `identity-data` 卷。MariaDB 请在 `.env` 中保留原 `DB_NAME`、`DB_USER` 和密码。若之前使用默认值，请显式设置 `DB_NAME=fieldmap`、`DB_USER=fieldmap_app`，以继续挂载原目录。SQLite 在未指定 `DATABASE_PATH` 时优先使用 `data/note-atlas.sqlite`，仅有旧文件 `data/fieldmap.sqlite` 时继续使用旧库。原生运行可通过 `NOTE_ATLAS_ROOT` 指定项目根目录。

确认配置后执行 `docker compose up -d --build --remove-orphans`，由 `note-atlas` 服务接替原主应用。旧会话可在有效期内继续使用，刷新时会更新 Cookie 名称。

### 切换数据库

切换前先备份数据，修改 `.env` 后执行 `docker compose up -d --remove-orphans`。此命令会移除同一 Compose 项目中不再定义的容器，包括切到 SQLite 后的旧 MariaDB 容器，保留命名卷。用 `docker compose config --services` 查看所选服务。

两种地图数据库独立存储。账号数据库固定由 identity 服务管理。旧部署升级前请按 [身份迁移说明](../identity/README.md) 导入账号。切换地图数据库不会同步账号库，也不会自动复制地图数据。

主地图在 `http://localhost:8000/`，独立管理前端在 `http://localhost:8001/`。顶级管理员 `admin` 不写入用户表；`ADMIN_PASSWORD` 留空时，随机密码保存到持久化文件并写入 Go 服务日志，可用 `docker compose logs identity` 查看。管理后台可以生成/撤销邀请码、禁用/删除用户、调整普通用户管理员角色，并更新全局广播标注。

独立管理前端源文件位于项目根目录的 `admin/`，可用 `npm --prefix admin run dev` 开发或 `npm --prefix admin run build` 单独构建。它在 Compose 中作为独立服务监听 8001，并通过 Nginx 代理到 Go API。

## 双向迁移与切库

在项目根目录运行 `scripts/migrate-db.sh`。它会构建当前版本的 note-atlas 镜像，连接同一 Compose 项目的 MariaDB 和宿主机 SQLite 文件，沿用主应用的文件选择规则。实际迁移前在 `.env` 配好 MariaDB 的账号和密码，即使当前使用 SQLite 也需要。脚本只在需要时临时启动未运行的 MariaDB，结束后将其停止。

| 数据流向 | 只统计源库 | 写入空目标库 |
| --- | --- | --- |
| MariaDB → SQLite | `./scripts/migrate-db.sh to-sqlite --dry-run` | `./scripts/migrate-db.sh to-sqlite` |
| SQLite → MariaDB | `./scripts/migrate-db.sh to-mariadb --dry-run` | `./scripts/migrate-db.sh to-mariadb` |

1. 核对方向和预览结果。预览不检查目标库。等待设备同步完成，备份两库，再执行 `docker compose stop admin admin-api note-atlas`。若有其他写入进程也需停止。
2. 执行对应的写入命令。源库为空会停止。目标已有业务数据时默认拒绝写入，确认要用源库完整替换目标库时在命令末尾加 `--replace`。两边独有的数据不会合并。
3. 覆盖前自动将目标库地图业务表备份到 `./data/backups/*.sqlite`，包括个人标注和广播标注。身份库需要单独备份。备份含敏感数据，按数据库文件保管。迁移标记归各库独立管理，虚拟 admin 密码仍来自环境变量或密钥卷。
4. 工具先初始化目标表结构，然后在同一个事务中替换业务数据、核对各表行数并提交。失败时保持原来的 `DATABASE_DRIVER`，可用 `docker compose up -d` 恢复原服务。成功后将 `.env` 中的 `DATABASE_DRIVER` 改成目标值，运行 `docker compose up -d --remove-orphans`。确认账号、标注和广播正常后再清理备份。

原生 Linux 部署可在停止写入后运行 `go -C backend run . migrate to-sqlite --dry-run` 或使用编译后的 `note-atlas migrate`，方向和选项同上。使用 `DATABASE_PATH` 指定 SQLite 文件，备份位于其同级的 `backups/`，MariaDB 连接使用 `DB_*` 变量。原生模式需自行启动 MariaDB。

## API

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `GET /api/auth/me`
- `POST /api/auth/logout`
- `POST /api/auth/password`（需登录，JSON 包含 `currentPassword` 和 `newPassword`）。修改成功后撤销该用户的主应用和后台会话，需重新登录。虚拟顶级 admin 密码由环境变量或密码文件管理。
- `GET /api/public-map`（无需登录，只返回管理员广播标注）
- `POST /api/admin/auth/login`
- `POST /api/admin/auth/refresh`
- `POST /api/admin/auth/logout`
- `/api/admin/*`（仅后台管理员）
- `GET /api/admin/users`、`GET /api/admin/invites`（支持 `page` 和 `pageSize`，默认每页 20 条，最多 100 条。返回当前页的 `users` 或 `invites` 以及 `page`、`total`）
- `GET /api/annotations?page=1&pageSize=10&q=关键词`（登录后查询标注列表，页码从 1 开始，每页最多 100 条。按标题、备注和类型搜索，返回 `items`、`page` 和 `total`。每项含 ID、标题、备注、颜色和类型，管理员还可查看未与个人标注重复的广播，广播项带 `broadcast: true`。可传入地图版本 `updatedAt` 和管理员广播版本 `broadcastUpdatedAt`，版本不匹配时返回 409）
- `GET /api/sync`（可传入 `updatedAt`、`broadcastUpdatedAt` 和 `colorUpdatedAt`，版本相同的部分只返回版本号。公开地图也支持 `broadcastUpdatedAt`）
- `PUT /api/sync`
- `GET /api/amap-config`
- `GET /healthz`

登录成功后，身份服务通过 HttpOnly Cookie 保存 RS256 签名令牌。访问令牌最长有效 30 天。有效的刷新凭证可续期，连续 30 天未刷新后需重新登录。主应用和管理后台在同一主机名下共享 `note_atlas_session` 和 `note_atlas_refresh`。普通账号需要管理员角色才能登录后台，虚拟顶级 admin 仅用于后台。退出任一端会撤销共享会话。

未登录的访客可以打开地图浏览管理员广播标注，但不能创建、编辑、拖动、导入或删除标注；登录后才可编辑个人标注并同步。
