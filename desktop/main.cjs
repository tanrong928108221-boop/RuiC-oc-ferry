const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, dialog } = require('electron');
const { fork, execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { activityText } = require('./activity.cjs');

// Electron 只管窗口、托盘和后台服务的生命周期；真正的逻辑全在 fork 出来的
// src/main.js 里，这样同一个核心既能被桌面端驱动，也能 `npm start` 单跑。
app.setName('OC Ferry');
app.setAppUserModelId('local.ruic.oc-ferry');
let window, tray, service, timer, log, quitting = false, mayQuit = false, actionBusy = false, restarting = false, sessionEnding = false, startingService = false;
let shutdownState = 'idle', currentRequestId = null, lastSeq = 0, legacyFallbackSent = false, settled = false, shutdownResult = null, resultOk = false, exitInfo = null;
let softTimer = null, hardTimer = null, ackTimer = null, shutdownPromise = null, killPromise = Promise.resolve(), shutdownInProgress = false;
let state = { phase: 'starting', message: '正在启动隔离模型服务', models: [], modelResults: {} };
let dataDir, lastMenu = '';
const page = pathToFileURL(path.join(__dirname, 'index.html')).href;
// Windows 自启通过 Run 项写入 --hidden（build/installer.nsh:6）；普通启动不带该参数。
const startHidden = process.argv.includes('--hidden');

function showWindow() {
  if (!window) {
    window = new BrowserWindow({ width: 1040, height: 740, minWidth: 880, minHeight: 620, title: 'OC Ferry', backgroundColor: '#ffffff',
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true } });
    window.setMenu(null);
    // 这个窗口不承载远端内容：新窗口和外链导航一律拒绝。
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('did-finish-load', publish);
    // 关闭只收进托盘，退出走托盘菜单或系统菜单。
    window.on('close', event => { if (!mayQuit) { event.preventDefault(); window.hide(); } });
    window.on('blur', () => window.webContents.send('dismiss-details'));
    window.on('session-end', () => {
      sessionEnding = true;
      // 只发送非阻塞请求；发送通道异常也不能拦住 app.quit()。
      try {
        if (service && service.connected) service.send({ v: 1, type: 'shutdown.request', requestId: `session-end-${Date.now()}`, reason: 'session-end', attempt: 1, budgetMs: 2000, issuedAt: new Date().toISOString() }, () => {});
      } catch {}
      app.quit();
    });
    window.loadFile(path.join(__dirname, 'index.html'));
  }
  window.show(); window.focus();
}
function activityLabel(s) {
  const a = (s.activity || [])[0];
  if (!a) return s.probe?.running ? '正在检测模型…' : s.message || '正在启动…';
  return activityText(a);
}
// 窗口和托盘吃同一份状态；托盘菜单只在内容真的变了才重建，
// 否则每次轮询都会把菜单关掉重开。
function publish() {
  if (window && !window.isDestroyed()) window.webContents.send('state', { ...state, actionBusy });
  if (!tray) return;
  const signature = JSON.stringify([state, actionBusy]);
  if (signature === lastMenu) return;
  lastMenu = signature;
  const available = new Set(state.availableModels || []);
  const busy = actionBusy || state.configSearch?.running || state.probe?.running || state.phase !== 'ready';
  tray.setToolTip('OC Ferry');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: activityLabel(state), enabled: false },
    { label: '打开控制面板', click: showWindow }, { type: 'separator' },
    { label: '重新扫描免费模型', enabled: !busy, click: () => trayAction('refresh') },
    { label: '检测全部模型', enabled: !busy, click: () => trayAction('probe') },
    { label: importLabel(state), enabled: !busy && enabledTargets(state).length > 0, click: () => trayAction('import') },
    { label: '写入目标（可多选）', submenu: [
      ...['workbuddy', 'dsh', 'hermes'].map(name => ({ label: targetLabel(name), type: 'checkbox', checked: enabledTargets(state).includes(name), enabled: !busy, click: () => trayAction('target', name) })),
    ] },
    ...(process.platform === 'win32' && enabledTargets(state).includes('workbuddy') ? [{ label: '自动查找 WorkBuddy 配置…', enabled: !busy, click: () => trayAction('find-config') }, { label: '选择 WorkBuddy 配置…', enabled: !busy, click: () => trayAction('choose-config') }] : []),
    { label: '模型状态', submenu: (state.models || []).map(m => ({ label: `OC · ${m.name} · ${available.has(m.id) ? state.modelResults?.[m.id]?.chatOnly ? '可用 · 仅对话' : '可用' : '不可用'}`, enabled: false })) },
    { type: 'separator' }, { label: '退出 OC Ferry', click: () => app.quit() },
  ]));
}
async function readState() {
  try {
    const value = JSON.parse(await fs.readFile(path.join(dataDir, 'status.json'), 'utf8'));
    // pid 对不上说明这份状态是别的实例（或上一次运行）留下的，不认。
    if (value.pid === service?.pid && !quitting) { state = value; publish(); }
  } catch {}
}
async function action(name, value) {
  if (!['refresh', 'probe', 'import', 'system-proxy', 'restart', 'choose-config', 'find-config', 'selection', 'target'].includes(name)) throw new Error('未知操作');
  if (state.configSearch?.running) throw new Error('请等待配置查找完成');
  if (actionBusy) throw new Error('请等待当前操作完成');
  if (name === 'restart') {
    actionBusy = name; publish();
    try {
      restarting = true;
      await stopService({ reason: 'restart' });
      state = { phase: 'starting', message: '正在启动隔离模型服务', models: [], modelResults: {} };
      await startService();
      return {};
    } finally { restarting = false; actionBusy = false; publish(); }
  }
  if ((state.phase !== 'ready' && !(name === 'system-proxy' && state.phase === 'error')) || state.probe?.running) throw new Error('请等待服务启动和检测完成');
  if (name === 'system-proxy' && typeof value !== 'boolean') throw new Error('代理开关必须为布尔值');
  actionBusy = name; publish();
  try {
    let modelsFile;
    // Windows 上先尝试自动查找配置：找到就转成 import，没找到再让用户手动选。
    if (process.platform === 'win32' && enabledTargets(state).includes('workbuddy') && (name === 'find-config' || (name === 'import' && (!state.modelsFile || !(await fs.stat(state.modelsFile).catch(() => null))?.isFile())))) {
      let found = state.configSearch;
      if (name === 'find-config' || !found?.candidates?.length) {
        const key = (await fs.readFile(path.join(dataDir, 'api-key'), 'utf8')).trim();
        const response = await fetch(`http://127.0.0.1:${Number(process.env.FERRY_PORT || 41980)}/admin/find-config`, {
          method: 'POST', headers: { Authorization: `Bearer ${key}` } });
        found = await response.json();
        if (!response.ok) throw new Error(found.error?.message || '自动查找失败');
      }
      const candidates = found.candidates || [];
      if (candidates.length) {
        // 多个候选里取"校验前最后访问时间"最新的那份：不再弹窗让用户挑。
        modelsFile = candidates[0];
      } else {
        await dialog.showMessageBox({ type: 'info', message: found.errors?.length ? '自动查找未完成，请手动选择' : '自动查找未找到配置，请手动选择',
          detail: found.errors?.join('\n') || '请先在 WorkBuddy 保存一个自定义模型，再重试。' });
      }
      name = modelsFile ? 'import' : 'choose-config';
    }
    if (process.platform === 'win32' && name === 'choose-config') {
      const selection = await dialog.showOpenDialog({ title: '选择 WorkBuddy 的 models.json', message: '请选择 WorkBuddy 实际使用的配置文件。首次使用请先在 WorkBuddy 保存一个自定义模型。', properties: ['openFile'], filters: [{ name: 'JSON 配置', extensions: ['json'] }] });
      if (selection.canceled || !selection.filePaths.length) return { canceled: true };
      modelsFile = selection.filePaths[0];
      name = 'import';
    }
    const key = (await fs.readFile(path.join(dataDir, 'api-key'), 'utf8')).trim();
    const endpoint = `http://127.0.0.1:${Number(process.env.FERRY_PORT || 41980)}`;
    const response = await fetch(`${endpoint}/admin/${name}`, { method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(name === 'system-proxy' ? { enabled: value } : name === 'selection' ? value : name === 'target' ? { target: value } : name === 'probe' && typeof value === 'string' ? { model: value } : modelsFile ? { modelsFile } : {}), signal: AbortSignal.timeout(150000) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || `HTTP ${response.status}`);
    await readState();
    return result;
  } finally { actionBusy = false; publish(); }
}
async function trayAction(name, value) {
  try {
    const result = await action(name, value);
    if (['import', 'choose-config', 'find-config', 'target'].includes(name) && !result.canceled) await dialog.showMessageBox({
      type: 'info', title: 'OC Ferry', message: name === 'target' ? `${result.targets?.includes(result.target) ? '已启用' : '已关闭'} ${targetLabel(result.target)}` : result.changed === false ? '配置已是最新' : '写入完成', detail: importMessage(result) });
  } catch (e) { await dialog.showMessageBox({ type: 'error', title: 'OC Ferry', message: '操作失败', detail: e.message }); }
}
function targetLabel(name) {
  return name === 'dsh' ? 'DSH' : name === 'hermes' ? 'Hermes' : 'WorkBuddy';
}
// 状态里的 targets 是数组，空数组表示用户主动全关；只有字段缺失（旧版本）才回退。
function enabledTargets(state) {
  return Array.isArray(state.targets) ? state.targets : [state.target || 'workbuddy'];
}
function importLabel(state) {
  const names = enabledTargets(state);
  if (!names.length) return '未启用目标';
  return names.length > 1 ? '写入全部目标' : `写入 ${targetLabel(names[0])}`;
}
function targetName(result) {
  return Array.isArray(result?.targets) && result.targets.length ? result.targets.map(targetLabel).join('、') : targetLabel(result?.target);
}
function importMessage(result) {
  return result.changed === false ? `${targetName(result)} 配置已是最新，共 ${result.count} 个模型，无需重复写入。` : `已将 ${result.count} 个可用模型写入 ${targetName(result)}。`;
}
async function startService() {
  if (quitting) throw new Error('应用正在退出，不能启动服务');
  if (startingService) throw new Error('服务正在启动，请勿重复启动');
  if (service && service.exitCode === null && service.signalCode === null) throw new Error('旧服务尚未退出，不能启动新服务');
  if (shutdownInProgress || (shutdownPromise && !settled)) throw new Error('上一次关闭尚未完成，不能启动新服务');
  startingService = true;
  try {
    shutdownState = 'idle'; currentRequestId = null; lastSeq = 0; legacyFallbackSent = false; settled = false; shutdownResult = null; resultOk = false; exitInfo = null;
    if (softTimer) { clearTimeout(softTimer); softTimer = null; }
    if (hardTimer) { clearTimeout(hardTimer); hardTimer = null; }
    if (ackTimer) { clearTimeout(ackTimer); ackTimer = null; }
    shutdownPromise = null;
    killPromise = Promise.resolve();
    await fs.mkdir(dataDir, { recursive: true });
    log = createWriteStream(path.join(dataDir, 'app.log'), { flags: 'a' });
    // 用 Electron 自带的 Node 跑后台服务：最终用户不需要另装 Node。
    service = fork(path.join(__dirname, '..', 'src', 'main.js'), [], { execPath: process.execPath, execArgv: [],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', FERRY_DATA_DIR: dataDir }, cwd: dataDir, windowsHide: true, silent: true });
    const child = service;
    child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
    child.on('error', error => {
      if (child !== service || quitting || restarting || sessionEnding || shutdownInProgress || shutdownState !== 'idle') return;
      state = { ...state, phase: 'error', message: error.message }; publish();
    });
    child.on('exit', code => {
      if (child !== service) return;
      if (quitting || restarting || sessionEnding || shutdownInProgress || shutdownState !== 'idle') return;
      state = { ...state, phase: 'error', message: `服务已退出（${code}），请退出后重新启动应用` }; publish();
    });
    timer = setInterval(readState, 500);
  } finally {
    startingService = false;
  }
}
async function shutdownBackend({ reason }) {
  if (shutdownPromise) return shutdownPromise;
  const target = service;
  if (!target) return 'idle';
  shutdownInProgress = true;
  shutdownPromise = (async () => {
    const requestId = `shutdown-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    currentRequestId = requestId;
    shutdownState = 'request-sent';
    settled = false;
    legacyFallbackSent = false;
    lastSeq = 0;
    shutdownResult = null;
    resultOk = false;
    exitInfo = null;

    async function forceKill() {
      if (target.exitCode !== null || target.signalCode !== null) return;
      if (process.platform === 'win32') {
        await new Promise(resolve => {
          let done = false;
          let guard;
          const finish = () => { if (done) return; done = true; if (guard) clearTimeout(guard); resolve(); };
          guard = setTimeout(() => { console.error('taskkill timed out'); finish(); }, 5000);
          try {
            execFile('taskkill.exe', ['/PID', String(target.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, error => {
              if (error) console.error('taskkill failed:', error.message);
              finish();
            });
          } catch (error) { console.error('taskkill could not start:', error.message); finish(); }
        });
      } else {
        try { if (!target.kill('SIGKILL')) console.error('SIGKILL was not delivered'); }
        catch (error) { console.error('SIGKILL failed:', error.message); }
      }
      // 这里只负责"发出"强制终止；是否真的退出由 exit 事件反映，不在本流程里
      // 再等 5 s 轮询确认，否则总退出时长会在 20 s 硬截止之上叠加最多 10 s。
    }

    function settle(outcome) {
      if (settled) return;
      settled = true;
      shutdownState = outcome;
      if (softTimer) { clearTimeout(softTimer); softTimer = null; }
      if (hardTimer) { clearTimeout(hardTimer); hardTimer = null; }
      if (ackTimer) { clearTimeout(ackTimer); ackTimer = null; }
      if (onMessage) target.removeListener('message', onMessage);
      if (onExit) target.removeListener('exit', onExit);
      if (onDisconnect) target.removeListener('disconnect', onDisconnect);
      const detail = shutdownResult ? ` result=${shutdownResult.ok === true ? 'ok' : 'fail'} cleanupModels=${shutdownResult.cleanupModels} persisted=${shutdownResult.persisted === true} residue=${Array.isArray(shutdownResult.residue) ? shutdownResult.residue.join(',') : ''}` : '';
      try { log?.write(`${new Date().toISOString()} shutdown ${outcome} reason=${reason} requestId=${requestId}${detail}\n`); } catch {}
      killPromise = (outcome === 'clean-success' ? Promise.resolve() : forceKill()).catch(error => {
        console.error('Forced termination failed:', error?.message || error);
      });
    }

    let onMessage, onExit, onDisconnect;
    onMessage = (msg) => {
      if (settled) return;
      if (!msg || typeof msg !== 'object') return;
      // 只接受本次 requestId 的消息；旧协议（requestId 为 null）不得被当成结构化结果。
      if (msg.requestId !== currentRequestId) return;
      if (typeof msg.seq === 'number') { if (msg.seq <= lastSeq) return; lastSeq = msg.seq; }
      if (msg.type === 'shutdown.ack') {
        if (shutdownState === 'request-sent') shutdownState = 'received';
        // 只记录实际收到的阶段；state 原样落盘，不推断 ok/fail。
        try { log?.write(`${new Date().toISOString()} shutdown.ack requestId=${msg.requestId} status=${msg.status} stopping=${msg.stopping}\n`); } catch {}
      }
      if (msg.type === 'shutdown.progress') {
        shutdownState = 'cleaning';
        const progressDetail = msg.detail === undefined ? '' : ` detail=${JSON.stringify(msg.detail)}`;
        try { log?.write(`${new Date().toISOString()} shutdown.progress requestId=${msg.requestId} stage=${msg.stage} state=${msg.state}${progressDetail}\n`); } catch {}
      }
      if (msg.type === 'shutdown.result') {
        // result 是唯一权威终态；只接受第一条，迟到的重复/冲突结果不得改写判定。
        if (shutdownResult) return;
        shutdownResult = msg;
        if (msg.ok === true && msg.persisted === true) {
          resultOk = true;
          if (exitInfo) {
            if (exitInfo.code === 0 && !exitInfo.signal) settle('clean-success');
            else settle('clean-failure');
          }
        } else {
          settle('clean-failure');
        }
      }
    };
    onExit = (code, signal) => {
      exitInfo = { code, signal };
      if (settled) return;
      if (resultOk) {
        if (code === 0 && !signal) settle('clean-success');
        else settle('clean-failure');
      } else {
        settle(legacyFallbackSent ? 'legacy-triggered-unconfirmed' : 'backend-exited');
      }
    };
    onDisconnect = () => {
      if (settled) return;
      if (resultOk) return;
      settle('ipc-disconnected');
    };

    try {
      target.on('message', onMessage);
      target.on('exit', onExit);
      target.on('disconnect', onDisconnect);

      ackTimer = setTimeout(() => {
        if (settled || legacyFallbackSent) return;
        // result 已到达就不需要旧协议回退：ACK 丢失不影响结构化结果的权威性。
        if (shutdownResult) return;
        if (shutdownState !== 'received' && shutdownState !== 'cleaning' && target.connected) {
          legacyFallbackSent = true;
          try { target.send('shutdown', () => {}); }
          catch (error) { console.error('legacy shutdown could not be sent:', error.message); }
        }
      }, 750);
      softTimer = setTimeout(() => { if (!settled) console.log('shutdown soft-timeout'); }, 15000);
      hardTimer = setTimeout(() => { if (!settled) settle('wait-timeout'); }, 20000);

      if (!target.connected) {
        settle('ipc-disconnected');
      } else if (target.exitCode !== null || target.signalCode !== null) {
        onExit(target.exitCode, target.signalCode);
      } else {
        try {
          target.send({ v: 1, type: 'shutdown.request', requestId, reason, attempt: 1, budgetMs: 20000, issuedAt: new Date().toISOString() }, error => {
            if (error && !settled) settle('ipc-disconnected');
          });
        } catch (error) {
          console.error('shutdown.request could not be sent:', error.message);
          settle('ipc-disconnected');
        }
      }

      await new Promise(resolve => {
        const check = () => {
          // settle 后立刻放行：强制终止的"发出"已在 settle() 内异步进行，主进程
          // 不为"确认强制终止完成"再阻塞，保证 request→app.quit 的总预算约 20 s。
          if (settled) resolve();
          else setTimeout(check, 50);
        };
        check();
      });
      return shutdownState;
    } catch (error) {
      console.error('Shutdown request failed:', error?.message || error);
      if (!settled) settle('clean-failure');
      return shutdownState;
    } finally {
      shutdownInProgress = false;
    }
  })();
  return shutdownPromise;
}

async function stopService(options = {}) {
  const reason = options.reason || 'tray';
  clearInterval(timer);
  try {
    if (service && service.exitCode === null && service.signalCode === null) {
      await shutdownBackend({ reason });
    }
  } catch (error) {
    console.error('Shutdown flow failed:', error?.message || error);
  } finally {
    log?.end();
  }
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app.on('activate', showWindow);
  // 关窗不等于退出：托盘还在，应用继续跑。
  app.on('window-all-closed', () => {});
  app.on('before-quit', event => {
    if (mayQuit) return;
    // 会话结束没有可靠的异步清理窗口：已发出非阻塞请求后直接放行，不进入新协议等待。
    if (sessionEnding) { mayQuit = true; return; }
    event.preventDefault();
    if (quitting) return;
    quitting = true;
    stopService({ reason: 'tray' }).finally(() => { mayQuit = true; app.quit(); });
  });
  app.whenReady().then(async () => {
    const { dataDirectory } = await import('../src/platform.js');
    dataDir = process.env.FERRY_DATA_DIR || dataDirectory();
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'OC Ferry', submenu: [{ label: '退出 OC Ferry', role: 'quit' }] }, { label: '编辑', submenu: [{ label: '复制', role: 'copy' }, { label: '全选', role: 'selectAll' }] }]));
    app.setPath('userData', dataDir);
    ipcMain.handle('action', async (event, name, value) => {
      // 只接受控制面板主框架发来的请求：iframe 或别处的脚本一律拒绝。
      if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== page) throw new Error('拒绝未知来源');
      try {
        const result = await action(name, value);
        if (name === 'import' && !result.canceled) await dialog.showMessageBox(window, {
          type: 'info', title: 'OC Ferry', message: result.changed === false ? '配置已是最新' : `已写入 ${targetName(result)}`,
          detail: importMessage(result), buttons: ['确定'], defaultId: 0, cancelId: 0,
        });
        return { ok: true, result };
      } catch (error) {
        if (name === 'import') await dialog.showMessageBox(window, {
          type: 'error', title: 'OC Ferry', message: `写入 ${enabledTargets(state).map(targetLabel).join('、')} 失败`, detail: error.message, buttons: ['确定'], defaultId: 0, cancelId: 0,
        });
        return { ok: false, error: error.message };
      }
    });
    // macOS 的模板图标由系统按明暗自动反色，Windows 用彩色图标。
    const trayIcon = nativeImage.createFromPath(path.join(__dirname, process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png'));
    if (process.platform === 'darwin') trayIcon.setTemplateImage(true);
    tray = new Tray(trayIcon);
    tray.on('click', showWindow);
    if (!startHidden) showWindow();
    publish();
    await startService();
  }).catch(error => { dialog.showErrorBox('启动失败', error.message); app.quit(); });
}
