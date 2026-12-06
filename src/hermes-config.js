import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseDocument, isMap } from 'yaml';
import { atomicWrite, pruneBackups } from './sync.js';

const runFile = promisify(execFile);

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

// 界面要用的附件信息：配置在哪、在不在、口令走哪个变量名。
// 对应 DSH 的 dshAttachment，但 Hermes 只有一份 config.yaml，没有 profile 列表。
export async function hermesAttachment(home = locateHermesHome()) {
  const configFile = hermesConfigFile(home);
  const present = await fs.stat(configFile).then(stat => stat.isFile(), () => false);
  return { home, configFile, present, keyEnv: KEY_ENV };
}

// Hermes 的配置里只写口令的引用（key_env），不写口令本身。所以把配置写对之后
// 还得让那个环境变量真的有值，否则配置看着正确、请求却仍然 401。
// Windows 上走 setx（用户级，不需要管理员）——这也是 Hermes 自己的 CLI 存口令的方式；
// 其它平台不动用户的 shell 配置：那属于侵入性更强的操作，不该由这个应用擅自做。
let syncedKey = null;
export async function ensureKeyEnv(key, { env = process.env, platform = process.platform, run = runFile } = {}) {
  if (!key) return { changed: false, reason: 'no-key' };
  if (env[KEY_ENV] === key || syncedKey === key) return { changed: false };
  if (platform !== 'win32') return { changed: false, reason: 'unsupported-platform' };
  await run('setx.exe', [KEY_ENV, key], { windowsHide: true });
  syncedKey = key;
  return { changed: true };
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
