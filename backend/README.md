# FieldMap Go 后端

这是一个独立的 Go API 项目，负责账号登录、邀请码、管理员权限、地图同步和高德地图服务代理。独立运行和 Docker Compose 均支持 SQLite 和 MariaDB。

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

### Compose 数据库选择

使用支持 `include` 的 Docker Compose。在项目根目录的 `.env` 中设置 `DATABASE_DRIVER`，首次部署运行 `docker compose up -d --build`。入口文件将 `compose.base.yml` 与所选数据库的配置合并。

| 配置 | 服务与存储 |
| --- | --- |
| `DATABASE_DRIVER=sqlite` | 只启动 fieldmap 和 admin。读写宿主机 `./data/fieldmap.sqlite`，目录需可写，无需 MariaDB 密码。Compose 固定容器内数据库路径。 |
| `DATABASE_DRIVER=mariadb` | 另启动 mariadb，等待健康检查通过再启动 Go。设置 `DB_PASSWORD` 和 `MARIADB_ROOT_PASSWORD`，应用使用非 root 的 `DB_USER`。数据目录为 `./data/${DB_NAME:-fieldmap}`。 |

示例文件选择 SQLite。旧部署缺少该变量时 Compose 默认使用 MariaDB，独立 Go 默认使用 SQLite。

切换前先备份数据，修改 `.env` 后执行 `docker compose up -d --remove-orphans`。此命令会移除同一 Compose 项目中不再定义的容器，包括切到 SQLite 后的旧 MariaDB 容器，保留命名卷。用 `docker compose config --services` 查看所选服务。

两库独立存储。MariaDB 首次迁移会检查 `./data/fieldmap.sqlite` 和 `./data/legacy-sqlite/fieldmap.sqlite`，已有迁移记录时跳过。旧部署升级前应停止 MariaDB，将原 `fieldmap-mariadb` 卷内容复制到对应数据库目录。旧 `fieldmap-data` 卷中的 SQLite 文件可复制到 `./data/legacy-sqlite`。切换数据库不会持续同步数据，也不会将 MariaDB 的新数据回写到 SQLite。

主地图在 `http://localhost:8080/`，独立管理前端在 `http://localhost:8081/`。顶级管理员 `admin` 不写入用户表；`ADMIN_PASSWORD` 留空时，随机密码保存到持久化文件并写入 Go 服务日志，可用 `docker compose logs fieldmap` 查看。管理后台可以生成/撤销邀请码、禁用/删除用户、调整普通用户管理员角色，并更新全局广播标注。

独立管理前端源文件位于项目根目录的 `admin/`，可用 `npm --prefix admin run dev` 开发或 `npm --prefix admin run build` 单独构建。它在 Compose 中作为独立服务监听 8081，并通过 Nginx 代理到 Go API。

## 双向迁移与切库

在项目根目录运行 `scripts/migrate-db.sh`。它会构建当前版本的 fieldmap 镜像，连接同一 Compose 项目的 MariaDB 和宿主机 `./data/fieldmap.sqlite`。实际迁移前在 `.env` 配好 MariaDB 的账号和密码，即使当前使用 SQLite 也需要。脚本只在需要时临时启动未运行的 MariaDB，结束后将其停止。

| 数据流向 | 只统计源库 | 写入空目标库 |
| --- | --- | --- |
| MariaDB → SQLite | `./scripts/migrate-db.sh to-sqlite --dry-run` | `./scripts/migrate-db.sh to-sqlite` |
| SQLite → MariaDB | `./scripts/migrate-db.sh to-mariadb --dry-run` | `./scripts/migrate-db.sh to-mariadb` |

1. 核对方向和预览结果。预览不检查目标库。等待设备同步完成，备份两库，再执行 `docker compose stop admin fieldmap`。若有其他写入进程也需停止。
2. 执行对应的写入命令。源库为空会停止。目标已有业务数据时默认拒绝写入，确认要用源库完整替换目标库时在命令末尾加 `--replace`。两边独有的数据不会合并。
3. 覆盖前自动将目标库六张业务表备份到 `./data/backups/*.sqlite`，包括账号及角色、普通会话、后台会话、个人标注、邀请码和广播标注。备份含敏感数据，按数据库文件保管。迁移标记归各库独立管理，虚拟 admin 密码仍来自环境变量或密钥卷。
4. 工具先初始化目标表结构，然后在同一个事务中替换业务数据、核对各表行数并提交。失败时保持原来的 `DATABASE_DRIVER`，可用 `docker compose up -d` 恢复原服务。成功后将 `.env` 中的 `DATABASE_DRIVER` 改成目标值，运行 `docker compose up -d --remove-orphans`。确认账号、标注和广播正常后再清理备份。

原生 Linux 部署可在停止写入后运行 `go -C backend run . migrate to-sqlite --dry-run` 或使用编译后的 `fieldmap migrate`，方向和选项同上。使用 `DATABASE_PATH` 指定 SQLite 文件，备份位于其同级的 `backups/`，MariaDB 连接使用 `DB_*` 变量。原生模式需自行启动 MariaDB。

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
- `GET /api/sync`
- `PUT /api/sync`
- `GET /api/amap-config`
- `GET /healthz`

登录成功后，后端通过 `HttpOnly` Cookie 保存会话令牌；前端不会把令牌保存在 `localStorage`。Cookie 默认有效 30 天，应用启动时和每 12 小时调用 `POST /api/auth/refresh` 延长会话。刷新接口也接受旧版 `Authorization: Bearer <token>`，首次访问时会将旧令牌迁移到 Cookie。

主应用拒绝 `admin` 账号登录，只使用 `fieldmap_session` 普通会话 Cookie。管理后台使用独立的 `fieldmap_admin_session` Cookie（限定 `/api/admin` 路径），并只接受 `/api/admin/auth/*` 会话；在管理后台退出不会退出主应用，主应用退出也不会退出管理后台。

未登录的访客可以打开地图浏览管理员广播标注，但不能创建、编辑、拖动、导入或删除标注；登录后才可编辑个人标注并同步。
