# 贡献指南（Contributing）

感谢你愿意参与改进 **Agent Collab Hub**！🎉

## 提交 Issue

- **Bug 反馈**：请说明操作系统、Node 版本、复现步骤、期望结果与实际结果；可运行 `node collab-kit\bus.mjs doctor --project P-1` 并附上（脱敏后的）输出。
- **功能建议**：请描述使用场景、希望解决的问题、可能的实现思路。
- **模型接入分享**：欢迎分享你在新平台/新客户端的接入经验与提示词。

> ⚠️ 提交日志/截图前请务必移除本地路径、用户名、任务数据、Token/API Key 等隐私信息。

## 提交 Pull Request

1. Fork 仓库并创建分支：`git checkout -b feat/your-feature`；
2. 保持**零第三方依赖**（仅 Node.js 标准库）；如需例外请先在 Issue 讨论；
3. 修改核心逻辑时同步补充 `collab-kit/tests/` 下的测试；
4. 本地运行测试并确保全部通过：

   ```powershell
   collab-kit\test.cmd
   # 或
   node --test collab-kit/tests/*.test.mjs
   ```

5. 更新相关文档（`README.md` / `docs/` / 提示词）；
6. 提交 PR：描述改动动机、实现要点、测试结果与影响范围。

## 代码风格

- 使用 ESM（`.mjs` / `"type": "module"`）；Node ≥ 18；
- 保持 `bus-core.mjs` 的原子写与项目隔离约定，不引入隐式全局状态；
- 看板 `dashboard.html` 为单文件原生 HTML/CSS/JS，不引入外部 CDN 资源（保证离线可用）；
- 用户可见文案使用中文（可同时保留英文注释/术语）。

## 行为准则

- 尊重所有贡献者，建设性沟通，对事不对人；
- 不提交任何用户隐私数据、开发对话记录或未授权素材。

感谢你的贡献！