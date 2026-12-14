# 官方询问信草稿（待用户审核，尚未发送）

- **状态**：DRAFT / 未发送
- **用途**：向 OpenCode 官方确认 OC Ferry 通过本地 OpenCode Server API 调用免费模型是否获许可
- **建议渠道**：`help@anoma.ly`（Terms of Use 与 Console 文档给出的官方邮箱）
- **发送规则**：须经用户逐字审核并明确批准；未经批准，WorkBuddy 不发送邮件、不提交工单、不代表用户联系官方

---

## 英文正本（拟发送内容）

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

---

## 中文对照（仅供用户审核，不发送）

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

---

## 审核要点（请用户确认）

1. 描述是否与 OC Ferry 实际运行方式一致：本地桌面应用、OpenCode 本机同账户运行、不对外提供模型服务。
2. 是否需要在“Context”中补充具体版本号或用途示例（当前未写，避免引入未经确认的细节）。
3. 是否同意以邮件为首选渠道；如选择 Discord 或 GitHub Issues，请明确指定。
4. 是否由用户本人发送，或明确授权 WorkBuddy 代为发送（当前未授权）。

---

## 官方支持渠道依据

- `help@anoma.ly`：https://opencode.ai/legal/terms-of-service · https://opencode.ai/docs/console/models
- Discord `https://discord.gg/opencode`：官方 `CONTRIBUTING.md` 指明“support and how-to questions”在 Discord 提出
- GitHub Issues：官方 `CONTRIBUTING.md` 指明用于 bug 报告与功能请求，需使用模板，空白 issue 不被接受
