# 笔记地图开发指南

## 从哪里开始读

主应用的 `src.js` 负责装载 `app/layout.html`、连接各模块和启动地图。样式入口 `style.css` 按级联顺序引入 `app/styles/` 下的文件。

| 要了解的行为 | 对应模块 |
| --- | --- |
| 高德地图加载、定位与手机抽屉 | `app/amap.js`、`location.js`、`drawer.js` |
| 绘制、编辑、区域相交判断和地图覆盖物 | `app/editor.js`、`geometry.js`、`overlays.js` |
| 标注字段、搜索、列表和批量操作 | `app/annotations.js`、`navigation.js`、`list.js` |
| 颜色设置和地图主题 | `app/palette.js`、`theme.js` |
| 文件读写、GeoJSON 和 KML 解析 | `app/files.js`、`formats.js` |
| 登录、头像、账号缓存和同步 | `app/auth.js`、`avatar.js`、`state.js`、`sync.js` |
| 管理端登录、用户管理和邀请码 | `admin/src.js`、`admin/app/users.js`、`admin/app/invites.js` |

调试标注时，先看 `app/state.js` 中的当前账号、个人标注和广播。编辑草稿保留在编辑器内。保存后，`render()` 会刷新覆盖物和列表，再调用 `sync.persist()`。只改变搜索结果、分页等视图时使用 `render(false)`。标注内部按 `[纬度, 经度]` 存储，高德、GeoJSON 和 KML 使用 `[经度, 纬度]`。

三个 Go 服务入口分别在 `backend/`、`admin-backend/` 和 `identity/`，共用 `server/` 包。主 API 路由从 `server/main.go` 开始，地图读写见 `map_sync.go` 和 `broadcast.go`。管理 API 由 `admin_server.go` 转发给身份服务，账号、会话、管理权限分别见 `auth.go`、`session.go` 和 `admin_auth.go`。数据库初始化从 `database.go` 进入，按驱动分别查看 `schema_sqlite.go` 和 `schema_mariadb.go`。

## 本地验证

在仓库根目录运行。前端逻辑测试使用 Node.js 内置测试工具，无需地图密钥。

```bash
node --test tests/*.test.js
go -C server test ./...
npm run build
npm run admin:build
```

## Docker 热更新开发环境

在根目录准备 .env，填写高德配置、管理员密码及 MariaDB 密码。启动

```bash
docker compose -f compose.dev.yml up -d
docker compose -f compose.dev.yml logs -f api admin-api web admin
```

主应用 http://localhost:3000 ，管理后台 http://localhost:5174 ，主 API http://localhost:3001/healthz ，管理 API http://localhost:3002/healthz 。

前端由 Vite 热更新，Go 文件变化时自动编译并重启 API。编译失败时保留上一次成功运行的版本，查看 api 日志。修改依赖后重启对应服务以重新安装或编译。修改 .env 后运行上述 up 命令以重新创建受影响的容器。

开发环境默认使用 `./data/note_atlas_dev` 和独立身份卷。沿用旧开发环境时，先停止旧项目并备份数据库和身份卷，在 `.env` 中设置 `DEV_DB_NAME=fieldmap_dev`、`DEV_IDENTITY_VOLUME=fieldmap-dev_dev-identity`，保留原数据库账号和密码。若使用自定义项目名，请填写实际身份卷名。仍使用旧 `dev-db` 卷时，先将数据迁移到对应目录。

停止使用

```bash
docker compose -f compose.dev.yml down
```

默认保留开发数据目录和身份卷。生产环境继续使用原有 Compose 命令。

局域网设备可通过开发机的局域网 IP 访问主应用 `http://<IP>:3000` 和管理后台 `http://<IP>:5174`。如无法连接，请检查开发机防火墙和网络隔离设置。API 端口仅绑定本机。

身份服务运行在容器内部 3003，账号和签名密钥保存在独立的 dev-identity 卷。已有账号迁移见 [身份服务说明](identity/README.md)。
