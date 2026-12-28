# 漫剧生产引擎（Manhua Production Engine）

## 目标

在 Infinite Creation 现有项目、素材库、章节、分镜和模型执行体系之上，增加一层可测试、可审计的漫剧生产质量层。它不替代 Agent、ComfyUI、RunningHub、Tela 或 FFmpeg；它负责把创作约束转成可检查的数据，并为后续执行提供稳定的提示词输入。

## 本次交付

- `lib/core/manhua-production.js`：纯函数模块，提供资产锁定快照、分镜资产引用校验、七段式提示词编译、批量门禁汇总。
- `app/api/projects/[id]/production/validate/route.js`：项目级生产预检 API，支持实时资产快照或指定持久化版本。
- `app/api/projects/[id]/production/locks/route.js`：建立和列出项目资产锁定版本；每个版本保存完整快照与 SHA-256 校验值。
- `lib/core/db.js`：新增 `production_asset_locks` 表与只追加版本仓储；删除项目时同步清理版本。
- `tests/manhua-production.test.mjs`：覆盖资产唯一性、缺失引用、时长/场景门禁、提示词锁定注入和汇总结果。
- `app/studio/pages/ShotsPage.jsx`：在分镜审查页增加生产预检入口、门禁摘要、错误列表和七段式提示词预览。
- 本文档：架构映射、迭代边界和许可说明。

## 与现有系统的映射

| 生产引擎概念 | Infinite Creation 现有数据/模块 | 本次处理 |
|---|---|---|
| 角色 / 场景 / 道具资产 | `Assets`，`character` / `scene` / `prop` | 读取并构建按 ID 索引的快照 |
| 分镜绑定 | `Shots.character_ids` / `scene_ids` / `prop_ids` | 校验引用存在性，不更改数据库结构 |
| 场景连续性 | `shot.scene_ids`、资产描述、已有项目风格 | 编译为提示词约束 |
| 七段式提示词 | `visual`、`sub_shots`、`camera`、项目 `style` 与资产锁 | 生成结构化七段提示词 |
| 质量门禁 | 现有分镜时长和内容校验 | 新增项目级预检报告，P0 错误阻止通过 |
| 模型执行 | 现有 workflow runner / backend | 本次不改变执行器；后续通过 adapter 消费编译结果 |

## API

`POST /api/projects/:id/production/validate`

请求体可选：

```json
{ "shot_ids": ["shot-id-1"], "model": "MiniMax H3", "require_scene": true }
```

省略 `shot_ids` 时检查项目全部分镜。分镜审查页的“运行生产预检”会按当前选中章节传入分镜 ID；预检不会触发生成，也不会覆盖用户已经编辑的 `video_prompt`。如果工作台已建立资产锁定版本，则会使用该版本执行检查。

`GET /api/projects/:id/production/locks` 返回最新版本和版本列表；`POST /api/projects/:id/production/locks` 对当前角色/场景/道具生成快照并保存新版本。若资产数据本身存在缺失 ID、缺失名称或名称歧义，保存会以 400 拒绝。每次保存生成单调递增的项目内版本号，旧版本不覆盖。

`POST /api/projects/:id/production/impact` 请求体：`{ "from_lock_id": "...", "to_lock_id": "..." }`。API 比较两个属于当前项目的锁定版本，返回资产差异和引用这些变更资产的分镜；新增资产只有在目标分镜实际引用时才触发重新审核，修改资产标记为需重新审核，删除资产标记为阻断项。

`GET /api/projects/:id/production/reviews?lock_id=...` 读取指定锁定版本逐镜最新审核结论。`POST /api/projects/:id/production/reviews` 接收 `{ "shot_id": "...", "from_lock_id": "...", "lock_id": "...", "decision": "approved|needs_changes", "note": "..." }`，校验分镜与两个锁定版本均属于当前项目后追加审核事件；服务端重新计算该镜头的资产影响，引用已删除资产的阻断镜头拒绝 `approved`（HTTP 409），备注最多 2000 字符。Studio 影响报告可逐镜记录通过/需修改及备注，审核结论严格绑定目标版本；API 不接受调用方传入审核人身份。服务端视频渲染门禁现已接入实际工具执行边界：单镜渲染与整章批量渲染都会在写入生成状态、清理候选或提交 workflow 前检查最新资产锁定版本；受影响分镜必须在该目标版本下审核通过，删除资产引用始终阻断。批量检查一次性覆盖全部待渲染分镜，任一项未通过则整批拒绝，不产生部分镜头渲染。未建立资产锁定版本的旧项目，以及只有首个基线锁定版本且尚无版本差异的项目，继续沿用旧流程。

预检响应包含：
- `asset_lock`：本次请求生成的角色、场景、道具快照；
- `asset_lock_errors`：素材缺少 ID/名称或名称歧义等问题；
- `summary`：通过/失败数量；
- `results[]`：每镜验证结果与七段式提示词。

实时预检模式使用请求时快照；持久化版本模式则从 `production_asset_locks` 读取不可变 JSON 快照，并附带 SHA-256 校验值。资产版本记录与逐镜审核事件均为只追加；审核记录绑定具体目标锁定版本，重新审核追加新事件，旧版本审核不会自动覆盖新版本。当前尚未实现可靠的审核人身份归属、正式审批权限矩阵、解锁记录或逐资产 revision graph，也不会自动重生成。审核人字段暂留空，不伪造身份。

## P0 门禁

1. 单镜时长必须为 1–15 秒。
2. 分镜必须包含画面描述或子镜头时间轴。
3. 默认要求绑定场景素材或提供场景名称（API 可通过 `require_scene: false` 对历史项目临时关闭）。
4. 所有角色/场景/道具 ID 必须存在于本次资产快照。

当前规则是可解释的基础门禁，不宣称等同于外部 Skill 的 C1–C41 规则集，也不复制其专有规则内容。

## 后续接入路线

### P0（本次）
- 资产快照与引用一致性检查。
- 七段式提示词编译。
- 项目级 API 和自动化测试。

### P1（部分已完成，继续迭代）
- 已完成：项目级持久化资产快照、版本号、SHA-256 校验值；旧版本只追加不覆盖。
- 待完成：角色外观、服装/年龄变体、场景空间、关键道具分别建立 revision/hash。
- 已完成基础能力：比较任意两个锁定版本的新增/删除/修改资产，并按分镜引用 ID 计算受影响镜头；删除资产会标记为阻断项，修改资产要求重新审核。
- 已完成：逐镜审核事件追加留痕，审核状态绑定目标锁定版本；Studio 可记录审核通过或需修改及备注。
- 已完成：将逐镜审核结论接入单镜和整章视频渲染的服务端门禁；门禁以最新锁定版本为准，批量任务原子拒绝，未审核/需修改/删除资产阻断均不能提交视频工作流。
- 待完成：在资产编辑流程中要求显式重新确认受影响镜头。
- 增加文戏/动作戏分型策略，但保持统一的输出 schema。

### P2
- 将可配置 QC 规则拆成规则注册表，支持错误级别、规则版本、适用题材和豁免理由。
- 将七段式编译结果适配不同视频模型，不把某一供应商的提示词语法写死在核心模块。
- 质检报告与导出/剪辑时间线关联，增加连续性台账和交付报告。

## 许可证与来源边界

参考项目：[`lixiaoxiao9888-create/manju-laoli-skill`](https://github.com/lixiaoxiao9888-create/manju-laoli-skill)，其根目录 `LICENSE` 声明 MIT，版权行是 `Copyright (c) 2026 Short-Drama Director Suite contributors`。Infinite Creation 当前仓库采用 PolyForm Noncommercial 1.0.0。

本次只吸收公开描述的通用产品思想（资产优先、分镜分型、提示词分段、自动质检），并针对本仓库既有数据模型独立实现；没有复制对方 SKILL.md、references、规则编号文本、Python 脚本或工作台代码。因此本次新增文件不引入对方 MIT 文件的逐字代码/文档，也不改变仓库现有许可证。若后续决定移植具体文件或大段规则文本，必须逐文件保留 MIT 版权与许可声明，并在引入前单独审查其与本仓库分发许可的兼容性。

## 明确不在本次范围

- 不合并 PR #2（Tela API）。
- 不改变既有分镜数据库 schema。
- 不替换当前 Agent/工作流/模型后端。
- 不宣称已实现外部 Skill 的全部 55 份规则库、C1–C41 检查或剪映工作台。


## P0 闭环增量（feature/local-h3-p0-loop）

### 资产一致性补强
- 资产锁定快照现包含角色、场景、道具、服装（costume）和年龄/时期变体（age）。
- 服装/年龄变体的 parent_id 必须指向同一项目中存在的角色；分镜引用变体时，必须同时引用其所属角色，且同一角色每镜只能绑定一套服装和一个时期变体。
- 资产版本差异比较纳入 parentId、stateProfile、consistencyKey 等视觉/状态语义字段；不把 pending/done 等生成状态当作视觉资产变更，避免无意义返工。
- 资产变更影响分析覆盖 costume_ids / age_ids；新增资产只有被目标镜头实际引用时才触发审核，避免“新素材完全不影响”与“新素材一律返工”两种误判。

### 文戏 / 武戏与质量预检
- 七段式提示词编译器按分镜内容区分文戏表演、武戏动作调度和一般叙事动作。
- 文戏强调情绪目标、潜台词、停顿、呼吸、眼神、微表情、听者反应与台词/语音节奏同步。
- 武戏强调起势、动作路径、接触/闪避、受力反馈、落点、收势、攻防方向和轴线连续；不凭空增加剧本未声明的招式。
- 生产预检接入已有跨镜 continuity 审计：结构化状态冲突会进入对应分镜的 P0 错误；旧分镜缺少状态仍按兼容策略作为 warning，不把历史数据全部判死。
- 提示词中的资产身份、服装/时期形象以及起幅/落幅状态由锁定快照编译。

### 本地 MiniMax H3 调度与恢复
- 本地 MiniMax H3 / HyperFlow 视频工作流进入持久化 SQLite 队列；每次仅允许一个本地 H3 workflow 提交，ComfyUI 的原生执行仍保持单并发。
- 只在 workflow-runner 的 H3 视频执行边界使用该队列；job-runner 任务级串行闸门继续生效，避免本机 LLM 与 H3 抢显存。
- 本地 H3 队列不自动重放已提交任务：ComfyUI prompt_id 可能已进入 GPU 队列，超时后盲目重试可能重复出片。失败保留为失败任务，用户可对对应分镜精确恢复。
- 服务重启时沿用 startupCleanup：运行中 job 标为 interrupted，排队项标 cancelled；卡在 generating 的镜头有已落盘视频则恢复 done，否则回到 pending。该机制不声称恢复 ComfyUI 内部未完成的 latent/执行进度。
- 继续使用现有 backend.js、workflow-runner.js 参数契约和 ComfyUI / FFmpeg 生产链路；没有将图片、TTS、音乐移入 Tela。

### 精准自动重生成
- 新增 `POST /api/projects/:id/production/regenerate`：根据 from/to 资产锁差异计算受影响镜头；只允许提交实际受影响的 shot_ids。
- 服务端要求目标锁必须仍为项目最新锁，且每条镜头在该目标锁下已有 approved 结论；删除资产引用是硬阻断。
- 批次调用 render-only 的 `generate_shot_video`，不触发 LLM 改写，不覆盖现有 video_prompt；每镜仍经过原有渲染工具的服务端审核门禁。
- 批次持久化 completedShotIds / nextIndex / progress；失败后可对同一受影响镜头集合重新提交，已完成且指纹未变化的镜头沿用既有幂等检查，不必重复生成。
- Studio 资产影响报告增加“按审核结果精准重生成”入口；有未审核或阻断镜头时按钮不可用。

### 审核权限边界（未验收）
- 逐镜审核事件仍是 append-only，并绑定不可变目标资产锁版本；请求体不能伪造 reviewer_id。
- 当前仓库没有可供该 API 使用的可信用户身份/角色认证中间件，现有审核事件 reviewer_id 仍为空。因此目前实现的是“版本绑定的审核留痕 + 渲染门禁”，不是完整的多用户 RBAC 权限系统。
- 在接入可信身份提供方之前，不得把 reviewer_id 空值解释为审核人身份，也不得宣称具备审核人/导演/管理员权限隔离。多用户生产部署前必须补齐登录态、角色授权、审核人身份绑定和审计追责。

### 真实硬件验收
- GitHub CI 只能验证代码、测试和构建，不等于本地 GPU 验收。
- MiniMax H3 的低显存、长视频、批量稳定性及真实 ComfyUI 输出质量，必须在目标显卡、实际模型权重和本地工作流上端到端测试后才能标记通过。
