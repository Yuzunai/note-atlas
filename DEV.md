# Docker 热更新开发环境

在根目录准备 .env，填写高德配置、管理员密码及 MariaDB 密码。启动

```bash
docker compose -f compose.dev.yml up -d
docker compose -f compose.dev.yml logs -f api admin-api web admin
```

主应用 http://localhost:3000 ，管理后台 http://localhost:5174 ，主 API http://localhost:3001/healthz ，管理 API http://localhost:3002/healthz 。

前端由 Vite 热更新，Go 文件变化时自动编译并重启 API。编译失败时保留上一次成功运行的版本，查看 api 日志。修改依赖后重启对应服务以重新安装或编译。修改 .env 后运行上述 up 命令以重新创建受影响的容器。

开发环境使用独立数据库目录 `./data/fieldmap_dev` 和密码卷，初次启动为空库。旧开发环境升级时需停止 MariaDB，备份并迁移原 `dev-db` 卷；原数据库名若为 `fieldmap`，需先导出并导入到 `fieldmap_dev`。停止使用

```bash
docker compose -f compose.dev.yml down
```

默认保留开发数据目录和密码卷。生产环境继续使用原有 Compose 命令。

局域网设备可通过开发机的局域网 IP 访问主应用 `http://<IP>:3000` 和管理后台 `http://<IP>:5174`。如无法连接，请检查开发机防火墙和网络隔离设置。API 端口仅绑定本机。

身份服务运行在容器内部 3003，账号和签名密钥保存在独立的 dev-identity 卷。已有账号迁移见 [身份服务说明](identity/README.md)。
