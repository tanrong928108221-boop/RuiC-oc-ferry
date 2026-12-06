import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { parseDocument, isMap } from 'yaml';
import { atomicWrite, pruneBackups } from './sync.js';

// Hermes 的配置是一整份 YAML：providers 下按 provider id 挂条目，
// 模型是「id → 选项」的映射而不是数组，所以合并时要按 id 精确读写。
//
// 密钥必须内联写进 api_key。这是实测结论（2026-12-07，Hermes 0.23.5）：
//   - 只写 key_env：Hermes 会发 "Bearer no-key-required"，被 OC Ferry 判 401；
//   - 写 key_cmd：命令取不到可执行文件，直接 exit 1；
//   - 写 api_key：请求头带的是真实口令，全链路打通。
// 明文写入口令与另外两个目标的做法一致（WorkBuddy 写 models.json 的 apiKey、
// DSH 写 Authorization 头），且该口令只对本机 127.0.0.1 转发口有效。
export const PROVIDER_ID = 'oc-ferry';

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

export function hermesProvider(models, endpoint, apiKey) {
  const catalog = {};
  // 用上游 id（opencode/beam-free）而不是客户端显示名（OC · Beam Free）：
  // 显示名是给人看的，Hermes 按 id 精确匹配，一旦改名模型就会「找不到」。
  for (const model of models) catalog[model.id] = hermesModelEntry(model);
  const provider = {
    name: 'OC Ferry',
    api: endpoint.replace(/\/+$/, ''),
    // OC Ferry 对外是 OpenAI chat completions 形状；Hermes 默认按 responses 走会不通。
    transport: 'chat_completions',
    api_key: apiKey,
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

// 界面要用的附件信息：配置在哪、在不在。
// 对应 DSH 的 dshAttachment，但 Hermes 只有一份 config.yaml，没有 profile 列表。
export async function hermesAttachment(home = locateHermesHome()) {
  const configFile = hermesConfigFile(home);
  const present = await fs.stat(configFile).then(stat => stat.isFile(), () => false);
  return { home, configFile, present };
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
  // 保留原文的换行风格。Windows 上的 config.yaml 基本都是 CRLF，而 yaml 库
  // 一律输出 LF：不还原的话，第一次写入会把整份文件标成「全文改动」，
  // 撤除时也回不到逐字符一致，用户会以为配置被动过。
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const document = parseDocument(source, { keepSourceTokens: true });
  if (document.errors.length) throw new Error(`Hermes 配置不是可解析的 YAML：${document.errors[0].message}`);
  const root = ensureMap(document, null);
  const providers = ensureMap(document, root, 'providers');
  if (provider === null) {
    if (!providers.has(PROVIDER_ID)) return withEol(document.toString({ lineWidth: 0 }), eol);
    providers.delete(PROVIDER_ID);
    // 摘完变空的容器顺手收掉，避免留下一句空的 providers: 让人以为配置坏了。
    if (providers.items.length === 0) root.delete('providers');
  } else {
    providers.set(PROVIDER_ID, provider);
  }
  // 不按 80 列折行：路径与 URL 被折成两行虽然 YAML 解析等价，
  // 但人看一眼会以为配置坏了，也容易被别的工具按行处理坏。
  return withEol(document.toString({ lineWidth: 0 }), eol);
}

function withEol(output, eol) {
  return eol === '\n' ? output : output.replace(/\r?\n/g, eol);
}

export function providerSummary(provider) {
  return provider?.models ? Object.keys(provider.models).length : 0;
}

// 写入 Hermes 的 config.yaml。models 为空 = 收摊，只摘自己的条目。
// 与 WorkBuddy 的 syncModels、DSH 的 syncDshProvider 保持同一套规矩：
// 内容相同不写、写前备份、写入期间文件被别人改过就放弃重来、原子替换。
export async function syncHermesProvider(file, models, endpoint, apiKey, { allowEmpty = false } = {}) {
  if (!models.length && !allowEmpty) throw new Error('Empty model discovery; existing Hermes configuration preserved');
  const provider = models.length ? hermesProvider(models, endpoint, apiKey) : null;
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
