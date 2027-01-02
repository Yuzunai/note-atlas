# 身份服务

身份服务独占账号、密码哈希、头像、邀请码和会话数据库。主应用保存地图数据，管理 API 将账号管理请求转发给身份服务。两个前端在同一主机名下共享 HttpOnly 会话 Cookie。生产部署请使用 HTTPS，并保持两个入口的主机名一致。

身份服务使用 RSA 3072 位私钥签发 RS256 JWT。令牌包含用户 ID、用户名、角色、头像引用、签发方、受众、过期时间和随机会话 ID，不包含密码或头像图片。JWT 经过签名，内容可解码读取。主 API 从身份服务获取公钥验证签名，再向身份服务检查会话有效性和当前权限。私钥保存在专用卷，勿复制到应用容器或提交到 Git。身份服务和公钥接口仅应在受信任的内部网络访问。跨主机部署需为内部连接配置 TLS。

登录和注册会设置两个 HttpOnly Cookie。访问凭证为 `note_atlas_session`，独立刷新凭证为 `note_atlas_refresh`，仅随 `/api` 请求发送。刷新接口使用随机凭证的 SHA-256 摘要查找会话，Redis 缓存刷新摘要到会话摘要的映射，SQLite 保留摘要并核对有效期、账号状态和角色。刷新有效期为 30 天，成功续期后重新计时。访问令牌缺失、过期或剩余有效期不足一天时，身份服务重新签发 JWT。升级前已有的有效会话首次刷新时补发刷新 Cookie。

退出、改密、禁用或删除账号会撤销相应会话。缓存失效或 Redis 故障时从 SQLite 查找，旧缓存不能恢复已撤销的会话。独立运行时按[后端说明](../backend/README.md#redis)配置 Redis。

## 部署

Docker Compose 自动启动 `identity`，内部端口为 8083，开发环境为 3003。身份库为专用卷中的 SQLite 文件，地图库仍可选择 SQLite 或 MariaDB。身份服务首次启动生成密钥。备份身份卷时须按敏感数据处理。恢复或轮换密钥后重启主 API 以刷新缓存公钥，用户需要重新登录。

## 迁移已有账号

升级前停止所有写入，备份原数据库和管理员密码配置。先构建身份镜像，在首次启动身份服务前导入。导入目标文件必须不存在。工具复制账号和邀请码，旧会话不迁移，用户需重新登录。地图数据留在原数据库。

SQLite 来源，在项目根目录执行

将下方的源路径替换为实际文件名，旧库可能为 `/legacy/fieldmap.sqlite`。

```bash
docker compose build identity
docker compose run --rm --no-deps \
  -v "$PWD/data:/legacy" -e DATABASE_DRIVER=sqlite \
  -e DATABASE_PATH=/legacy/note-atlas.sqlite \
  identity import-identity /identity/identity.sqlite
```

MariaDB 来源，先启动原数据库并确认已备份。以下命令使用项目 .env 中的 DB_NAME、DB_USER 和 DB_PASSWORD

```bash
docker compose build identity
docker compose run --rm --no-deps \
  -e DATABASE_DRIVER=mariadb -e DB_HOST=mariadb -e DB_PORT=3306 \
  -e DB_NAME -e DB_USER -e DB_PASSWORD \
  identity import-identity /identity/identity.sqlite
```

导入工具会升级来源的表结构以兼容旧版本，请使用停写后的备份或副本。若导入失败，目标可能留有不完整文件，检查后移除专用卷中的该文件再重试。开发环境使用独立的 `dev-identity` 卷，可用 `docker compose -f compose.dev.yml run --rm --no-deps identity go run . import-identity /identity/identity.sqlite`，同时通过 `-e` 指定来源数据库连接参数。

导入成功后运行 `docker compose up -d --build --remove-orphans`，核对账号登录、后台权限和地图标注。虚拟顶级管理员密码仍由 `ADMIN_PASSWORD` 或身份卷中的密码文件提供，升级时保留原密码配置。
