# 笔记地图 NoteAtlas 开发约定

- 先运行 `git status --short`，保护用户已有改动。开发使用 `.agents/skills/note-atlas-development/SKILL.md`，部署和切库使用 `.agents/skills/note-atlas-deployment/SKILL.md`。
- 节省 token。用 `rg` 定位相关模块和符号，按需读取片段，复用已有结果。避免全仓扫描、重复读取和粘贴完整日志。
- 聚焦当前需求，按影响范围验证。跨模块变更或结果异常时扩大检查，不为节省 token 省略必要验证。
- **每次修改后按 `.agents/skills/git-commit/SKILL.md` 本地提交。** 未经授权不改写已发布历史，不执行 `git push`。只提交本次改动，无差异不建空提交。
- 用中文简报结果、验证情况、遗留问题和提交短哈希。
