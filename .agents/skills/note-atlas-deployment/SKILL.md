---
name: note-atlas-deployment
description: "部署 NoteAtlas 的 Linux 或 Docker 服务，配置环境或迁移 SQLite 和 MariaDB 数据时使用。"
---

# NoteAtlas 部署

从仓库根目录操作。保留已有配置，涉及数据库切换时先备份并按迁移文档执行。

## Linux 与 Docker 部署

按任务范围选择部署方式。仅修改文档或技能文件时无需重启服务。

1. 配置根目录 `.env` 中的 `AMAP_KEY`、`AMAP_SECURITY_CODE`。Compose 合并 `compose.base.yml` 与选定数据库配置。`DATABASE_DRIVER=sqlite` 读写 `./data/note-atlas.sqlite`，不启动 MariaDB。`DATABASE_DRIVER=mariadb` 需要 `MARIADB_ROOT_PASSWORD` 和 `DB_PASSWORD`，应用使用非 root 的 `DB_USER`。切换前备份数据，切换后运行 `docker compose up -d --remove-orphans` 移除旧服务容器。两库不会自动同步。留空 `ADMIN_PASSWORD` 时，身份服务生成密码并保存在持久卷中。
2. 首次部署执行 `docker compose up -d --build`。仅更新主应用或 Go 时执行 `docker compose up -d --build note-atlas`，仅更新管理端时执行 `docker compose up -d --build --no-deps admin`。
3. 使用 `docker compose ps` 查看服务状态。主应用在 `http://localhost:8000/`，健康检查路径为 `/healthz`，管理端在 `http://localhost:8001/`。MariaDB 仅在容器网络内提供服务。
4. 需要带数据切库时，先按 `backend/README.md` 的“双向迁移与切库”操作，再改驱动。使用 `scripts/migrate-db.sh to-sqlite` 或 `to-mariadb`，先加 `--dry-run` 统计源库，备份并停写后迁移。`--replace` 会整体覆盖已有业务数据，仅在用户授权覆盖时使用。维护新表或字段时同步更新 `server/migrate.go`。MariaDB 数据绑定到 `./data/${DB_NAME:-note_atlas}`，保留 `identity-data` 卷。

Linux 原生部署时，构建主应用和 Go 后端，设置 `STATIC_DIR` 指向主应用 `dist/` 的绝对路径，在配置目录启动 Go 二进制。需要管理端时，独立构建并用 Nginx 托管 `admin/dist/`，将代理上游改为实际 Go 地址，例如 `127.0.0.1:8080`。
