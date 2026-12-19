# Cross-Platform Collab Hub · Antigravity 插件

本目录是跨平台多智能体协作体的 **Antigravity L2 插件包**，让 Antigravity-Gemini 对话自动获得协作总线技能与常驻协作纪律。

## 包含内容

- `plugin.json` —— 插件清单（名称、版本、图标、推荐提示）
- `skills/collab-hub/SKILL.md` —— 协作操作技能：项目隔离、收件箱、心跳监听、任务/汇报/锁、保存恢复、主动召唤等操作指南
- `rules/AGENTS.md` —— 常驻协作规则（角色边界、文件锁、状态上报、验收闭环）
- `assets/logo.svg` —— 插件图标
- `install.cmd` —— Windows 一键安装脚本

## 安装

Windows 双击 `install.cmd`，或在终端运行：

```powershell
antigravity-plugin\install.cmd
```

脚本会把插件复制到：

```text
%USERPROFILE%\.gemini\config\plugins\collab-hub\
```

安装后，在 Antigravity 的 **Customizations / Plugins** 页面确认启用 **Cross-Platform Collab Hub**。

## 使用前提

- 协作体已启动（`打开协作体.cmd` 或 `./start.sh`）；
- 你的工作目录位于协作体根目录（包含 `collab-kit/`、`prompts（主导模型提示词）/`、`docs/` 等），或在对话中告知 Gemini 协作体的实际路径。

安装完成后，在新的 Antigravity 对话中即可让 Gemini 读取 `docs/ONBOARDING_AND_RULES.md`、运行 `node collab-kit/bus.mjs context --project <项目>`，并按技能指南参与协作。