---
name: note-atlas-development
description: "在笔记地图 NoteAtlas 仓库开发功能、修复问题、调整配置或文档时使用。涵盖高德地图主应用、独立管理端和 Go API。"
---

# 笔记地图项目开发

## 输入与范围

从仓库根目录执行下列命令。先运行 `git status --short`，区分已有改动和本次任务。根据用户描述、截图、访问端口和涉及的接口定位模块。

涉及本地提交、分阶段提交和未推送历史整理时，读取 [git-commit](../git-commit/SKILL.md)。跨模块任务先简述阶段与验证方式，按依赖顺序推进。

部署或切库时读取 [note-atlas-deployment](../note-atlas-deployment/SKILL.md)。

## 节省 token

- 按下表确定入口，用 `rg -n` 搜索相关符号、接口或文案，只读命中附近的代码。默认跳过依赖、构建产物和数据目录。复用已读内容，文件变化后优先查看差异。
- 先验证受影响的模块。共享接口变更要检查对应调用方，失败时按线索扩大范围。保留命令退出状态，只提取关键错误和必要上下文，避免重复输出完整日志。
- 用中文简报结果、验证情况和遗留问题。节省 token 不得省略必要测试、差异审查或本地提交。

## 项目架构

| 模块 | 入口与职责 |
| --- | --- |
| 主应用 | 根目录 `src.js` 连接各模块并启动地图，`app/layout.html` 是页面模板，`style.css` 引入 `app/styles/`。地图、标注、账号和同步等模块在 `app/`，分工见 `DEV.md`。 |
| 管理端 | `admin/` 是独立 Vite 项目。`admin/src.js` 负责登录和初始化，`admin/app/` 包含模板、账号管理和邀请码。生产环境由 `admin/nginx.conf` 将 `/api/` 转发给 Go。 |
| 共享 Go 服务代码 | `backend/`、`admin-backend/` 和 `identity/` 共用 `server/` 包。路由见 `main.go`、`admin_server.go` 和 `identity.go`，地图同步与广播见 `map_sync.go` 和 `broadcast.go`，数据库初始化见 `database.go`。 |
| 存储 | 两种部署方式均由 `DATABASE_DRIVER` 选择 SQLite 或 MariaDB。未设置时独立运行默认 SQLite，Compose 默认 MariaDB。个人标注在 `user_maps`，全局广播在 `broadcast_maps`，浏览器按账号缓存个人标注。 |

## 开发规范

- **新增功能必须按职责拆分。** 先查阅现有模块，复用已有逻辑。新增职责独立成模块，已有职责的小改动放在对应模块内。若本次扩展让一个文件同时承担多项可独立修改的职责，提取相关逻辑并同步更新调用方，避免文件持续膨胀。按职责划分边界，不按行数机械拆分。
- 前端入口 `src.js` 和 `admin/src.js` 负责初始化与模块连接，交互、业务逻辑和数据访问按功能放入对应的 `app/` 或 `admin/app/` 模块。Go 服务入口负责启动和路由，业务处理、存储和外部服务访问按职责组织在 `server/` 下。提交前检查新增代码是否归属明确、调用关系清晰。
- 移动端优先，兼顾桌面端。沿用中文界面和现有交互，注意 700px 断点、底部抽屉、绘制工具条和弹窗的遮挡关系。
- 地点、区域和楼栋分别使用 `point`、`area`、`building`。内部 `latlng` 按纬度、经度存储，高德和 GeoJSON 按经度、纬度传参。保留 `coordSystem`、标注 ID、更新时间、颜色和备注，避免重复转换 GCJ02 坐标。
- 访客可以浏览地图和公开广播。创建、拖动、修改、删除、导入和调色需要登录。退出或会话过期时清理编辑状态，避免把个人数据写入访客缓存。公开接口 `GET /api/public-map` 只返回广播数据。
- 主应用使用 `/api/auth/*` 和 `note_atlas_session`，个人同步走 `/api/sync`。注册需要邀请码。虚拟顶级账号 `admin` 仅能登录后台，禁止注册或写入用户表。普通账号获授管理员角色后仍可使用主应用。
- 后台使用 `/api/admin/auth/*`，同一主机名下两端共用 `note_atlas_session`，退出任一端会撤销会话。Go 接口必须校验会话、禁用状态和所需权限。
- 修改 Go 文件后用 `gofmt` 格式化相关文件。数据库变更兼顾 SQLite、MariaDB 和已有库升级，迁移应可重复启动。接口或环境变量变更同步维护对应 README 和示例配置。
- 新增模块或静态资源时检查对应 Dockerfile 的 `COPY` 清单。密钥、密码、Cookie、数据库文件和构建产物不得提交。日志可能包含自动生成的管理员密码，分享前先脱敏。

- 数据库默认使用逻辑删除。通过 `deleted_at` 记录删除时间，普通查询和认证过滤已删除记录，关联数据按业务关系同步处理。SQLite 和 MariaDB 均需兼容已有库升级。仅在用户明确要求永久清除时执行物理删除。

## 本地开发与构建

根据涉及的模块选择命令。前端使用 Node.js 22，后端使用 Go 1.27。首次配置可参考 `.env.example` 创建本地 `.env`，保留已有配置。

| 场景 | 操作 |
| --- | --- |
| 主应用开发 | 用 `npm ci` 安装依赖。在两个终端分别运行 `npm run api` 和 `npm run dev`。Vite 将 `/api` 和 `/_AMapService` 代理到 3001。 |
| 管理端开发 | 运行 `npm --prefix admin ci` 和 `npm run admin:dev`。开发端口为 5174，默认代理到 8082，使用 `npm run admin:api` 启动管理 API。 |
| 构建 | 主应用使用 `npm run build`，管理端使用 `npm run admin:build`，主后端使用 `go -C backend build -o /tmp/note-atlas .`，管理后端使用 `go -C admin-backend build -o /tmp/note-atlas-admin .`。 |

## 身份服务

账号和签名私钥仅由 `identity/` 管理。主 API 使用 RS256 公钥验证及会话检查，后台代理身份管理接口。升级已有账号前按 `identity/README.md` 离线迁移。地图库迁移仅处理地图表。

## 使用示例

用户请求「登录时隐藏邀请码，注册时再显示。」

检查主应用的表单模式切换和后端注册校验，按 git-commit 技能提交相关修改。
