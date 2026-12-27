# 技能目录架构审计（52 个运行时技能）

审计对象：`skills/<name>/SKILL.md` 的顶层运行时技能。此处是对职责、入口和交付类型的静态审查，不把文件数量当作成熟度指标，也不直接删除作者/贡献者维护的专业技能。

## 1. 结论

当前 52 个技能大致分成三层：

1. **全流程总控**：负责把用户需求组织成多个阶段，例如小说到成片、短剧导演、漫剧策划、特定垂直视频生产。
2. **专业阶段能力**：编剧、分镜、资产、镜头语言、模型提示词、语音/音乐、质检。
3. **垂直生产模板**：产品广告、手绘融合、纸艺科普、音乐 MV、游戏开场、代码电影等。

主要架构风险不是专业技能不足，而是多个总控技能覆盖相似的“小说/剧本 → 分镜 → 提示词”链路；它们各自定义输入、交付格式、用户确认节点和模型约束。若没有明确入口路由，一个任务可能被两个总控重复规划，或者把某个模型的提示词契约套用到另一个模型。

另一项已修复的问题：多个技能使用 YAML 多行 `description: |` / `description: >-`，旧版 `parseFrontmatter()` 只读取单行，会把描述解析为字面量 `|` / `>-`。技能列表和 Agent 的发现摘要因此不完整。现在 parser 与审计脚本都支持 literal/folded block，并有回归测试。

## 2. 当前技能分组

### A. 全流程总控与创作套件

| 技能 | 主要职责 | 边界/建议 |
|---|---|---|
| `novel-to-video` | 本项目实际执行的小说到视频总流程 | 本仓库 ComfyUI/资产/分镜工具的默认执行入口 |
| `short-drama-director` | 短剧/漫剧导演总控，调度 12 个 `sd-*` 子技能 | Seedance 导向的导演交付体系；必须作为该套件唯一入口 |
| `script-master` | 多阶段剧本开发、会诊和交付总控 | 适合“先把剧本做好”的任务，不应接管素材生成 |
| `story-pipeline-cn` | 小说→剧本→分镜三模式工作流 | 适合纯文本规划链路；不要与 `novel-to-video` 重复启动 |
| `ai-manga-planner` | 漫剧前期策划和阶段式规划 | 策划入口，不应再次独立执行完整视频生产 |
| `manju-director-agent` | 小说/故事→剧本→元素→提示词→分镜 | 属于旧版/替代型漫剧总控，按显式指定或兼容需求调用 |
| `manga-drama-generator` | 小说到漫剧的完整素材包 | 与多个漫剧总控重叠，保留但降低默认路由优先级 |
| `manga-full-stack` | 漫剧方法论和知识库集合 | 更适合参考/增强，不作为默认第二个编排器 |
| `micro-drama-creator` | 短剧/漫剧创作全流程助手 | 通用轻量创作入口，不取代仓库执行总控 |
| `3d-animation-short-generator` | 3D 动画短片从 brief 到成片 | 保留为明确 3D 动画垂直总控 |
| `cinematic-ai-comic-director` | 影视级漫剧完整物料和镜头库 | 专项导演方案；与其他漫剧总控存在职责重叠 |
| `comic-drama-generator` | 3D 漫剧脚本、角色/场景提示词 | 专项漫剧生成方案；与其他漫剧总控重叠，按用户指定调用 |
| `0715-scriptwriter` | 70–90 集长篇短剧/漫剧剧本 | 仅在指定 0715 格式/长篇集数时优先 |

### B. 编剧、改编和叙事能力

| 技能 | 主要职责 |
|---|---|
| `novel-to-skitscreenplay` | 小说转短剧/漫剧剧本 |
| `short-drama-scriptwriting` | 50–100 集微短剧开发和分集写作 |
| `sd-script-engine` | `short-drama-director` 国内剧情赛道的编剧子引擎 |
| `sd-overseas-engine` | 海外剧/多语项目的剧本与语言合同 |
| `sd-jieshuo-engine` | 解说、历史、科普叙事子引擎 |
| `webnovel-writing` | 中文网文规划、续写、改写 |
| `ai-video-script` | 通用短视频脚本和配音文案 |
| `script-to-manga` | 已有剧本转 AI 漫剧提示词 |

### C. 导演、分镜和镜头语言

| 技能 | 主要职责 |
|---|---|
| `novel-to-storyboard` | 小说/剧本转分镜、角色卡、场景卡 |
| `script-to-storyboard` | 剧本转逐镜结构化分镜 |
| `hf-drama-storyboard-script` | 短剧文字分镜 JSON |
| `media-storyboard-design` | 多类分镜表格、镜头运动和提示词方法 |
| `sd-storyboard-engine` | 短剧/日常戏分镜子引擎 |
| `sd-decision-engine` | 镜头选型和情绪/构图决策子引擎 |
| `sd-combat-engine` | 通用打戏分镜 |
| `sd-real-engine` | 真人写实打斗/追逐 |
| `sd-xuanhuan-engine` | 玄幻/仙侠打斗 |
| `video-cinematography` | 镜头运动、景别和构图知识参考 |

### D. 资产、连续性与生成提示词

| 技能 | 主要职责 |
|---|---|
| `sd-asset-engine` | 角色/场景/道具清单和资产提示词 |
| `scene-blocking-consistency` | 站位、视线、轴线、道具锚点连续性 |
| `era-consistency-optimizer` | 年代/时代道具与服饰校验 |
| `sd-feed-engine` | 将分镜转成下游视频模型可投喂提示词 |
| `h3-prompt-writing` | MiniMax H3 的 T2V/I2V/首尾帧/多模态参考提示词 |
| `image-prompt-writing` | Qwen/Krea 图片生成和编辑提示词 |
| `prompt-bozo` | 跨平台通用图像/视频提示词构建 |

### E. 语音、音乐和音画内容

| 技能 | 主要职责 |
|---|---|
| `tts-voice-design` | Qwen3-TTS 人物声音画像和 voice_ref 文案 |
| `ai-music-studio` | 音乐/人声/音效生成的通用流程 |
| `music-caption-rewriter` | MiniMax Music 3 结构化 caption |
| `music-video-subtitle-generator` | 音乐 MV、歌词文字和节拍视觉 |

### F. 垂直视频与产品形态

| 技能 | 主要职责 |
|---|---|
| `brand-promo-video-generator` | 品牌/产品/网站推广片 |
| `minimalist-product-ad-generator` | 极简产品广告片 |
| `handdrawn-live-video-generator` | 手绘发光线条与实景融合短片 |
| `paper-collage-explainer-generator` | 纸拼贴科普/观点解释片 |
| `papercraft-stop-motion-explainer` | 纸艺定格动画解释片 |
| `co-op-game-intro-generator` | 双人合作游戏开场/UI 动画 |
| `music-video-subtitle-generator` | —（已在音画类列出；同时属于垂直视频形态） |
| `lemo-opuscar` | 代码渲染风格视频，不依赖 ComfyUI |

### G. 质检、研究和公共工具

| 技能 | 主要职责 |
|---|---|
| `sd-qc-engine` | 短剧套件内的跨镜连续性、剪辑、声音和出稿质检 |
| `sd-recon-engine` | 题材/竞品/爆款采风和证据分级 |
| `multi-search-engine` | 多搜索引擎检索、去重、交叉验证 |

注：`music-video-subtitle-generator` 横跨垂直生产和音画两类，只按音画类统计一次。

## 3. 主要重叠与建议处理

### 3.1 小说/漫剧总控入口

存在明显交叉：`novel-to-video`、`story-pipeline-cn`、`ai-manga-planner`、`manju-director-agent`、`manga-drama-generator`、`manga-full-stack`、`micro-drama-creator`、`cinematic-ai-comic-director`、`short-drama-director`。

**不建议删除或粗暴合并**：它们的目标平台、交付格式、用户确认门槛、是否实际调用仓库工具并不相同。应按“用户任务形态 + 显式指定技能 + 项目运行时”进行互斥路由：

- 仓库内要实际生成资产、视频、配音或成片：`novel-to-video` 是默认执行总控。
- 明确要求漫剧老李/Seedance/完整导演交付：`short-drama-director` 为唯一入口，其 `sd-*` 子技能仅由它内部调用。
- 只要剧本开发/会诊/交付，不要图像或视频生成：`script-master`。
- 明确的纯文本三阶段小说→剧本→分镜：`story-pipeline-cn`。
- 明确 3D 动画/广告/MV/纸艺/游戏开场等垂直项目：使用相应垂直总控，不再叠加通用漫剧总控。

### 3.2 分镜契约重复

`novel-to-storyboard`、`script-to-storyboard`、`hf-drama-storyboard-script`、`media-storyboard-design`、`sd-storyboard-engine` 都可以输出分镜，但字段、粒度、模型占位符和交付格式不一致。

建议保留专长，但统一底层 Storyboard Contract。每条镜头至少应能映射：

- 身份：`project_id`、`chapter_id`、`shot_id`、`scene_id`、`idx`。
- 戏剧/表演：`beat`、`visual`、`dialogue`、`duration`。
- 摄影：`framing`、`angle`、`camera_motion`、`blocking`。
- 资产：`character_ids`、`scene_ids`、`prop_ids`、`costume_ids`、`age_ids`、`audio_ids`。
- 生成：`mode`、`first_frame_path`、`last_frame_path`、`reference_image_path`、`video_prompt`。
- 连续性与审核：`continuity_constraints`、`quality_status`、`quality_notes`。

这些字段应在写入仓库分镜表前转换到现有 schema；技能可以保留额外的专业字段，但不得互相覆盖或伪造生产状态。 当前已落地的 `storyboard-contract.js` V1 只校验并映射现有 shots 存储字段（含模式、时长、镜头描述和资产引用）；`beat/framing/angle/camera_motion/blocking/continuity_constraints/quality_status/quality_notes` 仍是下一阶段扩展目标，尚未作为独立列或 `storyboard_meta` 持久化。

### 3.3 提示词专业边界

- `h3-prompt-writing` 是 MiniMax H3 的模型契约权威；`image-prompt-writing` 负责图片模型。
- `prompt-bozo` 是通用模型适配助手，不能覆盖 H3/Seedance 的专用标签、参考顺序和时长约束。
- `video-cinematography` 提供摄影语义，不应单独决定视频模型的结构化 payload。
- `sd-feed-engine` 的 Seedance 投喂格式仅在 `short-drama-director` 套件中生效，不能套到 H3 工作流。

### 3.4 质检覆盖不均

`sd-qc-engine` 是强流程质检，但它服务于特定导演套件；通用 `novel-to-video` 生产链过去缺少跨项目的结构化验收。本轮已在仓库代码中增加通用分镜门禁与 ffprobe 媒体完整性检查，但这仍不等于语义/审美视觉评分。

建议后续把 QA 拆成三个明确层级：

1. **结构 QC（可自动、硬门禁）**：提示词、时长、资产 ID、类别、文件存在、模式参数。
2. **技术 QC（可自动、硬门禁）**：视频流/尺寸/时长、音轨是否存在、帧率/编码统一、音画时长。
3. **语义视觉 QC（需要视觉模型和视频抽帧/音频理解）**：人物一致性、动作完成度、镜头连续性、情绪/剧情匹配、对白/声音同步。若当前运行环境没有视频理解能力，必须标记“未验证”，不能伪称通过。

## 4. 技能调用治理规则

1. 一个任务只允许一个主总控；专业技能只能作为子阶段，不得另起第二条完整生产线。
2. 总控必须先声明运行模式：`interactive`（关键节点确认）或 `autonomous`（使用项目配置和安全默认值连续执行）。用户明确要求无人值守时，不得因为每个技能模板自带“先询问”就反复打断；涉及付费、删除、外发或无法推断的重大不可逆决策时仍需明确授权。
3. 阶段输入和输出要结构化，交接时保留来源、版本、项目 ID、章节 ID 和资产 ID。
4. 专业规则按单一权威归属维护：H3 提示词、图片提示词、Seedance 投喂、站位台账、年代检查、音色、音乐分别由对应技能负责，不在总控中复制一套冲突规则。
5. 技能发现摘要必须使用真实 YAML 描述；block scalar 解析回归由 `tests/unit.test.mjs` 覆盖。
6. 新技能准入必须说明：触发边界、前置依赖、结构化输入、结构化输出、适用模型/平台、失败路径、验证步骤、是否可并入现有技能。只复制提示词样例或模板，不足以成为新的流程技能。

## 5. 优先治理顺序

| 优先级 | 治理动作 | 原因 |
|---|---|---|
| P0 | 修复 frontmatter 多行描述解析 | 直接影响技能发现/摘要质量，已纳入本轮实现 |
| P0 | 每个任务选定唯一主总控 | 消除多条完整流水线互相覆盖 |
| P0 | 统一 Storyboard Contract 映射层 | 解决各分镜技能输出不可直接互换 |
| P1 | 让资产/连续性/镜头指纹跨技能共享 | 减少重做、避免仅改人物参考图却漏掉下游镜头 |
| P1 | 通用视觉 QA 接口接入可用视觉模型 | 补足结构 QC 与审美 QC 之间的空缺 |
| P2 | 将重复的泛化分镜/提示词规则抽到 references | 减少重复文本与技能间规则漂移；保留行业/模型专长 |

## 6. 当前审计边界

本审计覆盖 52 个顶层运行时技能的 frontmatter、职责描述和主要章节结构；不是对所有数万行 references 逐句做事实验证，也没有在每个平台/每种模型上实际运行每个技能。优先建议做“调用入口与数据契约统一”，而不是一次性删除、重命名或合并整套技能。
