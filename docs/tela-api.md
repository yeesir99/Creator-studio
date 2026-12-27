# Tela API 接入

本项目通过服务端代理调用独立运行的 `tela serve`，不会把 Tela API Key 下发到浏览器。现有 ComfyUI / RunningHub 配置和工作流保持不变。

## 配置

在 `config.json` 中增加：

```json
{
  "tela": {
    "provider": "comfyui",
    "imageModel": "",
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

将 `tela.provider` 设为 `tela` 后，现有 Agent 工作流中的 `t2i`（文生图）会跳过 ComfyUI workflow JSON，改为调用 Tela `/v1/images/generations`。生成结果会归一化为项目内部 image output，并通过既有下载/落盘流程写入项目。`tela.imageModel` 可指定模型 ID，留空则交由 Tela 服务端选择。

当前仅将不带参考素材的 `t2i` 路由到 Tela。`i2i`、视频、TTS、音乐以及带参考素材的工作流仍走原有 ComfyUI / RunningHub 路径；不会将 ComfyUI 节点图或上传文件名直接传给 Tela。图生图/参考图上传、视频任务轮询/取消、失败重试和 GPU 主机端到端测试仍待完成。
