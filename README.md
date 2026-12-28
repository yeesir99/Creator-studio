<div align="center">

# Creator-studio

**本地 Agent 全自动 AI 短剧 / 漫剧生产工作台**
小说 / 剧本进，分镜 · 生图 · 生视频 · 配音 · 配乐 · 字幕 · 成片全链路无人值守。

<a href="https://github.com/yeesir99/Creator-studio/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/yeesir99/Creator-studio?style=for-the-badge&color=F5B700&label=stars"></a> <a href="README_EN.md"><img alt="English" src="https://img.shields.io/badge/README-English-555?style=for-the-badge"></a> <a href="LICENSE"><img alt="PolyForm-NC 1.0.0" src="https://img.shields.io/badge/licence-PolyForm--NC--1.0.0-4B5563?style=for-the-badge"></a> <a href="https://nodejs.org/"><img alt="Node.js" src="https://img.shields.io/badge/Node.js-%3E%3D22-339933?style=for-the-badge"></a>

</div>

<p align="center">
  <a href="#快速开始"><strong>快速开始</strong></a>
  ·
  <a href="docs/technical.md">技术文档</a>
  ·
  <a href="#本仓库相对上游的增强">相对上游的增强</a>
  ·
  <a href="docs/tela-api.md">Tela 接入</a>
  ·
  <a href="#许可与致谢">许可与致谢</a>
</p>

<p align="center">
  <img src="images/banner.jpg" alt="Creator-studio" width="100%">
</p>

> **上游项目：[SwotAtmk/infinite-creation](https://github.com/SwotAtmk/infinite-creation)**（Agent无限创作）。
> 本仓库由上游派生，现已脱离 fork 网络独立维护：上游的能力、工作流、技能与 `PolyForm-NC 1.0.0` 许可全部保留，并在此之上做了下面列出的生产级增强。
> 本仓库不再自动同步上游提交；需要上游新功能时请手动对照 [上游仓库](https://github.com/SwotAtmk/infinite-creation)。上游的界面截图、演示视频、交流群与部署视频教程也都在上游 README 里。

## 这是什么

**一站式「小说 → 成片」端到端工具**：输入故事、输出成片，覆盖 **脚本 → 提示词 → 生图 → 生视频 → 配音 → 音乐 → 字幕 → 合成** 全链路，由 Agent 自动编排、无人值守，无需演员、配音、导演和剪辑师。本地部署即用——模型跑在本机，零 API 调用费、数据不出本机。

- **全链路覆盖**：小说/剧本进入项目后，自动完成人物圣经、风格指南、人物/场景/道具/语音资产、分镜脚本、逐镜视频、背景音乐、字幕与 ffmpeg 合片；每个环节 Agent 自动编排，也支持人工审核调整。
- **两个创作工作台**：**Agent无限创作**（小说/剧本 → 任意时长长视频，本地 ComfyUI 后端）与 **无限・秩影**（代码电影，66 个风格模板 + 任意素材，无需 ComfyUI）。
- **本地模型驱动**：生图用 Qwen-Image 2.1，生视频与语音用 MiniMax H3（本地 ComfyUI，12G+ 显存起步）；低配机可切 RunningHub 云端算力；也可把生成后端换成独立运行的 **Tela** 服务（见下文）。
- **视觉一致、人工可控**：canonical 参考图 + 场景站位表跨分镜复用；资产锁定版本、逐镜审核、变更影响分析；单个分镜可重做，变更日志可回滚。
- **运行时可插拔**：除内置 openclaude 外，可把流水线交给 Claude Code、Codex CLI、Gemini CLI 等本机 CLI Agent，通过 MCP 工具桥接管。

## 本仓库相对上游的增强

主干 `main` 上已经落地的四块内容（上游没有）：

| 方向 | 做了什么 | 代码 / 文档 |
|---|---|---|
| **漫剧生产引擎** | 资产锁定快照（只追加版本 + SHA-256 校验）、分镜资产引用校验、七段式提示词编译、项目级生产预检、两个锁定版本之间的资产变更影响分析、逐镜审核记录；渲染前按目标锁定版本做硬门禁（引用已删除资产一律阻断，受影响分镜需在该版本下审核通过才放行） | `lib/core/manhua-production.js`、`app/api/projects/[id]/production/*`、`docs/manhua-production-engine.md` |
| **Production Pipeline V2** | 技能目录治理（`pnpm audit:skills`）、六职责中心与阶段拓扑 `llm → image → tts → video`、视频前结构化质量门禁（时长 1–15s、资产类别可解析、参考锚点存在、模式匹配）、跨镜人物/道具连续性门禁（位置、朝向、视线、姿势、持有物、轴线、主光）、MiniMax H3 提示词方言审计 | `lib/agent/pipeline-quality.js`、`lib/agent/continuity-quality.js`、`lib/agent/storyboard-contract.js`、`docs/production-pipeline-v2.md` |
| **Tela HTTP API 接入** | 把 `tela serve` 当独立生成后端：文生图、单参考图图生图、视频（文生 / 图生 / 首尾帧 / 图片参考）与显存释放；API Key 只留在服务端；ComfyUI / RunningHub 的配置与工作流不受影响；数字人、TTS、音乐仍走 ComfyUI / RunningHub | `lib/core/tela.js`、`app/api/tela/*`、`docs/tela-api.md` |
| **英文文档** | `README_EN.md` 与 `docs/technical_EN.md` 按当前生产流程重写 | `README_EN.md`、`docs/technical_EN.md` |

> 在研（未并入 `main`）：`feature/local-h3-p0-loop` 分支上的「本地 MiniMax H3 P0 生产闭环」，对应 draft PR #4。

## 从输入到成片

```mermaid
flowchart LR
    A["小说 / 剧本"] --> B["人物圣经 + 风格指南"]
    B --> C["人物 / 场景 / 道具 / 语音资产"]
    C --> D["分镜脚本 + 连续性状态"]
    D --> E["生产预检 / 资产锁定校验"]
    E --> F["逐镜视频（MiniMax H3）"]
    F --> G["背景音乐 + 字幕"]
    G --> H["ffmpeg 合并成片"]
    C --> I["无限・秩影（代码电影）"]
    I --> H
```

每个阶段都可以由 Agent 自动编排，也可以由用户在工作台中审核、调整或重新生成。技术细节见[技术文档](docs/technical.md)。

## 快速开始

```bash
git clone https://github.com/yeesir99/Creator-studio.git
cd Creator-studio
pnpm install              # 安装依赖（会自动构建 Agent 内核）
pnpm run install:skills   # 可选：拉取 MiniMax-H3 官方技能
pnpm run dev              # 开发调试：前台启动统一服务，打开 http://127.0.0.1:4600
```

> 前置要求：Node.js ≥ 22、pnpm ≥ 9、Bun、ffmpeg。

**生产模式（日常使用推荐）**：构建后启动，长时间运行稳定、内存占用低（开发模式的 Next dev 服务器堆内存会持续增长，跑数小时后可能 OOM）。

```bash
cp config.example.json config.json   # 填 llm.apiKey 与 comfyui.baseUrl
pnpm build

# 启动 / 停止（需要重建时启动脚本加 --builder）
./start-studio-prod.sh               # Windows：start-studio-prod.bat
./stop-studio.sh                     # Windows：stop-studio.bat
```

更多启动方式（Studio / 经典界面分别启动、Docker、数据库与 ComfyUI 配置）见[技术文档](docs/technical.md)与 [DOCKER.md](DOCKER.md)。

## Windows 安装包（EXE）与自动更新

不想装 Node/pnpm 的话，直接到 [Releases](https://github.com/yeesir99/Creator-studio/releases) 下载 `Creator-Studio-Setup-x.y.z.exe`，安装后从桌面或开始菜单启动。

- **程序结构**：Electron 外壳 + 随包携带的 Node 运行时 + 打包好的 Next 生产构建，安装后双击即用（首次启动需要几秒）。
- **数据位置**：`%APPDATA%\Creator Studio\`（`config.json`、`data\`、`logs\`）；首次启动会把 `config.example.json` 复制过去，在设置页填 LLM Key、ComfyUI/Tela 地址即可，升级不会覆盖配置与项目数据。
- **自动更新**：程序启动 5 秒后检查一次，之后每 4 小时检查一次 GitHub Releases 的 `latest.yml`；发现新版本弹窗询问 → 下载（标题栏显示进度）→ 下载完成后再询问「立即重启并安装 / 退出时安装」。也可以在菜单 **帮助 → 检查更新** 手动触发。
- **发版方式**：改 `package.json` 的 `version`，然后 `git tag vX.Y.Z && git push origin vX.Y.Z`，`.github/workflows/release-exe.yml` 会自动在 Windows 上构建并发布 exe、`latest.yml` 与 blockmap（也可在 Actions 里手动 `workflow_dispatch`，可填版本号）。
- **本地打包**：`pnpm build` 后把 `node.exe` 放到 `build/runtime/node.exe`，再 `pnpm exec electron-builder --win nsis`。

## 配置

`config.json`（从 `config.example.json` 复制）：

| 字段 | 作用 |
|---|---|
| `server.port` / `server.host` | 工作台监听地址，默认 `127.0.0.1:4600` |
| `llm.baseUrl` / `llm.apiKey` / `llm.model` | 流水线用的 LLM（需支持工具调用；`llm.vision` 打开视觉） |
| `comfyui.baseUrl` / `comfyui.provider` / `comfyui.tier` | 本地 ComfyUI 地址（默认 `http://127.0.0.1:8188`）与档位 |
| `tela.provider` | `comfyui`（默认，走 ComfyUI 工作流）或 `tela`（走 Tela HTTP API） |
| `tela.baseUrl` / `tela.apiKey` / `tela.imageModel` / `tela.videoModel` | Tela 服务地址（默认 `http://127.0.0.1:8765`）、密钥与模型名 |
| `tela.imageTimeoutMs` / `tela.videoTimeoutMs` / `tela.videoPollIntervalMs` | Tela 调用超时与轮询间隔 |
| `db.provider` | `sqlite`（默认）或 `postgres` |
| `generation.*` | 并发数、重试次数、超时、`requireVoiceReference`（是否强制专属音色）等 |

### 用 Tela 当生成后端（可选）

```bash
tela serve --listen 127.0.0.1:8765          # 在 GPU 主机上启动 Tela
```

然后把 `config.json` 里 `tela.provider` 改成 `tela`、填好 `tela.baseUrl`（非回环地址时加 `apiKey`，与 Tela 的 `TELA_API_KEY` 一致）。代理路由、请求字段与调度行为见 [docs/tela-api.md](docs/tela-api.md)。

## 测试

```bash
pnpm test          # node --test tests/*.test.mjs
pnpm audit:skills  # 技能目录审计
```

推送到 GitHub 后由 `.github/workflows/ci.yml` 的 `validate` 任务跑校验。`tests/` 里的 `tela-api.test.mjs` 用 mock fetch 验证 adapter 的请求与状态处理，不等同于真实 GPU 推理。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/technical.md](docs/technical.md) / [docs/technical_EN.md](docs/technical_EN.md) | 部署、配置、数据库、ComfyUI、启动脚本 |
| [docs/manhua-production-engine.md](docs/manhua-production-engine.md) | 漫剧生产引擎：资产锁定、预检、影响分析、审核与渲染门禁 |
| [docs/production-pipeline-v2.md](docs/production-pipeline-v2.md) | 技能编排、阶段拓扑、结构化质量门禁、连续性门禁 |
| [docs/tela-api.md](docs/tela-api.md) | Tela HTTP API 接入与代理路由 |
| [docs/agent-architecture.md](docs/agent-architecture.md) | Agent 架构与外部 Agent 运行时 |
| [docs/skill-catalog-audit.md](docs/skill-catalog-audit.md) | 技能目录逐项职责盘点 |
| [docs/writer-api-plan.md](docs/writer-api-plan.md) | 写作侧 API 规划 |
| [docs/run_demo.md](docs/run_demo.md) | 样例与演示 |

## 许可与致谢

- **上游项目**：[SwotAtmk/infinite-creation](https://github.com/SwotAtmk/infinite-creation)（Agent Infinite Creation / Agent无限创作），作者 **SwotAtmk**。本仓库的绝大部分代码来自上游。
- **许可**：[PolyForm Noncommercial License 1.0.0](LICENSE)（source-available，仅限非商业用途）。
- **Required Notice**（按许可要求原样保留）：`Copyright (c) 2026 SwotAtmk (Agent Infinite Creation / infinite-creation, https://github.com/SwotAtmk/infinite-creation)`
- 本仓库相对上游的修改部分同样在 PolyForm-NC 1.0.0 下提供。
- **商用授权**：本许可不授予商业使用权；需要商业授权请联系上游作者 `swotatmk@foxmail.com`（邮件标题注明来意，例如 `Commercial License Request - 公司/姓名 - 用途`）。
- 第三方组件（如 lemo-opuscar 等）版权归各自作者，详见 [LICENSE](LICENSE) 与对应仓库。
