# Hermes 写入目标 — 代码审查包

**用途：** 交给第三方 AI 或人工审查。本文自包含，不需要额外上下文。
**日期：** 2026-12-06
**项目：** OC Ferry（Electron + Node.js 桌面应用）
**本次改动性质：** 纯新增文件，**未修改任何现有源码**。

---

## 1. 这个功能要解决什么

OC Ferry 的作用是把 OpenCode 的免费模型包装成本机 OpenAI 兼容接口，然后把模型清单**自动写入**用户所用的 AI 客户端配置里。目前已支持两个写入目标：

| 目标 | 配置文件 | 格式 |
|---|---|---|
| WorkBuddy | `models.json` | JSON |
| DSH | `~/.dsh/profiles/*/cordis.patch.yml` | YAML |

本次要新增第三个目标：**Hermes**（Hermes Agent v0.23.3+），配置文件为 `config.yaml`。

**注意：** 此前已有一份 `P0.5` 兼容性报告证明 Hermes 能直接使用 OC Ferry 的 API（普通对话、Streaming、Tool Calling 全部 PASS），**不需要协议适配层**。所以本功能的本质不是"让 Hermes 能连"，而是"让用户点一下按钮就把配置写好，并避开已知的两个坑"。

---

## 2. 关键约束（从真实配置实测得到，非推测）

证据来源：本机真实文件 `%LOCALAPPDATA%\hermes\config.yaml`（267 行），只读检查，未修改。

| 事实 | 说明 | 证据强度 |
|---|---|---|
| `providers` 是**映射** | 按 provider id 挂条目，如 `providers.opencode-console` | 真实配置 |
| `models` 是**映射**，不是数组 | 形如 `models: { "<model-id>": { context_length: N } }`，无选项时为 `{}` | 真实配置 |
| 基础地址字段名为 **`api`** | 4 个真实条目中 3 个用 `api:`，1 个用 `base_url:` | 真实配置 |
| **配置中不含明文密钥** | 只写引用：`key_env:`（环境变量名）或 `key_cmd:`（取密钥的命令） | 真实配置 |
| `context_length` 是有效字段 | `providers.<name>.models.<model>.context_length` 与 `model.context_length` 均被 Hermes 源码读取 | P0.5 报告（源码级） |
| OC Ferry 的 `/v1/models` 不带 `context_length` | 导致 Hermes 回退到默认值 `256000` | P0.5 实测 + 源码 |
| `/v1/models` 返回的是显示名（`OC · Beam Free`） | 上游 id（`opencode/beam-free`）更稳定，按 id 匹配 | P0.5 报告 |

**由此得到三个设计决策：**
1. 写入 `providers.oc-ferry`（映射的固定键），便于幂等合并与摘除。
2. `models` 的键用**上游 id**，不用显示名。
3. 显式写 `context_length`，且探测不到时**留空不写**（写一个猜的数值比不写更危险）。

---

## 3. 交付文件

| 文件 | 行数 | 性质 |
|---|---|---|
| `src/hermes-config.js` | 128 | 新增 |
| `test/hermes-config.test.js` | 约 140 | 新增 |

**未修改**：`src/main.js`、`src/sync.js`、`src/dsh-config.js`、`desktop/*`、`package.json` 及任何配置文件。

---

## 4. 完整源码 A：`src/hermes-config.js`

```js
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { parseDocument, isMap } from 'yaml';
import { atomicWrite, pruneBackups } from './sync.js';

// Hermes 的配置是一整份 YAML：providers 下按 provider id 挂条目，
// 模型是「id → 选项」的映射而不是数组，所以合并时要按 id 精确读写。
//
// 有一条与 WorkBuddy / DSH 都不同的硬约束：Hermes 的配置里从不出现明文口令，
// 只写「怎么拿到口令」——key_env 指向环境变量名，key_cmd 指向取口令的命令。
// 因此这里写入的是引用而不是密钥本身，密钥仍只保存在 OC Ferry 自己的 api-key 文件里。
export const PROVIDER_ID = 'oc-ferry';
export const KEY_ENV = 'OC_FERRY_API_KEY';

const positive = value => (Number.isInteger(value) && value > 0 ? value : null);

// 上下文长度写不写、写多少，是这个功能真正的价值点：
// P0.5 实测发现 OC Ferry 的 /v1/models 不带 context_length，Hermes 无法自动识别，
// 会退回它自己的默认值 256000——对 1048576 的模型是浪费，对更小的模型则是超限。
// 探测到的 context 就是模型真实窗口，直接写进去；探测不到就留空让 Hermes 自己判断，
// 因为写一个猜的数值比不写更危险。
export function hermesModelEntry(model) {
  const contextLength = positive(model.context) ?? positive(model.input);
  return contextLength ? { context_length: contextLength } : {};
}

export function hermesProvider(models, endpoint, keyEnv = KEY_ENV) {
  const catalog = {};
  // 用上游 id（opencode/beam-free）而不是客户端显示名（OC · Beam Free）：
  // 显示名是给人看的，Hermes 按 id 精确匹配，一旦改名模型就会「找不到」。
  for (const model of models) catalog[model.id] = hermesModelEntry(model);
  const provider = {
    name: 'OC Ferry',
    api: endpoint.replace(/\/+$/, ''),
    // OC Ferry 对外是 OpenAI chat completions 形状；Hermes 默认按 responses 走会不通。
    transport: 'chat_completions',
    key_env: keyEnv,
    // 关掉自动发现：OC Ferry 的 /v1/models 不带上下文元数据，
    // 让 Hermes 自己去拉只会拿到一份没有 context_length 的清单，把上面写好的值覆盖掉。
    discover_models: false,
    models: catalog,
  };
  if (models.length) provider.default_model = models[0].id;
  return provider;
}

export function locateHermesHome({ env = process.env, home = os.homedir(), platform = process.platform } = {}) {
  const configured = env.HERMES_HOME?.trim();
  if (configured) return path.resolve(configured);
  // Windows 的 %LOCALAPPDATA%\hermes 是实测位置。
  // macOS / Linux 的默认目录本项目未验证过，只按惯例给一个值，真实路径请用 HERMES_HOME 覆盖。
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'hermes');
  return path.join(home, '.hermes');
}

export function hermesConfigFile(home = locateHermesHome()) {
  return path.join(home, 'config.yaml');
}

// 取（必要时创建）一个块状映射节点。父节点为空表示文档根。
function ensureMap(document, parent, key) {
  if (!parent) {
    if (isMap(document.contents)) return document.contents;
    const node = document.createNode({}, { flow: false });
    document.contents = node;
    return node;
  }
  const existing = parent.get(key);
  if (isMap(existing)) return existing;
  const node = document.createNode({}, { flow: false });
  parent.set(key, node);
  return node;
}

// 纯文本进、纯文本出：用 yaml 的文档模型解析，保留用户原有注释与排版顺序。
// provider 为 null 表示「摘掉自己的条目」，只删 oc-ferry 这一个键，
// 用户其它 provider（包括他们自己的 opencode-console）一律原样保留。
export function renderConfig(text, provider) {
  const source = text?.trim() ? text : '';
  const document = parseDocument(source, { keepSourceTokens: true });
  if (document.errors.length) throw new Error(`Hermes 配置不是可解析的 YAML：${document.errors[0].message}`);
  const root = ensureMap(document, null);
  const providers = ensureMap(document, root, 'providers');
  if (provider === null) {
    if (!providers.has(PROVIDER_ID)) return document.toString({ lineWidth: 0 });
    providers.delete(PROVIDER_ID);
    // 摘完变空的容器顺手收掉，避免留下一句空的 providers: 让人以为配置坏了。
    if (providers.items.length === 0) root.delete('providers');
  } else {
    providers.set(PROVIDER_ID, provider);
  }
  // 不按 80 列折行：路径与 URL 被折成两行虽然 YAML 解析等价，
  // 但人看一眼会以为配置坏了，也容易被别的工具按行处理坏。
  return document.toString({ lineWidth: 0 });
}

export function providerSummary(provider) {
  return provider?.models ? Object.keys(provider.models).length : 0;
}

// 写入 Hermes 的 config.yaml。models 为空 = 收摊，只摘自己的条目。
// 与 WorkBuddy 的 syncModels、DSH 的 syncDshProvider 保持同一套规矩：
// 内容相同不写、写前备份、写入期间文件被别人改过就放弃重来、原子替换。
export async function syncHermesProvider(file, models, endpoint, keyEnv, { allowEmpty = false } = {}) {
  if (!models.length && !allowEmpty) throw new Error('Empty model discovery; existing Hermes configuration preserved');
  const provider = models.length ? hermesProvider(models, endpoint, keyEnv) : null;
  const old = await fs.readFile(file, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (old === null && provider === null) return { changed: false, count: 0, target: 'hermes' };
  const next = renderConfig(old ?? '', provider);
  if (next === (old ?? '')) return { changed: false, count: providerSummary(provider), target: 'hermes' };
  const current = await fs.readFile(file, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (current !== old) throw new Error('Hermes 配置在写入过程中被修改，请重试');
  let backup;
  if (old !== null) {
    backup = `${file}.oc-ferry-${Date.now()}.bak`;
    await fs.writeFile(backup, old, { mode: 0o600, flag: 'wx' });
    await pruneBackups(file);
  }
  await atomicWrite(file, next);
  return { changed: true, count: providerSummary(provider), backup, target: 'hermes' };
}
```

**依赖的既有模块：**

- `src/sync.js` 导出 `atomicWrite(file, text)`（临时文件 + 重试替换 + 清理）与 `pruneBackups(file, keep=5)`（只保留最近 5 份 `.oc-ferry-<时间戳>.bak`）。
- 第三方依赖 `yaml`（项目已有，`^2.9.1`）。

---

## 5. 完整源码 B：`test/hermes-config.test.js`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  renderConfig, hermesProvider, hermesModelEntry, syncHermesProvider,
  locateHermesHome, hermesConfigFile, PROVIDER_ID, KEY_ENV,
} from '../src/hermes-config.js';

// 取自本机真实 Hermes config.yaml 的形状：providers 是映射，models 也是映射，
// 口令只以 key_env 引用形式出现。注释也要能保留。
const CONFIG = `# 用户自己的注释保留
model:
  default: gemini-3.1-flash-lite-preview
  provider: gemini
providers:
  opencode-console:
    name: OpenCode Console
    api: https://opencode.ai/inference/openai/v1
    transport: codex_responses
    key_env: HERMES_OPENCODE_CONSOLE_API_KEY
    default_model: big-pickle
    models:
      big-pickle:
        context_length: 200000
      hy4-flash-free:
        context_length: 1048576
  groq-hermes-main:
    name: Groq-Hermes-Main
    api: https://api.groq.com/openai/v1
    key_env: HERMES_CUSTOM_API_GROQ_COM_OPENAI_V1_EF796606_API_KEY
    models:
      openai/gpt-oss-120b: {}
    default_model: openai/gpt-oss-120b
    transport: chat_completions
`;

const FREE = [
  { id: 'opencode/beam-free', name: 'Beam Free', images: true, context: 1048576, output: 524288, chatOnly: false },
  { id: 'big-pickle', name: 'Big Pickle', context: 200000, output: 32000 },
];

test('写入 provider：只新增自己的块，其他 provider 与注释原样保留', () => {
  const text = renderConfig(CONFIG, hermesProvider(FREE, 'http://127.0.0.1:41980/v1', 'OC_FERRY_API_KEY'));
  assert.match(text, /# 用户自己的注释保留/);
  assert.match(text, /opencode-console:/);
  assert.match(text, /groq-hermes-main:/);
  assert.match(text, /oc-ferry:/);
  // 基础地址字段是 api，不是 base_url——Hermes 的 providers 条目用 api。
  assert.match(text, /api: http:\/\/127\.0\.0\.1:41980\/v1/);
  assert.doesNotMatch(text, /base_url: http:\/\/127\.0\.0\.1:41980/);
  // 口令只以引用形式出现，配置里不能有明文。
  assert.match(text, /key_env: OC_FERRY_API_KEY/);
  assert.equal(text.includes('Bearer'), false);
});

test('摘除 provider 后回到原文（内容级）', () => {
  const added = renderConfig(CONFIG, hermesProvider(FREE, 'http://127.0.0.1:41980/v1'));
  const removed = renderConfig(added, null);
  assert.equal(removed, CONFIG);
});

test('model 条目：有 context 才写 context_length，没有就留空对象', () => {
  assert.deepEqual(hermesModelEntry({ id: 'a', context: 1048576 }), { context_length: 1048576 });
  // 只有 input 时退而用 input
  assert.deepEqual(hermesModelEntry({ id: 'b', input: 262144 }), { context_length: 262144 });
  // 两个都没有：不写，让 Hermes 自己判断，绝不猜一个数值
  assert.deepEqual(hermesModelEntry({ id: 'c' }), {});
  // 非法值（0、负数、非整数）一律当作没有
  assert.deepEqual(hermesModelEntry({ id: 'd', context: 0 }), {});
  assert.deepEqual(hermesModelEntry({ id: 'e', context: -1 }), {});
  assert.deepEqual(hermesModelEntry({ id: 'f', context: '1048576' }), {});
});

test('provider 块结构正确：transport、default_model、模型 id 用上游 id', () => {
  const provider = hermesProvider(FREE, 'http://127.0.0.1:41980/v1/');
  assert.equal(provider.api, 'http://127.0.0.1:41980/v1');
  assert.equal(provider.transport, 'chat_completions');
  assert.equal(provider.discover_models, false);
  assert.equal(provider.default_model, 'opencode/beam-free');
  // 显示名不能进 models 的键：Hermes 按 id 精确匹配。
  assert.deepEqual(Object.keys(provider.models), ['opencode/beam-free', 'big-pickle']);
  assert.equal(provider.models['opencode/beam-free'].context_length, 1048576);
  // 空清单时不写 default_model（会指向一个不存在的模型）
  assert.equal(hermesProvider([], 'http://x').default_model, undefined);
});

test('从空配置起步也能建出结构', () => {
  const text = renderConfig('', hermesProvider(FREE, 'http://127.0.0.1:41980/v1'));
  assert.match(text, /providers:/);
  assert.match(text, /oc-ferry:/);
  assert.match(text, /opencode\/beam-free:/);
  assert.equal(renderConfig(text, null).includes(PROVIDER_ID), false);
});

test('无法解析的配置直接报错而不是覆盖', () => {
  assert.throws(() => renderConfig('providers: [unclosed', hermesProvider(FREE, 'http://x')), /YAML/);
});

test('syncHermesProvider：写入、幂等、备份、退出清理', async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ferry-hermes-'));
  const file = path.join(home, 'config.yaml');
  await fs.writeFile(file, CONFIG);

  const first = await syncHermesProvider(file, FREE, 'http://127.0.0.1:41980/v1', KEY_ENV);
  assert.equal(first.changed, true);
  assert.equal(first.count, 2);
  assert.equal(first.target, 'hermes');
  const written = await fs.readFile(file, 'utf8');
  assert.match(written, /oc-ferry:/);
  assert.match(written, /key_env: OC_FERRY_API_KEY/);
  const backups = (await fs.readdir(home)).filter(name => name.includes('.oc-ferry-') && name.endsWith('.bak'));
  assert.equal(backups.length, 1);

  // 同样的内容再写一次：不产生改动，也不产生新备份
  const second = await syncHermesProvider(file, FREE, 'http://127.0.0.1:41980/v1', KEY_ENV);
  assert.equal(second.changed, false);
  const backups2 = (await fs.readdir(home)).filter(name => name.includes('.oc-ferry-') && name.endsWith('.bak'));
  assert.equal(backups2.length, 1);

  // 收摊：只摘自己的条目，回到用户原样
  const cleaned = await syncHermesProvider(file, [], 'http://127.0.0.1:41980/v1', KEY_ENV, { allowEmpty: true });
  assert.equal(cleaned.changed, true);
  const final = await fs.readFile(file, 'utf8');
  assert.equal(final, CONFIG);
  assert.equal(final.includes(PROVIDER_ID), false);
  await fs.rm(home, { recursive: true, force: true });
});

test('syncHermesProvider：空清单且未允许时不写，保留现有配置', async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ferry-hermes-guard-'));
  const file = path.join(home, 'config.yaml');
  await fs.writeFile(file, CONFIG);
  await assert.rejects(() => syncHermesProvider(file, [], 'http://x', KEY_ENV), /Empty model discovery/);
  assert.equal(await fs.readFile(file, 'utf8'), CONFIG);
  await fs.rm(home, { recursive: true, force: true });
});

test('locateHermesHome：HERMES_HOME 优先，Windows 默认取 LOCALAPPDATA', () => {
  const fromEnv = locateHermesHome({ env: { HERMES_HOME: path.join(os.tmpdir(), 'h') }, home: '/home/u', platform: 'linux' });
  assert.equal(fromEnv, path.resolve(path.join(os.tmpdir(), 'h')));

  const win = locateHermesHome({ env: { LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' }, home: '/home/u', platform: 'win32' });
  assert.match(win, /AppData\\Local|AppData\/Local/);
  assert.equal(win.endsWith('hermes'), true);
  assert.equal(hermesConfigFile(win).endsWith('config.yaml'), true);
});
```

---

## 6. 测试结果（实测）

| 范围 | 结果 |
|---|---|
| `node --test test/hermes-config.test.js` | **9 通过 / 0 失败** |
| `npm test`（完整套件） | **101 个**：100 通过、0 失败、**1 cancelled** |
| 改动前基线 | 92 个（与 README 声称的 "92 tests" 一致） |

> 那 1 个 cancelled 是**改动前就存在**的问题（`test/server.test.js` 的「请求体超过 8 MB 直接拒绝」），与本次改动无关，单独运行该文件同样复现。

### 生成结果样例

```yaml
providers:
  oc-ferry:
    name: OC Ferry
    api: http://127.0.0.1:41980/v1
    transport: chat_completions
    key_env: OC_FERRY_API_KEY
    discover_models: false
    models:
      opencode/beam-free:
        context_length: 1048576
      hy4-flash-free:
        context_length: 1048576
      big-pickle:
        context_length: 200000
    default_model: opencode/beam-free
```

---

## 7. 本次明确未做的事

1. **未接入主流程**：`src/main.js` 的 target 枚举、分发逻辑、校验都还没加 `hermes`。
2. **未改 UI**：`desktop/index.html` 的目标切换仍是两个选项。
3. **未解决密钥传递**：只写了 `key_env: OC_FERRY_API_KEY` 这个引用，但**没有任何代码去创建这个环境变量**。也就是说当前状态下，写进配置后 Hermes 仍拿不到密钥。这是已知的未完成项，需要产品决策（见第 9 节）。
4. **未修改任何既有文件**。

---

## 8. 建议审查重点

请重点检查以下几处，这些是我自己判断风险最高的地方：

1. **`ensureMap` 的正确性。** 用 `yaml` 库的 `createNode({}, { flow: false })` 再 `parent.set(key, node)` 是否真的产生块状映射；`document.contents = node` 直接赋值根节点是否合法。注意：`YAMLMap.set()` 的返回值实测是 `undefined`，不能链式使用。
2. **合并/摘除的幂等性与可逆性。** 测试里断言「摘除后与原文逐字符相等」，请判断这是否只是测试夹具的巧合，还是真实场景（用户配置含注释、锚点、多行字符串、flow 风格序列）下也能成立。
3. **`renderConfig` 的边界。** 空文件、只有注释、`providers` 存在但不是映射（如 `providers: []` 或 `providers: null`）、根节点不是映射（如整个文件是一个序列）时的行为是否安全。
4. **并发与数据安全。** `syncHermesProvider` 的"读—比对—再读—写"窗口是否足够；备份命名用 `Date.now()` 在同一毫秒内多次写入是否会撞名（`flag: 'wx'` 会抛错）。
5. **`locateHermesHome` 的跨平台假设。** macOS/Linux 默认路径是猜的，是否有更好的处理方式（例如探测失败时明确报错而不是写到错误位置）。
6. **测试是否只覆盖了成功路径。** 特别是：写权限不足、目标文件是只读、YAML 含锚点/别名、`providers` 类型异常等失败路径是否有覆盖。

---

## 9. 已知开放问题（需产品决策，非代码缺陷）

**Hermes 的配置里不允许出现明文密钥**，只接受 `key_env`（环境变量名）或 `key_cmd`（取密钥的命令）。而 OC Ferry 的密钥是首次运行随机生成的 64 字符串，保存在自己的 `api-key` 文件里。

因此"一键写入"之后还差一步：让 `OC_FERRY_API_KEY` 这个环境变量有值。两个候选方案：

| 方案 | 做法 | 主要风险 |
|---|---|---|
| A | 写入时用 `setx` 设置用户级环境变量 | 密钥在系统环境中多存一份；已打开的终端需重启才生效 |
| B | 写 `key_cmd` 指向 OC Ferry 生成的小脚本，运行时读 `api-key` 文件 | 真正一键、密钥不落第二份；但 Windows 路径含中文与空格，命令引号转义脆弱 |

---

## 10. 附：本项目既有的两个缺陷（**不在本次改动范围内**，仅提供上下文）

1. **8 MB 限制未真正兑现。** `src/server.js:16` 在读完请求体之前 `throw`，Node 会直接断开连接，客户端收不到 413 而是连接重置。对应测试长期处于 `cancelled` 状态，而 `node --test` 对 cancelled 仍退出码 0，所以这个洞一直没被发现。
2. **`src/dsh-config.js:104` 有崩溃分支。** `config.set('providers', {})` 的返回值实测为 `undefined`，当某个 `llm-pi-ai` 条目存在但 `config` 里没有 `providers` 键时，下一行 `providers.set(...)` 会抛 `TypeError`。现有测试夹具始终带 `providers`，未覆盖此路径。

> 本次新增的 `hermes-config.js` 未采用上述写法，用的是先 `createNode` 再 `set` 的正确形式。
