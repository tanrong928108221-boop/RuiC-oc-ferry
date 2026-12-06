import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  renderConfig, hermesProvider, hermesModelEntry, syncHermesProvider,
  locateHermesHome, hermesConfigFile, hermesAttachment, ensureKeyEnv, PROVIDER_ID, KEY_ENV,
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

test('hermesAttachment：配置文件在不在要如实反映', async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ferry-hermes-att-'));
  const before = await hermesAttachment(home);
  assert.equal(before.present, false);
  assert.equal(before.keyEnv, KEY_ENV);
  assert.equal(before.configFile, path.join(home, 'config.yaml'));
  await fs.writeFile(path.join(home, 'config.yaml'), 'providers: {}\n');
  assert.equal((await hermesAttachment(home)).present, true);
  await fs.rm(home, { recursive: true, force: true });
});

test('ensureKeyEnv：Windows 用 setx 写用户级变量，已一致不重复写', async () => {
  const calls = [];
  const run = async (file, args) => { calls.push([file, ...args]); };
  // 非 Windows 不动用户的 shell 配置
  assert.deepEqual(await ensureKeyEnv('k-linux', { env: {}, platform: 'linux', run }), { changed: false, reason: 'unsupported-platform' });
  assert.equal(calls.length, 0);
  // 环境里已经是这个值：不必再写
  assert.deepEqual(await ensureKeyEnv('k-same', { env: { [KEY_ENV]: 'k-same' }, platform: 'win32', run }), { changed: false });
  assert.equal(calls.length, 0);
  // 正常写入：参数顺序必须是 变量名 在前、值在后
  assert.deepEqual(await ensureKeyEnv('k-new', { env: {}, platform: 'win32', run }), { changed: true });
  assert.deepEqual(calls[0], ['setx.exe', KEY_ENV, 'k-new']);
  // 空口令不写
  assert.deepEqual(await ensureKeyEnv('', { env: {}, platform: 'win32', run }), { changed: false, reason: 'no-key' });
  assert.equal(calls.length, 1);
});
