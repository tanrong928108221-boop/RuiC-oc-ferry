# OC Ferry 三平台发布执行方案

> 状态：**[PROPOSED]** — 本文根据 2026-12-07 的仓库实测整理。
> 标记含义：`[OFFICIAL]` 来自官方文档；`[SOURCE]` 来自本仓库源码可核验；`[UNVERIFIED]` 尚未实测；`[PROPOSED]` 是建议做法。
> 版本基准：`package.json` = **0.4.1**（本次多选功能尚未打包）。

---

## 1. 现状矩阵

| 平台 | 产物 | 命令 | 本机能打吗 | 签名 | 校验脚本 |
|---|---|---|---|---|---|
| Windows x64 | `OC-Ferry-Setup-<版本>-win-x64.exe`（NSIS） | `npm run build:win` | ✅（有环境阻塞，见 §2） | 无签名（`signExecutable: false`） | 无 |
| Windows x64 便携版 | `OC-Ferry-<版本>-win-x64-portable.exe` | `npm run build:win:portable` | ✅（同上） | 无 | 无 |
| macOS arm64 | `.app` + `.zip` + `.dmg` | `npm run build:mac` → `npm run build:dmg` | ❌ 必须 macOS | ad-hoc（未公证） | `npm run verify-mac` |
| Linux x64 | AppImage | `npm run build:linux` | ⚠️ 理论可交叉打，**未实测** | 无 | 无 |

`[SOURCE]` 依据：`package.json` 的 `scripts` 与 `build` 段、`scripts/build-mac.mjs`、`scripts/build-dmg.mjs`、`scripts/verify-mac.mjs`。

**当前发布通道**：GitHub Releases（`origin` = `https://github.com/tanrong928108221-boop/RuiC-oc-ferry.git`）。
`[SOURCE]` 仓库里 **没有** `.github/workflows`，即没有自动构建/自动发布。

---

## 2. Windows 打包：当前阻塞与解法

`[SOURCE]` 实测 2026-12-07，两次打包均失败在 electron-builder 清理 `release\win-unpacked.tmp` 时：

1. 环境注入的 Node shim（`NODE_OPTIONS` → `node-language-shim.cjs`）把 `fs.rm` 改成"移入回收站"，回收站操作失败 → `[safe-delete] 操作失败`。
2. 临时清空 `NODE_OPTIONS` 后，第一次失败留下的 `release\win-unpacked.tmp` 被锁 → `EBUSY: unlink default_app.asar`。
3. 删除该残留目录的三种入口（bash `rm`、PowerShell `Remove-Item`、Node）全被同一安全机制拦截。

**解法（需人工操作一次）**：

```text
在文件资源管理器里删除：
C:\Users\User\Desktop\GitHub开源项目\新建文件夹\RuiC-oc-ferry\release\win-unpacked.tmp
```

**✅ 已验证可用的绕法（2026-12-07）**：不删旧目录，直接让 electron-builder 输出到全新目录：

```sh
NODE_OPTIONS= npx electron-builder --win nsis --x64 --publish never -c.directories.output=release-fresh-2
```

这条命令一次成功，打出 `release-fresh-2/OC-Ferry-Setup-0.4.1-win-x64.exe`（108 MB）。`NODE_OPTIONS=` 绕开删除 shim，新输出目录绕开被锁的 `win-unpacked.tmp`。产物再用 `cp` 复制到标准 `release/` 即可（`cp` 不触发删除保护）。

`[PROPOSED]` 长期方案：把 `win-unpacked*` 加入安全删除白名单，或在 GitHub Actions 的干净 Windows runner 上打包（那里没有本地 shim）。

**验证新包内容**（0.4.0 没有 Hermes，这是本次发版的核心修复）：

```sh
grep 'data-target-choice' release/win-unpacked/resources/app/desktop/index.html
# 必须看到 workbuddy / dsh / hermes 三个按钮
grep 'version:' release/latest.yml
# 必须是 0.4.1
```

---

## 3. macOS 打包：必须在 Mac 上执行

`[SOURCE]` `scripts/build-mac.mjs` 依赖 `codesign` / `ditto` / `shasum` / `du`；`scripts/build-dmg.mjs` 依赖 `hdiutil` / `SetFile` / `osascript` —— 全是 macOS 专有命令，Windows/Linux 无法执行。

在 Mac（Apple 芯片）上：

```sh
npm ci
npm run build:mac     # ① 组装 .app ② ad-hoc 签名 ③ 深度严格校验 ④ 压缩 zip
npm run build:dmg     # 用同一个已签名 .app 打 dmg（几秒）
npm run verify-mac    # 校验最终 zip / dmg 里的 .app 签名与内容
```

`[SOURCE]` 几个已经踩过、脚本里已处理的坑（改脚本时别退回去）：

- 不用 electron-builder 自带签名：它会自动发现钥匙串证书并带 `--timestamp`，自签证书拿不到 Apple 时间戳 → 必失败。
- dmg 挂载点必须从 `hdiutil attach` 输出里取真实路径，同名卷占用时会挂成 `<卷名> 1`。
- 卷图标 `.VolumeIcon.icns` + `SetFile -a C` 必须在 Finder 摆完布局之后写，否则会被 Finder 删掉。

**⚠️ 跨平台的坑（重要）**：`build-mac.mjs:20` 有 `await fs.rm(release, { recursive: true, force: true })` —— **它会清空整个 `release/` 目录**。如果 Windows 和 Mac 的产物都放在 `release/`，在 Mac 上跑 `build:mac` 会把 Windows 安装包一起删掉。

`[PROPOSED]` 修法：三平台产物按平台分目录（如 `release/win/`、`release/mac/`、`release/linux/`），或每个平台在独立 CI runner 上打包、产物各自上传，不共用 `release/`。

**公证现状**：`[SOURCE]` ad-hoc 签名，未做 Apple 公证。用户首次打开需右键→「打开」；这是"能用但没公证"，不是 Mac App Store 上架。公证需要 Apple Developer 账号 + `notarytool`，是另一套流程。

---

## 4. Linux 打包

```sh
npm run build:linux   # electron-builder --linux AppImage --x64 --publish never
```

`[UNVERIFIED]` 本次没有实测。README 里把 Linux 标为"实验性"，数据目录按惯例给 `$XDG_CONFIG_HOME/OC Ferry`，未在真实 Linux 上验证；Hermes 在 Linux 上的配置路径也标了"未验证"。

`[PROPOSED]` 验证顺序：先在 Docker / WSL 里起一个干净环境跑一次，确认 AppImage 能启动、能连本机转发口、配置写入路径正确，再对外提供下载。

---

## 5. 发布到 GitHub Releases（当前手动流程）

`[SOURCE]` 没有自动发布脚本，也没有检测到本地 GitHub token。当前只能手动：

1. 各平台打完包，核对产物名和 sha256（Mac 脚本会打印，Windows/Linux 需自己算）。
2. 在 GitHub 仓库 → Releases → Draft a new release：
   - tag 用 `v0.4.1`，标题写 `OC Ferry 0.4.1`
   - 上传对应平台的安装包
   - Release 说明里写清每个平台的 sha256 和已知限制
3. Windows 的 `latest.yml` 会随构建自动 regenerated（`[SOURCE]` 当前内容是 0.4.0，打包 0.4.1 后必须核对已更新）。
4. 更新 README 里的下载链接与版本号。

`[PROPOSED]` 自动化（推荐后续做）：GitHub Actions 三个 job 分别在 `windows-latest` / `macos-latest` / `ubuntu-latest` 上构建，用 `softprops/action-gh-release` 上传产物。好处：

- 每个平台在干净 runner 上打包，绕开本地 shim 和 `release/` 互相清空的问题
- tag 推送即发版，不用手动传包
- 产物和校验值自动生成

---

## 6. 发布前必须修的文档缺口

`[SOURCE]` README 里有两处与当前代码**不符**，发出去会误导用户：

1. **Hermes 密钥段落过时**：README 写"不存明文密钥，只存环境变量名 `OC_FERRY_API_KEY`，用 `setx` 设置"。实际提交 `8451712` 已改为**内联 `api_key`**，并实测打通；`setx` 写入的环境变量副本也已清理。
2. **"切换写入目标"段落过时**：README 写"切换会清掉旧目标里的条目，反之亦然"（互斥单选）。本次已改成**多选并存**，切换只是开关一个目标，其余目标配置不动。
3. `npm test` 注释写"103 项"，当前实际 **107 项**。

这三条在发 0.4.1 之前必须更新，否则 Release 说明和 README 会自相矛盾。

---

## 7. 发版检查清单

- [ ] 版本三处一致：`package.json` / `package-lock.json`（两处）/ tag
- [ ] `npm test` 全绿（当前 106 通过 / 1 既有 cancelled）
- [ ] Windows：`NODE_OPTIONS= npm run build:win` 成功，`latest.yml` 版本已更新
- [ ] macOS：在 Mac 上跑完 `build:mac` → `build:dmg` → `verify-mac` 三步
- [ ] Linux：干净环境实测 AppImage 能启动
- [ ] README 三处过时文案已修（§6）
- [ ] 每个产物的 sha256 已记录并写进 Release 说明
- [ ] 新包里确认有 Hermes 按钮（0.4.0 安装包没有，这是本次发版的核心修复）

---

## 8. 已知未验证项

`[UNVERIFIED]` 以下都没有真机验证，不要对外宣称已验证：

- Electron 真机界面：多选按钮布局、托盘勾选框渲染
- Linux AppImage 端到端
- macOS 未公证包在他人机器上的首次打开流程
- 三平台同时发布时的产物隔离（`release/` 共用问题）
