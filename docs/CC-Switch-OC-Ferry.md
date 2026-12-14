# CC Switch 接入 OC Ferry（Codex）

把 OC Ferry 的本机免费模型接进 CC Switch 的 **Codex** 页。

> ⚠️ **不要把任何 API Key 写进本文件或提交到仓库。** 每台机器安装 OC Ferry 时会自动生成自己的 key。

## 前提

1. **OC Ferry 在运行**：`http://127.0.0.1:41980/v1`
2. **codeproxy 在运行**（把 Codex 的 Responses 请求转成 Chat Completions）：

```sh
cd "%APPDATA%\OC Ferry"
npx -y @codeproxy/cli --upstream-format openai-chat --base-url http://127.0.0.1:41980/v1/chat/completions --port 8787
```

## 在 CC Switch 里添加 provider

侧边栏选 **Codex** → 右上角 **+ 添加供应商** → **自定义配置**，分两部分填写：

### auth.json

```json
{
  "OPENAI_API_KEY": "<你的 OC Ferry API Key>"
}
```

API Key 位置：`%APPDATA%\OC Ferry\api-key`（本机自动生成的 64 位字符串，每台机器不同）。

### config.toml

```toml
model = "opencode/deepseek-v4.1-flash-free"
model_reasoning_effort = "high"
model_provider = "custom"

[model_providers.custom]
name = "custom"
wire_api = "responses"
requires_openai_auth = true
base_url = "http://127.0.0.1:8787/v1"
```

保存后切换到 **OC Ferry**。CC Switch 会写入请求地址 `http://127.0.0.1:8787/v1`（apiFormat: `openai_responses`），并把 key 写入 `experimental_bearer_token`。

## 脱敏后的 provider 记录（参考）

```json
{
  "name": "OC Ferry",
  "app": "codex",
  "endpoint": "http://127.0.0.1:8787/v1",
  "meta": {
    "commonConfigEnabled": true,
    "endpointAutoSelect": true,
    "apiFormat": "openai_responses"
  },
  "auth": {
    "OPENAI_API_KEY": "<OC_FERRY_API_KEY>"
  },
  "config": "model = \"opencode/deepseek-v4.1-flash-free\"\nmodel_reasoning_effort = \"high\"\nmodel_provider = \"custom\"\n\n[model_providers]\n\n[model_providers.custom]\nname = \"custom\"\nwire_api = \"responses\"\nrequires_openai_auth = true\nbase_url = \"http://127.0.0.1:8787/v1\"\n"
}
```

## 注意事项

- 可用模型见 OC Ferry 控制面板或 `http://127.0.0.1:41980/v1/models`；模型 ID 形如 `opencode/<name>`。
- **各模型支持的 reasoning 档位不同**：例如 `opencode/deepseek-v4.1-flash-free` 支持 `low` / `high` / `max`（**不支持 `none`**）；`opencode/hy4-flash-free` 支持 `none` / `high`。
- CC Switch 切换时会重写 `~/.codex/config.toml` 的关键字段（endpoint / key / model / protocol / reasoning effort），插件、MCP、注释等保留。
- 若需要桌面端模型下拉里列出 OC Ferry 的全部模型，需要 `model_catalog_json` 指向含这些模型的目录文件（`cc-switch-model-catalog.json`），CC Switch 切换不一定保留该字段。
