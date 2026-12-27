# Tela API 接入

本项目通过服务端代理调用独立运行的 `tela serve`，不会把 Tela API Key 下发到浏览器。现有 ComfyUI / RunningHub 配置和工作流保持不变。

## 配置

在 `config.json` 中增加：

```json
{
  "tela": {
    "provider": "comfyui",
    "imageModel": "",
    "videoModel": "",
    "videoPollIntervalMs": 3000,
    "baseUrl": "http://127.0.0.1:8765",
    "apiKey": "",
    "imageTimeoutMs": 600000,
    "videoTimeoutMs": 1800000
  }
}
```

先在 GPU 主机上启动 Tela：

```bash
tela serve --listen 127.0.0.1:8765
```

如果 Tela 监听非回环地址，建议启用 `TELA_API_KEY` 或 `--api-key-file`，并在配置中填写同一密钥。Tela 模型权重由 Tela 自己管理；可通过 `GET /api/tela/models` 查询服务当前识别到的模型。

## 本项目代理 API

| 本项目路径 | 方法 | Tela 上游路径 | 用途 |
|---|---|---|---|
| `/api/tela/test` | POST | `GET /health` + `GET /v1/models` | 检查服务和模型列表 |
| `/api/tela/models` | GET | `GET /v1/models` | 查询模型 |
| `/api/tela/images/generations` | POST | `POST /v1/images/generations` | 同步图片生成 |
| `/api/tela/images/:id/content` | GET | `GET /v1/images/:id/content` | 获取图片产物 |
| `/api/tela/videos` | POST | `POST /v1/videos` | 创建异步视频任务 |
| `/api/tela/videos/:id` | GET / DELETE | 同上 | 查询 / 删除视频任务 |
| `/api/tela/videos/:id/content` | GET | 同上 | 下载已完成视频 |
| `/api/tela/free` | POST | `POST /free` | 释放 Tela 显存 |

图片和视频请求体沿用 Tela HTTP API 的 JSON 字段；例如图片请求可传 `prompt`、`size`、`seed`、`model`、`response_format`，视频请求可传 `prompt`、`refs`、`frames`、`size`、`seed`、`audio`、`options`。

## Agent 流水线调度

将 `tela.provider` 设为 `tela` 后，文生图 `t2i`、单张参考图图生图 `i2i`、以及文生视频 `text` / 图生视频 `image` / 首尾帧 `first_last` / 图片参考 `reference` 模式会调用 Tela 原生 HTTP API。图片编辑通过 multipart 发送本地参考图；视频适配器将本地图片/音频/视频参考编码为 Tela 接受的 data URI `refs[]`，首尾帧使用 `first_frame` / `last_frame`；提交异步任务、轮询状态，并在停止或超时后尝试删除远端任务。视频完成后通过 `/v1/videos/:id/content` 下载并写回原有分镜/素材路径。

Tela 视频参考模式支持图片、音频和视频素材；图生视频与首尾帧模式仅接受图片。数字人、TTS、音乐等任务继续走 ComfyUI / RunningHub；这些任务不会静默丢弃参考素材。ComfyUI 工作流 JSON 不会发送给 Tela。

## 模拟验证

`tests/tela-api.test.mjs` 使用 mock `fetch` 模拟图片编辑 multipart、视频异步创建/轮询/完成、停止时远端 DELETE，以及不支持音视频参考的拒绝路径。此类测试验证本项目 adapter 的请求和状态处理，不等同于真实 Tela GPU 推理或真实服务端 schema 的端到端验证。
