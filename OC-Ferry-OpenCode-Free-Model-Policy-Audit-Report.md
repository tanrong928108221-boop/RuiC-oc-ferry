# OC Ferry OpenCode 免费模型 Agent 官方政策确认与独立审核报告

- **报告编号**：OCF-POLICY-AUDIT-2026-12-01
- **编制方**：WorkBuddy AI（政策研究与独立审核）
- **证据快照日期**：2026-12-01（GMT+8）
- **官方条款版本**：OpenCode Terms of Use，生效日期 2026-11-25
- **当前结论状态**：**尚未确认（Unconfirmed）**
- **测试准入结论**：**官方政策尚未确认，不建议进入真实模型调用测试（含 T0 / T1 / T2）**

---

## 0. 执行摘要

1. **官方主体已核实**：OpenCode 官方网站与官方仓库的主体为 `anomalyco/opencode`，运营主体在条款中为 ANOMALY INNOVATIONS, INC.；开源代码采用 MIT 许可。
2. **关键的官方限制已经找到**：官方 Console 文档明确写明“免费层聊天模型要求使用 OpenCode；其他客户端应使用付费模型或 Go”，并在 Harnesses 页面进一步明确“其他 harness 即使持有 Console API key，请求免费层模型也会收到 HTTP `403`”。
3. **目标端点真实存在但仅属实验性接口**：`POST /api/experimental/generate/text` 在官方 OpenAPI 文档与官方源码中均可核实；API 文档总体描述为 “Experimental HttpApi surface for selected instance routes.”，该操作 `security: []`，响应包含 `401`。接口存在**不构成**第三方调用的授权。
4. **核心问题仍未解决**：官方资料**没有明确定义**“within OpenCode / 从 OpenCode 内部使用”是否涵盖“第三方本地桌面应用调用本机 OpenCode Server API”。因此，OC Ferry 拟采用的集成方式是否合法合规，处于**尚未确认**状态。
5. **未取得官方书面答复**：本次工作严格限于只读研究与准备询问信，未发送邮件、未提交工单、未联系官方、未执行任何真实模型调用、未修改任何源码或配置。
6. **独立审核意见**：不得把接口存在、MIT 许可、SDK 文档或社区经验推导为免费模型使用授权。在取得覆盖第六节六个问题的官方书面答复前，不得进入真实调用测试或开发。

---

## 1. 官方政策原文及来源链接

### 1.1 官方主体与开源边界

| 编号 | 来源 | 原文 / 事实 | 链接 |
|---|---|---|---|
| E1 | OpenCode 官网首页 | “Start with free models or bring any of 200+ providers. OpenCode works on your machine, and you can use it from your desktop, the terminal, your phone or your own code.” | https://opencode.ai/ |
| E2 | 官方 GitHub 仓库 | 仓库 `anomalyco/opencode`，描述 “The open source AI coding agent.”；官网标注 “MIT licensed”，许可文件见仓库 `LICENSE`。README 要求使用 opencode 名称的衍生项目声明非官方关联。 | https://github.com/anomalyco/opencode · https://github.com/anomalyco/opencode/blob/HEAD/LICENSE |
| E3 | 官方 Legal 页面 | “The legal documents for the OpenCode website and hosted services.” 列出 Privacy Policy、Refund Policy、Terms of Use。 | https://opencode.ai/legal |

**边界判定（重要）**：官方条款明确区分“自行运行的开源软件”与“托管服务”：

> “For clarity, our open source software that is not provided to you on a hosted basis is subject to the open source license and terms set forth on the applicable repository where you access such open source software, and such license and terms will exclusively govern your use of such open source software.”

来源：https://opencode.ai/legal/terms-of-service

这意味着：本地 OpenCode 程序本身受 MIT 许可约束；但**免费模型推理由 OpenCode 托管的 Console / Zen 服务提供**，其使用条件仍受 Terms of Use 与 Console 文档约束。此为本报告的合规边界判断，**尚非官方对 OC Ferry 场景的书面确认**。

### 1.2 Terms of Use 关键条款（生效日期 2026-11-25）

来源：https://opencode.ai/legal/terms-of-service

| 条款 | 官方原文 | 与本项目关系 |
|---|---|---|
| 适用范围 | “These Terms cover the website, the inference product and the hosted software. Open source software you run yourself is governed by its own license.” | 托管推理服务属条款范围。 |
| 仅内部使用 | “You will only use the Services for your own internal use, and not on behalf of or for the benefit of any third party, and only in a manner that complies with all laws that apply to you.” | 单机自用场景中“internal use”大概率可满足，但官方未确认本地第三方应用代理调用是否属于此范围。 |
| 禁止自动化提取 | “05. automatically or programmatically extracts data or Output;” | **需官方澄清**：OC Ferry 通过本地 API 程序化获取文本输出，是否落入该禁止项，官方未作场景化说明。本报告不自行解释为许可或禁止。 |
| 禁止规避限制 | “04. creates, maintains, or uses accounts in bulk, or creates, maintains, or uses multiple accounts to circumvent usage limits, access restrictions, billing obligations, promotions, suspensions, or any other restriction or policy applicable to the Services;” | 不得通过多账号绕过免费额度。 |
| 禁止转售/提供第三方 | “14. resells, sublicenses, or otherwise makes the Services, or any account, API key, credentials, or Credits, available to any third party, except as expressly approved by OpenCode in writing.” | OC Ferry 声明不出售访问权、不对外提供模型服务，方向上一致；仍需书面确认。 |
| 未明确覆盖 | 条款正文未找到针对“免费层聊天模型”“本地 Server API”“第三方本地应用”的专门条款。 | 相关规则集中在 Console 产品文档，见 1.3。 |
| 联系渠道 | “Email: help@anoma.ly” | 官方书面询问的首选渠道。 |

### 1.3 Console 免费模型规则（最关键的官方证据）

来源：https://opencode.ai/docs/console/models

> “OpenCode Console provides a list of models tested and verified by the OpenCode team. Sign in, add credits, and get an API key to use them with OpenCode or another coding agent.”

> “You can also access the models directly through the following API endpoints. **Free-tier chat models require OpenCode; use paid models or Go from other clients.**”

来源：https://opencode.ai/docs/console/harnesses

> “Console works with coding agents other than OpenCode. Point a harness at the Console gateway with an API key to use any paid or Go model, and usage is billed to your workspace like any other request.”

> “**Free-tier chat models are only available from within OpenCode. Other harnesses receive HTTP `403` for those models, even with a Console API key. Use paid models or a Go subscription.**”

该页的 harness 表格将 Claude Code、Codex、Hermes、OpenClaw、Pi、Raycast 列为可用付费/Go 模型的其他 harness，并明确免费层不适用。这与 OC Ferry 要新增的“独立 OpenCode Agent”直接相关。

### 1.4 免费模型清单与地区限制

来源：https://opencode.ai/docs/console/models#free-models

官方以“free on OpenCode for a limited time”（限时免费）描述各项模型，包括 DeepSeek V4.1 Flash Free、MiMo-V2.6-Flash Free、Nemotron 3.5 Lightning / Super VL Free、Big Pickle、Tidepool Alpha Free、Seaglass Alpha Free、Iceman Free、Beam Free、Flint 40B Free、Hy4 flash Free、Jev 1.13 Free。

其中 Beam Free 的官方原文包含地区排除：

> “It’s not available in Angola, Belarus, Cambodia, **China (including Hong Kong and Macau)**, Cuba, …”

**风险提示**：若目标用户位于中国境内，部分免费模型存在官方地区限制；该限制属于模型供应方条件，不因调用路径为本地 Server API 而自动消失。

来源：https://opencode.ai/docs/models#free-models

> “Free means an `opencode` or `opencode-go` model with no input price. These models disappear from the catalog and defaults; explicitly selecting one fails with `Model unavailable`. Signed out, the `opencode` provider is absent until you connect an OpenCode Console account or set `OPENCODE_API_KEY`, which restores its paid models.”

---

## 2. 本地 Server API 的官方技术依据

### 2.1 端点确实存在

| 项目 | 官方 OpenAPI 定义 |
|---|---|
| 路径 | `/api/experimental/generate/text` |
| 方法 | `POST` |
| operationId | `experimental.generate.text` |
| summary | `Generate text` |
| description | “Run one stateless model generation using the server's base configuration and return the assistant text. Uses the base configuration's default model when none is specified.” |
| 请求体 | `prompt`（string，必填）、`model`（Model.Ref，可选） |
| 响应 | `200 GenerateTextResponse`；`400`、`401`、`404`、`422`、`502`、`503` |
| security | `[]` |
| 文档整体描述 | “Experimental HttpApi surface for selected instance routes.”（info.version `0.0.1`） |

来源：https://opencode.ai/docs/api · https://opencode.ai/docs/openapi.json

### 2.2 官方源码佐证

`packages/protocol/src/groups/generate.ts` 中定义：

```ts
HttpApiEndpoint.post("generate.text", "/api/experimental/generate/text", textContract)
  .annotateMerge(OpenApi.annotations({
    identifier: "experimental.generate.text",
    summary: "Generate text",
    description: "Run one stateless model generation using the server's base configuration and return the assistant text. Uses the base configuration's default model when none is specified.",
  }))
```

来源：https://github.com/anomalyco/opencode/blob/dev/packages/protocol/src/groups/generate.ts

官方技能文档亦列出该端点：`packages/core/src/plugin/skill/opencode/api/generate.md`。来源：https://github.com/anomalyco/opencode/blob/dev/packages/core/src/plugin/skill/opencode/api/generate.md

### 2.3 官方对本地客户端/SDK的定位

来源：https://opencode.ai/docs/build/client

> “`@opencode/client` is the TypeScript client for the OpenCode HTTP API. Use it when your application connects to an OpenCode server over the network.”

官方示例使用 `baseUrl: "http://localhost:4096"`，并提供 `Service.ensure()` 管理本地后台服务。

来源：https://opencode.ai/docs/build/sdk

> “`@opencode/sdk` hosts OpenCode directly inside your application. Unlike the network client, it assembles the OpenCode server and routes API calls through its HTTP router in memory. It opens no HTTP listener and adds no network hop between the client and server.”

**审核结论**：官方文档确实支持“自己的应用连接本机 OpenCode Server”这一**技术形态**，也提供内存内 SDK 方案；但这两处文档**均未说明**该形态可以使用免费模型，也未豁免 Console 的外部客户端限制。技术可行性 ≠ 政策授权。

### 2.4 实验性风险

- 端点路径与 `experimental` 命名表明其接口稳定性不保证；官方 OpenAPI 总体标注为 Experimental。
- `security: []` 仅表示 OpenAPI 文档未声明安全方案，不能推断“无需认证”或“对外公开”；该操作仍列出 `401 UnauthorizedError`。
- 官方源码另保留已弃用别名 `POST /api/experimental/generate`，标注 `deprecated: true`。

---

## 3. Console Inference API 与本地 Server API 的规则区别

| 维度 | Console Inference API | 本地 OpenCode Server API | 插件内部生成接口 | 第三方应用经本地 Server API |
|---|---|---|---|---|
| 运行位置 | 云端 `https://opencode.ai/inference/...` | 用户本机（如 `http://localhost:4096`） | 本地 OpenCode 进程内 | 第三方本地应用 → 本机 OpenCode Server |
| 官方文档 | https://opencode.ai/docs/console/api · https://opencode.ai/docs/console/inference | https://opencode.ai/docs/api · https://opencode.ai/docs/build/client | https://opencode.ai/docs/build/plugins | 无专门官方文档 |
| 认证 | `Authorization: Bearer oc_sk_...`；权限不足返回 `403`，失效返回 `401` | 由本地服务配置决定；OpenAPI 声明 `security: []`，但响应含 `401` | 插件上下文 | 未确认 |
| 免费模型规则 | **明确禁止其他 harness 使用，返回 HTTP 403** | **官方未明确说明是否继承该限制** | 社区报告显示可能被拒绝（见 4.3） | **未确认** |
| 付费 / Go 模型 | 其他客户端可用 | 由服务端配置决定 | 由服务端配置决定 | 未确认 |
| 授权状态 | 付费/Go 有官方文档授权；免费层对其他客户端明确不授权 | 接口存在性已证实；免费模型调用权限未证实 | 未证实 | **未证实** |

**关键区分**：Console API 文档中“Requests outside a key’s permissions return HTTP `403`”指的是**API key 权限不足**，与 Harnesses 文档中“免费层模型对其他 harness 返回 HTTP `403`”是两种不同的 403 成因，不得混为一谈。（来源：https://opencode.ai/docs/console/api 与 https://opencode.ai/docs/console/harnesses）

---

## 4. 免费模型外部调用限制分析

### 4.1 已证实的官方规则

- 免费层聊天模型**只能从 OpenCode 内使用**；
- 其他 harness 即使持有 Console API key，调用免费层模型会收到 HTTP `403`；
- 付费模型或 Go 订阅可用于其他客户端；
- 免费模型为限时提供，且部分模型有地区限制；
- 条款禁止规避限额、批量账号、转售/向第三方提供 API key 或额度。

### 4.2 官方规则未覆盖的空白

以下问题在官方公开资料中**没有明确答案**：

1. “within OpenCode” 是否按**调用方身份**判定（只有 OpenCode 官方客户端发出的请求算），还是按**执行环境**判定（凡经本机 OpenCode Server 代理的请求都算）。
2. 第三方桌面应用调用本机 `POST /api/experimental/generate/text` 时，OpenCode Server 是否会在上游请求中标识自身为官方客户端；该标识是否被 Console/Zen 免费层接受。
3. 条款中 “automatically or programmatically extracts data or Output” 是否适用于本地 Agent 通过 API 获取文本输出。
4. 并发、自动化频率、响应转发、缓存与再分发的边界。

### 4.3 辅助性证据（非官方书面授权，不能单独作为结论依据）

- 官方仓库 issue #57163 的用户报告称：`ctx.generate.text` 使用 `opencode/*-free` 模型时立即返回 `Generate.UnavailableError: OpenCode's free tier can only be used from within OpenCode`。来源：https://github.com/anomalyco/opencode/issues/57163
- 官方仓库 issue #50366 的评论记录显示该错误由 OpenCode Zen 服务端返回（`Generation.FreeTierError`，HTTP 403），同时该错误在官方桌面端也曾因登录、权限、网络等原因误触发。来源：https://github.com/anomalyco/opencode/issues/50366
- 官方源码 `packages/core/src/session/model-request.ts` 在会话请求中发送 `x-opencode-client: app.name`、`x-opencode-session` 等头；这提示服务端可能依据客户端标识做判定，但**公开资料未给出判定规则的正式说明**。来源：https://github.com/anomalyco/opencode/blob/dev/packages/core/src/session/model-request.ts
- 官方仓库 issue #65744 的用户记录显示免费模型额度触发 `429 FreeUsageLimitError`；额度与频率属于产品运行机制，非本次政策授权结论。来源：https://github.com/anomalyco/opencode/issues/65744

**证据等级说明**：上述 issue 内容与 bot 回复仅作为技术现象旁证，不构成对 OC Ferry 的官方书面许可或否认。社区博客、个人经验、第三方文章均未采信为授权依据。

---

## 5. 必须向官方确认的六项问题

1. 用户能否通过自己电脑上运行的 OpenCode Server API，让本地 OC Ferry 调用 OpenCode 免费模型？
2. Console Inference API 的 HTTP 403 外部客户端限制，是否同样适用于本地 Server API？
3. `/api/experimental/generate/text` 是否允许被本地第三方应用调用？
4. 这种方式是否属于官方允许的个人本地集成？
5. 是否存在并发、自动化请求、响应转发或其他使用限制？
6. 是否有官方推荐的集成方案？

上述六项均已写入第 6 节正式询问信。**如官方答复未明确覆盖其中任何一项，该项继续保持“未确认”。**

---

## 6. 正式询问信（待用户审核，尚未发送）

> **状态：草稿 — 未发送。** 未经用户明确批准，WorkBuddy 不会发送邮件、提交工单或代表用户联系 OpenCode 官方。

### 6.1 英文正本（拟发送内容）

```
Subject: Policy clarification: local third-party desktop app calling OpenCode free models via local OpenCode Server API

To: OpenCode Support / Legal <help@anoma.ly>

Dear OpenCode Team,

We are writing to request a written clarification of OpenCode's policy before implementing a local integration in OC Ferry, an open-source desktop application. We will not proceed with real model calls or development until we receive an explicit answer.

Context:
- OC Ferry is a local desktop application running on the user's own computer.
- OpenCode runs locally on that same computer, under the same user's account.
- OC Ferry plans to send requests to the locally running OpenCode Server API, specifically POST /api/experimental/generate/text, and use the server's base configuration.
- The goal is to use the free models that OpenCode itself provides.
- We do not plan to sell API access, resell credits, or provide model service to the public. Usage would be for the local user's own internal purposes only.
- We are aware of the documentation stating that "Free-tier chat models are only available from within OpenCode" and that other harnesses receive HTTP 403 for those models, even with a Console API key. We are asking because our integration runs through a locally hosted OpenCode Server rather than calling the Console Inference API directly.

Questions:
1. May a user, through an OpenCode Server API running on their own computer, allow a local third-party application such as OC Ferry to call OpenCode's free models?
2. Does the HTTP 403 restriction on external clients of the Console Inference API also apply to the local OpenCode Server API?
3. Is POST /api/experimental/generate/text permitted to be called by a local third-party application?
4. Would this arrangement be considered an officially permitted personal local integration?
5. Are there any limits on concurrency, automated requests, response forwarding, caching, or redistribution?
6. Is there an officially recommended integration path for this use case?

Please answer each question explicitly. If any question is not covered by your answer, we will treat that item as unconfirmed. We would appreciate a written response that quotes the exact policy text and identifies the official document or URL it is based on, together with the date of the response.

Thank you for your time.

Best regards,
[User name / OC Ferry project]
[Date]
```

### 6.2 中文对照（仅供用户审核）

```
主题：政策澄清：本地第三方桌面应用通过本地 OpenCode Server API 调用 OpenCode 免费模型

收件人：OpenCode 支持 / 法务 <help@anoma.ly>

尊敬的 OpenCode 团队：

在开源桌面应用 OC Ferry 实施本地集成之前，我们希望取得一份书面政策澄清。在收到明确答复之前，我们不会进行真实模型调用或开发。

背景：
- OC Ferry 是运行在用户本人电脑上的本地桌面应用。
- OpenCode 在同一台电脑、同一用户账户下本地运行。
- OC Ferry 计划向本地运行的 OpenCode Server API 发起请求，具体为 POST /api/experimental/generate/text，并使用服务端的基础配置。
- 目标是调用 OpenCode 自身提供的免费模型。
- 我们不计划出售 API 访问权、转售额度或向公众提供模型服务；用途仅限本地用户自身内部使用。
- 我们已阅读官方文档中“免费层聊天模型仅可从 OpenCode 内使用”“其他 harness 即使持有 Console API key 也会收到 HTTP 403”的说明。之所以询问，是因为我们的集成经由本机 OpenCode Server，而非直接调用 Console Inference API。

问题：
1. 用户能否通过自己电脑上运行的 OpenCode Server API，让本地第三方应用（如 OC Ferry）调用 OpenCode 免费模型？
2. Console Inference API 的 HTTP 403 外部客户端限制，是否同样适用于本地 Server API？
3. /api/experimental/generate/text 是否允许被本地第三方应用调用？
4. 这种方式是否属于官方允许的个人本地集成？
5. 是否存在并发、自动化请求、响应转发、缓存或再分发方面的限制？
6. 是否有官方推荐的集成方案？

请逐项明确答复。若任何问题未被覆盖，我们将该项视为未确认。如能提供书面答复，并引用所依据的准确政策原文、官方文档链接及答复日期，我们将不胜感激。

谢谢。

此致
[用户名 / OC Ferry 项目]
[日期]
```

### 6.3 可用官方支持渠道

| 渠道 | 官方依据 | 适用性 |
|---|---|---|
| 邮件 `help@anoma.ly` | Terms of Use 与 Console models 页面均给出该地址 | **推荐**：可留下书面答复，便于存档与追溯 |
| Discord `https://discord.gg/opencode` | 官方 `CONTRIBUTING.md`： “ask support and how-to questions in the Discord community” | 适合技术澄清；需另行取得书面确认才可视为政策答复 |
| GitHub Issues `https://github.com/anomalyco/opencode/issues` | 官方 `CONTRIBUTING.md`：问题模板强制，空白 issue 不被接受，issues 用于 bug 报告与功能请求 | 不作为政策确认的首选渠道 |

来源：https://opencode.ai/legal/terms-of-service · https://opencode.ai/docs/console/models · https://github.com/anomalyco/opencode/blob/dev/CONTRIBUTING.md

---

## 7. 官方书面答复

**未取得。**

本次工作未发送任何邮件、未提交任何工单、未通过 Discord 或其他渠道联系 OpenCode 官方，亦未收到任何官方回复。所有官方材料均为公开网页、官方文档、官方仓库源码与 issue 页面。

---

## 8. 答复日期、来源及原文记录

| 项目 | 记录 |
|---|---|
| 答复日期 | 无 |
| 答复来源 | 无 |
| 答复原文 | 无 |
| 状态 | **尚未确认（Unconfirmed）** |

一旦取得书面答复，应在此处记录：收件日期、发件人身份与域名、完整原文、官方链接或工单编号，并逐项标注六个问题中为“已确认 / 已否认 / 未覆盖”。

---

## 9. 尚未解决的问题

| 编号 | 未解决问题 | 当前状态 |
|---|---|---|
| U1 | 本地第三方应用经本机 OpenCode Server API 调用免费模型是否获官方许可 | 未确认 |
| U2 | Console Inference API 的 403 外部客户端限制是否延伸至本地 Server API | 未确认 |
| U3 | `/api/experimental/generate/text` 是否允许本地第三方应用调用 | 未确认 |
| U4 | 该方式是否属于官方允许的个人本地集成 | 未确认 |
| U5 | 并发、自动化请求、响应转发、缓存与再分发限制 | 未确认 |
| U6 | 官方推荐的集成方案 | 未确认 |
| U7 | 条款 “automatically or programmatically extracts data or Output” 是否适用于本场景 | 未确认 |
| U8 | 服务端如何判定 “within OpenCode”，以及本地 Server 代理请求是否被接受 | 未确认 |
| U9 | 免费模型额度、限速、限时下线与地区限制在具体模型上的适用情况 | 未确认 |
| U10 | Hermes AI 与 OpenCode AI 的技术报告尚未在项目中找到，无法完成对其具体结论的逐条复核 | 待补充 |

---

## 10. WorkBuddy 独立审核意见

### 10.1 对技术结论的审核

1. **端点存在性：已证实。** 官方 OpenAPI 与官方源码双向印证，`POST /api/experimental/generate/text` 确为 OpenCode 当前协议的一部分。
2. **接口性质：实验性。** 文档总体标为 Experimental，路径含 `experimental`，`info.version` 为 `0.0.1`。不能将其当作稳定公共 API。
3. **认证表述：需谨慎。** `security: []` 不等于“无需认证”；该操作仍声明 `401` 响应。若后续进入实现阶段，必须以实际服务端配置为准——但本阶段不执行任何调用。
4. **“官方 SDK 支持本机连接”的含义：仅限技术形态。** `@opencode/client` 与 `@opencode/sdk` 证明官方支持“自己的程序使用 OpenCode”，但未授予免费模型使用权。将 SDK 文档解读为免费模型授权属于证据越界。
5. **免费层强制存在的迹象：有，但非正式政策。** 社区与官方 bot 记录显示服务端存在 `Generation.FreeTierError`（HTTP 403）与 `Generate.UnavailableError` 类拒绝；由于官方桌面端亦曾误触发，该错误不能作为判定某集成是否合规的唯一依据。

### 10.2 对政策证据的审核

1. **最高证据等级**：官方 Terms of Use、Console models、Console harnesses 页面。其结论是：免费层聊天模型对其他客户端不授权，返回 403。
2. **次高证据等级**：官方 OpenAPI、官方源码、官方 client/sdk 文档。其结论是：技术路径存在，但不涉及模型权益。
3. **辅助证据**：官方仓库 issue 与维护者/bot 评论。可用于理解运行现象，不构成对 OC Ferry 的书面许可。
4. **明确排除**：社区博客、个人推测、其他用户体验、第三方转载，均不作为授权依据。
5. **审核结论**：当前证据支持“免费模型外部调用存在明确限制”，但**不支持**“本地 Server API 调用已获授权”，也**不支持**“本地 Server API 一定被禁止”。因此唯一严谨状态是“尚未确认”。

### 10.3 对其他 Agent 报告的审核状态

项目当前未发现 Hermes AI 与 OpenCode AI 就本轮任务提交的技术报告（仅有早前阶段的 `P0.5-Hermes-Compatibility-Report.md` 等文件）。因此本次独立审核只覆盖官方政策与技术证据；待两份报告提交后，应按本报告第 10.2 节的证据等级标准逐条复核，特别检查：

- 是否把“接口存在”写成“官方允许”；
- 是否把社区/经验写成官方证据；
- 是否遗漏 Console 403 与本地 Server API 的区别；
- 是否标注了来源、日期与完成状态；
- 是否把未确认事项误写成已验证。

---

## 11. 当前能否进入真实调用测试的判断

**不能。**

依据：

1. 官方政策对 OC Ferry 拟采用的具体路径未作明确确认（U1–U8 均未解决）；
2. 官方已明确“免费层聊天模型仅限 OpenCode 内使用，其他 harness 返回 403”，而本地第三方应用是否属于“OpenCode 内”尚无官方解释；
3. 条款中自动化/程序化提取输出的禁止项尚未获得场景化澄清；
4. 本次未取得任何官方书面答复。

**明确表述：官方政策尚未确认，不建议进入真实模型调用测试。** 本阶段仅允许只读研究、证据整理与报告编写。T0、T1、T2 测试、源码修改、配置修改、依赖安装与服务启动均不得执行。

---

## 12. 下一步建议

1. **用户审核询问信**：确认第 6 节英文正本中的描述是否准确反映 OC Ferry 的实际使用方式，尤其是“本地桌面应用、单机自用、不出售访问权、不对外提供模型服务”的陈述。
2. **由用户决定发送渠道与发送人**：首选 `help@anoma.ly` 以取得可归档的书面答复；如使用 Discord，需再要求官方以邮件或其他可留存形式确认政策。
3. **未经明确批准不代为联系**：WorkBuddy 不发送邮件、不提交工单、不加入任何对话。
4. **收到答复后更新本报告**：在第七、八节记录答复原文、日期、来源，并逐项更新 U1–U6 的状态；任何未明确覆盖的问题继续保持未确认。
5. **如官方答复为否定或含糊**：不进入真实调用测试；可另行评估付费模型、Go 订阅或自备 provider 等合规路径，但需用户另行授权并扩展任务范围。
6. **待 Hermes AI 与 OpenCode AI 报告提交后**：按第 10.3 节标准完成独立审核，并更新 U10。
7. **最终决策权属于用户**：只有在官方政策得到足够明确的确认且用户单独批准后，方可讨论 T0/T1 测试；T2 真实模型调用、源码修改与正式开发必须再次获得用户单独批准。

---

## 附：本次工作未执行事项声明

本次工作**未**执行以下任何操作：修改 OC Ferry 源码、修改 OpenCode 配置、修改模型设置、安装依赖、启动额外服务、执行真实模型调用、进行 T0/T1/T2 测试、接入 Hermes / WorkBuddy / OpenClaw 的其他模型资源、扩展为通用多 Agent 管理平台、开始 OpenCode Agent 开发、发送邮件或提交工单、伪造官方答复。
