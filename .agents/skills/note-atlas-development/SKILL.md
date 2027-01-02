---
name: note-atlas-development
description: "在笔记地图 NoteAtlas 仓库开发功能、修复问题、调整配置或文档、迁移数据和部署服务时使用。涵盖高德地图主应用、独立管理端、Go API、SQLite、MariaDB 和 Docker Compose，以及本地提交和任务结束后的历史整理。"
---

# 笔记地图项目开发与部署

## 输入与范围

从仓库根目录执行下列命令。先运行 `git status --short`，区分已有改动和本次任务。根据用户描述、截图、访问端口和涉及的接口定位模块。

**每次完成修改后创建本地 Git 提交，不执行 `git push`。** 功能、修复、配置、文档和技能文件都适用。纯咨询或没有文件差异时无需空提交。

## 提交与任务边界

- 小任务将同一目标的相关修改一起验证、提交。大任务必须按下方规则分阶段提交，供用户查看时间线。
- 用户继续反馈同一功能的缺陷或调整要求时，继续创建提交，保留此前记录供用户检查。
- 只有用户未继续反馈上一轮问题，并开始提出独立的新任务时，才将上一轮视为完成。推送与否不决定任务是否完成。单纯询问进度、查看差异或暂停对话不会触发合并。
- 开始独立新任务前，检查远端状态和提交归属。按任务分别整理上一轮由助手创建、尚未推送的连续相关提交。同一任务的阶段提交和后续修正合并为一次，独立的流程规范修改单独保留。验证整理前后文件树一致并报告新哈希。只有一条时无需合并。
- 保留用户已有改动和其他提交。已发布历史未经用户授权不得改写。无法确认提交归属或发布状态时保留历史。
- 不自动执行 `git push`。纯咨询或没有文件差异时无需空提交。

## 大任务分阶段提交

1. 跨多个功能模块、涉及前后端协作或能分成多个独立验证步骤的重构，按大任务处理。动手前简述阶段及验证方式，按依赖顺序推进。
2. 每个阶段围绕一个可独立审查的目标。相关实现、调用方和必要的构建配置一起提交，保证该阶段可构建。不要按文件、单行微调或每次保存拆分。
3. 每完成一个阶段，先运行对应的测试或构建，检查暂存差异，立即创建本地提交，再进入下一阶段。不要等整个任务完成后才统一提交。若两个步骤必须一起才能运行，将它们作为同一阶段。
4. 交付时按顺序列出每个阶段的短哈希、涉及的模块或文件和验证结果。当前任务的提交保留在时间线上，直到满足上方独立新任务的合并条件。询问提交、调整拆分方式和补充同一任务的反馈都不触发合并。

## 节省 token

- 按下表确定入口，用 `rg -n` 搜索相关符号、接口或文案，只读命中附近的代码。默认跳过依赖、构建产物和数据目录。复用已读内容，文件变化后优先查看差异。
- 先验证受影响的模块。共享接口变更要检查对应调用方，失败时按线索扩大范围。保留命令退出状态，只提取关键错误和必要上下文，避免重复输出完整日志。
- 用中文简报结论，按下方交付清单报告结果，省略大段代码和重复说明。节省 token 不得省略必要测试、差异审查或本地提交。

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

## Linux 与 Docker 部署

按任务范围选择部署方式。仅修改文档或技能文件时无需重启服务。

1. 配置根目录 `.env` 中的 `AMAP_KEY`、`AMAP_SECURITY_CODE`。Compose 合并 `compose.base.yml` 与选定数据库配置。`DATABASE_DRIVER=sqlite` 读写 `./data/note-atlas.sqlite`，不启动 MariaDB。`DATABASE_DRIVER=mariadb` 需要 `MARIADB_ROOT_PASSWORD` 和 `DB_PASSWORD`，应用使用非 root 的 `DB_USER`。切换前备份数据，切换后运行 `docker compose up -d --remove-orphans` 移除旧服务容器。两库不会自动同步。留空 `ADMIN_PASSWORD` 时，身份服务生成密码并保存在持久卷中。
2. 首次部署执行 `docker compose up -d --build`。仅更新主应用或 Go 时执行 `docker compose up -d --build note-atlas`，仅更新管理端时执行 `docker compose up -d --build --no-deps admin`。
3. 使用 `docker compose ps` 查看服务状态。主应用在 `http://localhost:8000/`，健康检查路径为 `/healthz`，管理端在 `http://localhost:8001/`。MariaDB 仅在容器网络内提供服务。
4. 需要带数据切库时，先按 `backend/README.md` 的“双向迁移与切库”操作，再改驱动。使用 `scripts/migrate-db.sh to-sqlite` 或 `to-mariadb`，先加 `--dry-run` 统计源库，备份并停写后迁移。`--replace` 会整体覆盖已有业务数据，仅在用户授权覆盖时使用。维护新表或字段时同步更新 `server/migrate.go`。MariaDB 数据绑定到 `./data/${DB_NAME:-note_atlas}`，保留 `identity-data` 卷。

Linux 原生部署时，构建主应用和 Go 后端，设置 `STATIC_DIR` 指向主应用 `dist/` 的绝对路径，在配置目录启动 Go 二进制。需要管理端时，独立构建并用 Nginx 托管 `admin/dist/`，将代理上游改为实际 Go 地址，例如 `127.0.0.1:8080`。

## 身份服务

账号和签名私钥仅由 `identity/` 管理。主 API 使用 RS256 公钥验证及会话检查，后台代理身份管理接口。升级已有账号前按 `identity/README.md` 离线迁移。地图库迁移仅处理地图表。

## 提交与交付

1. 检查 `git diff`，按路径暂存本次修改。同一文件有他人改动时，用 `git add -p` 选择相关片段。
2. 查看 `git diff --cached`，确保提交范围准确。保留用户预先暂存的内容，必要时用 `git commit --only` 限定完整属于本次任务的文件。
3. 使用 Conventional Commits 创建本地提交，格式为 `type(scope): 描述`，scope 可省略。描述使用简洁中文。常用类型为 `feat`、`fix`、`docs`、`refactor`、`test`、`build`、`ci`、`chore`、`perf`、`style`。破坏性变更使用 `!` 或 `BREAKING CHANGE:` 提交尾注说明。示例 `git commit -m "fix(map): 修复移动端抽屉收起"`。运行 `git status --short` 和 `git log -1 --oneline` 核对结果。禁止自动推送。
4. 向用户说明实际改动、构建或部署情况、尚未验证的部分和提交短哈希。若提交受阻，说明原因及剩余改动。

## 查看修改与开发过程

- 用 `git diff` 查看未暂存修改，用 `git diff --cached` 查看暂存修改。
- 用 `git log --oneline` 查看提交列表，用 `git show <提交哈希>` 查看逐行差异，用 `git show --stat <提交哈希>` 查看涉及文件和修改量。
- 交付时报告提交短哈希，方便用户在 GitHub 或本地查看最终差异。同一任务合并提交后，历史只保留该提交相对父提交的净变化。
- 同一轮反馈中的本地提交供用户查看。开始独立新任务时按上文规则整理上一轮历史。合并后原临时提交不再出现在普通日志中，短期内可通过 `git reflog` 查找。

## 使用示例

用户请求「登录时隐藏邀请码，注册时再显示。」

检查主应用的表单模式切换和标签样式，保留后端注册校验。若需更新运行中的应用，只重建 `note-atlas`。完成后提交相关文件并报告提交号。
