# 🧬 DSH 进化（`dsh-evolution`）

[![CI](https://github.com/veritaswiki/dsh-evolution/actions/workflows/ci.yml/badge.svg)](https://github.com/veritaswiki/dsh-evolution/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D20.11-informational.svg)](#开发)
[![Tests](https://img.shields.io/badge/tests-189%20passed-34d399.svg)](#开发)
[![Hermes parity](https://img.shields.io/badge/Hermes%20parity-41%2F41-8b7cf6.svg)](#能力对齐与审计)
[![Arch gate](https://img.shields.io/badge/arch%20gate-12%2F12-6366f1.svg)](#开发)

> DSH 的 `skill` 工具只能加载技能，不能写回技能。DSH 进化补上写回的那一段：回合结束后自动复盘会话、把经验蒸馏成技能草稿、过四道代码级闸门后等你决定，全程记账、可单条回滚。

[English Documentation (README.en.md)](./README.en.md) · [变更日志 (CHANGELOG.md)](./CHANGELOG.md)

---

## 界面

![DSH 进化工作台：按 Tidy 分组直出的待审草稿与最近账本](assets/screenshots/workbench.png)

桌面工作台与手机 PWA 共用同一套产品语言：能系统判断的分组与动作直接给出，采纳是一键，批示是可选的增强。

手机端是独立的 PWA：`/dsh-evolution/mobile`，可添加到主屏幕，支持浅色/深色、安全区与底部导航。

![DSH 进化手机 PWA](assets/screenshots/mobile.png)

---

## 它做什么

1. **回合后自动复盘** — 监听 `turn/end` 与 `session/flush`，识别 `user-correction`、`new-technique`、`skill-was-wrong` 三类信号；按 `minTurnsBetween` 回合 / `minMinutesBetween` 分钟双重节流（`.throttle.json` 跨进程持久化），快照有界（`maxMessages` 条、`maxChars` 字符）。
2. **复盘是只读的** — 复盘跑在宿主 subagent fork（`subagents.startActivation`，工具白名单 `skill` / `glob` / `grep` / `read`）或一个 OpenAI-compatible 辅助端点；两条通道都不写文件，写入由插件在闸门之后自己做，且新回合到来会打断上一次复盘、单次有超时。
3. **默认只产草稿** — `mode: draft` 时产物只写 `<skillsRoot>/.staging/`，正式技能库零改动；采纳后由 `promote` 落进正式技能目录，靠 DSH 技能文件系统的热更新自动生效。
4. **四道代码级闸门 + 归属保护** — 见下方闸门表；只有 `metadata.createdBy: agent` 的技能会被自动改写，用户手写技能一律不碰。
5. **账本与单条回滚** — 每次创建 / 补丁 / 批示修订 / 采纳 / 合并 / 归档都追加一条 `.evolution_ledger.jsonl`，文件内容按 SHA-256 去重存进 `.evolution_backups/blobs/`；回滚前先做安全捕获，捕获失败就拒绝回滚（fail-closed）。
6. **生命周期与建伞合并** — `.usage.json` 旁路遥测驱动 `active → stale(14d) → archived(30d)`（零使用不归档、`pinned` 豁免、内置技能受保护、只移动不删除）；另有 LLM 建伞合并把多个窄技能并成类级别伞技能，默认只预览不执行。
7. **Tidy 分组直出** — 草稿变化时自动生成分组：同名升级、同域同类、无效草稿。分组直接给出动作，不再要求先点「一键整理」；只有「严格同名且锚点由 agent 创建」才会机械升级锚点，相似名与用户手写锚点一律留给你确认。
8. **驳回可撤销** — 驳回不再物理删除，草稿移入 `.archive/discarded-*` 并记账；提示里的「撤销」或账本里的「恢复草稿」都能把它拿回来。
9. **未开启时原地引导** — 不跳设置页，直接在概览里说明它做什么、会发送多少上下文、草稿写在哪，再一键开启。

---

## 它怎么做

### 流水线模块

| 环节 | 文件 | 做什么 |
|---|---|---|
| 安全与契约（L0） | `lib/fs-guard.js` + `lib/provenance.js` + `lib/ui-contract.js` | 路径/符号链接 containment、原子落盘、归属权判定、前后端共享文案与动效 Token SSOT |
| 配置与存储（L1） | `lib/config.js` + `lib/ledger.js` + `lib/usage.js` | 默认配置与白名单校验（`0o600` 原子持久化）、JSONL 账本与 SHA-256 blob 回滚、`.usage.json` 三态生命周期 |
| 采集与复盘（L1–L2） | `lib/collector.js` + `lib/reflector.js` + `lib/prompts.js` + `lib/review-runner.js` | 剥离系统注入块、节流与有界摘要、只读 fork / 辅助端点复盘、回合编排；提示词逐字取自 Hermes（见 `vendor/hermes/`） |
| 蒸馏与闸门（L0–L1） | `lib/synthesizer.js` + `lib/gatekeeper.js` | 结构化 JSON → `SKILL.md` 纯函数合成与四道静态闸门（见下表） |
| 落盘与整理（L2） | `lib/applier.js` + `lib/tidy.js` + `lib/consolidation.js` + `lib/status.js` | draft/apply 落盘、锚点补丁、批示润色、驳回归档恢复、Tidy 分组、LLM 建伞合并与只读状态快照 |
| 展示与适配（L3–L4） | `index.js` + `lib/commands.js` + `lib/http-api.js` + `lib/mobile-page.js` + `client.js` | Cordis 插件装配、`/evolution` 命令与工具、`/dsh-evolution/api/*`、手机 PWA 与桌面 Web 工作台 |

### 四道闸门（`lib/gatekeeper.js`）

| # | 检查 | 拒绝什么 |
|---|---|---|
| 1 | 命名 | 非 kebab-case、超 64 字符、`fix-X` / `debug-Y` / PR 号 / 日期戳这类一次性会话产物、裸库名 |
| 2 | Frontmatter | 缺 `description`；`description` 超 80 字符；`frontmatter.name` 与目标名不一致 |
| 3 | 禁词扫描 | 负面断言（`X tool does not work`）、环境失败（`command not found`）、一次性叙事 |
| 4 | 体积与路径 | 正文超 24000 字符；`add_reference` 的路径不是 `references/<topic>.md` 或带日期戳 |

### 前端挂载点（`client.js`）

| 插槽 | order | 内容 |
|---|---|---|
| `main` | — | 完整工作台：概览 / 待审 / 技能库 / 账本 / 参数；待审、技能库、账本只在该视图有内容时出现 |
| `sidebar.panellist` | 15 | 侧栏入口 |
| `settings.section` | 30 | 只放引擎参数与手机访问，不放审阅工作台 |
| `settings.section.icon` | — | 设置段图标 |

界面样式只取宿主 `--dsw-alias-*` token 跟随明暗主题；动效统一使用 120 / 180 / 280 / 380ms 与两条曲线（`ease` / `ease-spring`），并尊重 `prefers-reduced-motion`。

### HTTP API（`lib/http-api.js`）

前缀 `/dsh-evolution`，`GET /dsh-evolution/mobile` 返回独立手机 PWA 页面。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | `/dsh-evolution/api/status` | 完整状态（技能数、草稿含正文与中文简报、账本、最近复盘、节流、配置） |
| GET | `/dsh-evolution/api/skills` | 技能列表（生命周期状态、使用次数、是否 agent 创建） |
| GET | `/dsh-evolution/api/drafts` | 待审草稿（含完整 `SKILL.md` 与 `briefing`） |
| GET | `/dsh-evolution/api/skill/:name` | 单个技能详情 |
| GET | `/dsh-evolution/api/ledger` | 账本记录（`?limit=`） |
| GET | `/dsh-evolution/api/ledger/:id` | 单条账本（含前后文件 SHA 清单） |
| GET | `/dsh-evolution/api/candidates` | 可参与建伞合并的候选技能 |
| POST | `/dsh-evolution/api/refine-draft` | 按批示让 AI 重写草稿并更新简报 |
| POST | `/dsh-evolution/api/promote` | 采纳草稿；`comment` 可选，`evolveWithComment: true` 时先融合批示 |
| POST | `/dsh-evolution/api/promote-anchor` | 把草稿作为补丁写进已有锚点技能（保留锚点名字） |
| POST | `/dsh-evolution/api/promote-batch` | 整批预检后采纳；预检失败整批拒绝，意外写入失败返回 `partial` 与逐项错误（`entryIds`） |
| POST | `/dsh-evolution/api/discard` | 驳回草稿（移入 `.archive`，返回 `entryId` 可撤销） |
| POST | `/dsh-evolution/api/restore-draft` | 按驳回账本 `id` 恢复草稿 |
| POST | `/dsh-evolution/api/tidy` | Tidy 分诊；`only: "auto" \| "cleanup"` 可只处理同名升级或只清理无效草稿 |
| POST | `/dsh-evolution/api/rollback` | 按账本 `id` 回滚（fail-closed） |
| POST | `/dsh-evolution/api/pin` | 固定 / 取消固定 |
| POST | `/dsh-evolution/api/adopt` · `/disown` | 纳入 / 取消纳管 |
| POST | `/dsh-evolution/api/consolidate` | 建伞合并（`dryRun: true` 预览） |
| POST | `/dsh-evolution/api/config` | 保存配置 |
| POST | `/dsh-evolution/api/review` | 手动触发一次复盘 |
| GET | `/dsh-evolution/manifest.webmanifest` | PWA manifest（含 token 时把 token 写进 `start_url`） |
| GET | `/dsh-evolution/sw.js` | PWA service worker（只缓存静态壳，API 永远走网络） |
| GET | `/dsh-evolution/icon.svg` · `/icon-180.png` | PWA 图标 |

---

## 安装

**方式 A：插件管理器（npm，推荐）**

```bash
dsh plugin --profile web add @veritaswiki/dsh-evolution
```

登录 npm 后也可用 `dsh plugin --profile web add @veritaswiki/dsh-evolution@0.2.0` 固定版本。包名是 scoped：npm 上 `dsh-evolution` 已被另一个项目占用，插件身份仍是 `dsh-evolution`（`export const name`、`/dsh-evolution` 路由、`DSH_EVOLUTION_*` 环境变量）。

**方式 B：GitHub**

```bash
dsh plugin --profile web add github:veritaswiki/dsh-evolution
```

然后把包名加入该 profile 的 `dsh.profile.bundles`，重启 DSH。插件自己的 `cordis.patch.yml` 只插入本插件配置，默认关闭自动进化，不再修改全局技能目录描述上限。

**方式 C：配置文件**

不装 bundle，直接在 `~/.dsh/cordis.patch.yml` 写：

```yaml
- insert:
    - id: dsh-evolution
      name: '@veritaswiki/dsh-evolution'
      config:
        enabled: false
        mode: draft
```

**方式 D：源码**

```bash
git clone https://github.com/veritaswiki/dsh-evolution.git
dsh plugin --profile web add ./dsh-evolution
```

装好之后，`/evolution status` 应能看到技能根目录、模式、技能数、待审草稿数与账本条数。

### 从 `skill-evolution` 迁移

0.2.0 把插件改名为 `dsh-evolution`：

- 配置里的 `id` / `name` 改成 `dsh-evolution` / `@veritaswiki/dsh-evolution`。
- 旧的 `~/.dsh/state/skill-evolution-settings.json` 仍会被读取；下一次保存会写到 `dsh-evolution-settings.json`。
- 技能根目录、草稿、账本、`.usage.json` 的文件名没有变，已有数据不需要迁移。
- npm 旧包 `skill-evolution@0.1.1` 不会再更新；请改用 `@veritaswiki/dsh-evolution` 或 GitHub 安装。

### Before you enable it（启用前须知）

自动进化默认关闭（`enabled: false`）。每个实际复盘的回合会增加一次模型调用；宿主复盘 fork 使用只读工具时还可能继续调用模型。复盘模型会收到会话摘录，默认预算为 `maxMessages: 24` 条最近消息（另加更早消息的摘要），摘录总长度受 `maxChars: 24000` 字符限制。启用前请确认模型服务商的隐私与计费规则。默认 `mode: draft` 只把生成的技能内容写到 `~/.dsh/skills/.staging/`（或 `<skillsRoot>/.staging/`）；账本与遥测旁路文件也保存在技能根目录。提升到正式库需要显式操作。

确认费用与隐私影响后，在 Web UI 概览里一键开启，或在插件配置中设 `enabled: true`。关闭时不执行后台采集、复盘与 curator 维护；Web UI 和显式手动操作仍可使用。

### 可选的全局目录描述上限

如果需要缩短目录描述，可自行把下面的**显式选择、全局生效**片段加入 `~/.dsh/cordis.patch.yml`。它会修改**该 profile 内所有技能**的目录描述展示上限，而不只影响本插件生成的技能。bundle 不再自动应用它；插件自身对草稿描述的 80 字符校验是另一项独立规则。

```yaml
- id: tool-skill
  config:
    catalogDescriptionMaxLength: 80
```

---

## 配置

`cordis.patch.yml` 里的默认值与 `index.js` 的 Schemastery 定义一致：

| 键 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `enabled` | boolean | `false` | 是否启用自动采集、回合后复盘与 curator 维护 |
| `httpEnabled` | boolean | `true` | 是否启动独立 HTTP 服务；不影响宿主挂载路由 |
| `httpHost` | string | `"127.0.0.1"` | 独立服务监听地址；非回环地址必须配置 `httpToken` |
| `httpPort` | number | `18890` | 独立服务端口；可由 `DSH_EVOLUTION_PORT` 覆盖 |
| `httpToken` | string | `""` | 非空时每个 HTTP API 与手机 HTML 请求均须认证；静态 PWA 资源除外 |
| `skillsRoot` | string | `""`（→ `~/.dsh/skills`） | 技能根目录；草稿、账本、遥测都放这里 |
| `mode` | `"draft" \| "apply"` | `"draft"` | `draft` 只写 `.staging/`；`apply` 过闸后直接落盘 |
| `minTurnsBetween` | number | `1` | 两次复盘之间至少间隔多少个可复盘回合 |
| `minMinutesBetween` | number | `2` | 两次复盘之间至少间隔多少分钟 |
| `maxMessages` | number | `24` | 快照保留的最近消息条数 |
| `maxChars` | number | `24000` | 单次复盘快照字符上限 |
| `reviewTimeoutSeconds` | number | `180` | 单次复盘超时 |
| `reviewModel.provider` | string | `""` | 复盘专用模型 provider；留空继承当前会话模型 |
| `reviewModel.model` | string | `""` | 复盘专用模型名；留空继承当前会话模型 |
| `reviewModel.reasoningEffort` | string | `""` | 透传给宿主的 reasoning effort |
| `curatorEnabled` | boolean | `true` | 是否启用生命周期维护 |
| `consolidate` | boolean | `false` | 定时 curator 是否自动跑建伞合并 |
| `consolidateDryRun` | boolean | `true` | 建伞合并只出计划、不改盘 |
| `staleAfterDays` | number | `14` | 多少天未使用标记 `stale` |
| `archiveAfterDays` | number | `30` | 多少天未使用移入 `.archive/`（不删除） |

环境变量（全部可选）：

| 变量 | 作用 |
|---|---|
| `DSH_EVOLUTION_BASE_URL` | OpenAI-compatible 辅助端点（如 `https://host/v1`）。不设则复盘走宿主 subagent fork |
| `DSH_EVOLUTION_API_KEY` | 辅助端点的 Bearer token |
| `DSH_EVOLUTION_MODEL` | 辅助端点使用的模型名 |
| `DSH_EVOLUTION_PORT` | 覆盖独立手机端服务的 `httpPort` |
| `DSH_EVOLUTION_HOST` | 覆盖 `httpHost` |
| `DSH_EVOLUTION_TOKEN` | 覆盖 `httpToken` |
| `DSH_EVOLUTION_SKILLS_ROOT` | 覆盖 `skillsRoot` |
| `DSH_HOME` | DSH 主目录，默认 `~/.dsh` |

### 手机 HTTP 访问与 PWA

独立服务默认监听 `127.0.0.1:18890`，仅本机可达。`httpEnabled: false` 可关闭此监听器。修改 `httpEnabled`、`httpHost` 或 `httpPort` 后需重启插件；令牌修改在下次请求生效。挂载到宿主的 `/dsh-evolution` 路由由宿主 Connection 完成认证与 Host/Origin 检查，`httpToken` 只保护独立监听器；没有 Connection 服务的旧宿主上，挂载路由不再做插件令牌校验，请只在受信任宿主启用。

如需从 LAN 或 Tailscale 访问，先生成强令牌（例如 `openssl rand -hex 32`），写入 `httpToken`，并把监听地址改成电脑的 LAN/Tailscale IP（也可显式设 `0.0.0.0`）。非回环监听地址未配置令牌时拒绝启动，并记录警告。用户侧插件配置示例：

```yaml
- id: dsh-evolution
  config:
    httpEnabled: true
    httpHost: '0.0.0.0'
    httpPort: 18890
    httpToken: '<替换为自行生成的令牌>'
```

重启插件后，在手机打开 `http://<电脑的LAN或Tailscale-IP>:18890/dsh-evolution/mobile?token=<URL编码后的令牌>`。页面会把令牌作为 Bearer 请求头传给后续 API。设置令牌后，每个请求（包括 `/`、`/dsh-evolution` 和 `/dsh-evolution/mobile`）都必须带 `Authorization: Bearer <token>` 或 `?token=<token>`；`manifest.webmanifest`、`sw.js` 与图标不包含会话数据，允许匿名取用，以便安装 PWA。桌面 Web UI 也可在地址后加 `?token=<URL编码后的令牌>`。令牌先各自计算 SHA-256，再用 `crypto.timingSafeEqual` 比较等长摘要；缺失或错误均返回 401。状态与配置响应不会包含令牌。

把手机页面添加到主屏幕后以 standalone 模式打开。Service worker 只缓存静态壳，不缓存 API 响应；离线时打开会显示连接失败，不会展示过期草稿。

请把令牌 URL 当作密码保管，它可能留在浏览器历史中。普通 HTTP 不加密令牌与会话衍生数据；远程访问应使用 Tailscale 加密网络或 HTTPS 反向代理。宿主挂载路由依赖宿主自身登录；插件令牌只保护独立监听器，不叠加在宿主路由上。

### 命令与工具

`/evolution` 子命令：`brief [name]` / `drafts`、`refine <name> <批示>`、`approve <name> [批示]`（`promote` 同义；批示可选，省略即直接采纳）、`reject <name> [批示]`（`discard` 同义）、`ledger`、`skills`、`adopt <name>`、`disown <name>`、`rollback <id>`、`review`、`consolidate [--apply]`、`status`（默认）。

`evolution_review_center` 工具面向聊天端 / 手机端：`action` 取 `brief`、`interactive_review`（默认）、`refine`、`approve`、`reject`。

---

## 已知限制

- **npm 名称冲突**：npm 上 `dsh-evolution` 已被 `wycto/dsh-evolution` 占用，本项目发布为 `@veritaswiki/dsh-evolution`；插件身份、路由与环境变量仍是 `dsh-evolution`。
- **GitHub 仓库已改名为 `veritaswiki/dsh-evolution`**：旧链接会被 GitHub 重定向；外部收录目录（dsh-plugins.org / dshall.one / awesome-dsh-plugin）需要等它们重新抓取或刷新条目。
- **辅助通道需要你自己配**：不带任何网关地址或凭据。不设 `DSH_EVOLUTION_BASE_URL` 时复盘走宿主 subagent fork，走不了低延迟辅助模型那条路。
- **闸门挡不住「没价值」**：四道闸门只做静态检查（命名、frontmatter、禁词、体积），「这条经验值不值得记」仍由模型判断，草稿需要人看。
- **界面只有中文**：`locale/en.json` 只覆盖插件名与描述，工作台没有英文 UI。
- **交互卡片依赖宿主**：`evolution_review_center` 的卡片走宿主 `userQuestions` 服务；宿主没有这个服务时退化为返回中文简报文本，需要用户直接回复批示。
- **远程 HTTP 需显式配置**：默认只监听回环地址，LAN/Tailscale 暴露必须设置令牌；监听错误会记录日志。加密传输与宿主认证要求见手机访问说明。
- **`mode: apply` 会直接改正式技能库**：只对 `metadata.createdBy: agent` 的技能生效；切换时 UI 会二次确认，默认仍是 `draft`。
- **归档不释放磁盘**：移进 `.archive/`，要回收得自己删。
- **正文上限 24000 字符**：超了必须拆到 `references/`。

---

## 开发

```bash
npm test                # 189 个测试，含架构分层、HTTP 安全、驳回恢复、锚点补丁与 PWA 回归
npm run audit:parity    # 41 项能力对齐审计（37 项 Hermes 能力 + 4 项 DSH 独有）
npm run audit:prompts   # 两段提示词逐字节保真度（LESSON_LAYER_BLOCK / _DO_NOT_CAPTURE_BLOCK）
npm run audit:arch      # 12 项架构门禁（扁平打包、零循环依赖、L0–L4 分层 DAG、SSOT 与 UI 契约同步）
npm run sanitize        # 脱敏门禁，0 命中才通过
```

需要 Node ≥ 20.11（`tools/*.mjs` 用 `import.meta.dirname`），DSH 版本范围为 `>=0.2.2-rc.1 <0.3.0`。CI 会跑语法检查、全部 189 个测试、三道审计（能力对齐 / 提示词保真 / 架构门禁）和脱敏门禁。

### 能力对齐与审计

`npm run audit:parity` 逐项核对 Hermes 能力是否落地，并列出 4 项 DSH 独有能力；`npm run audit:prompts` 把 `lib/prompts.js` 里的两段提示词与 `vendor/hermes/background_review.py` 的原文逐字节比对（当前 2098 / 1690 字符全等）。

`vendor/hermes/` 是 Nous Research `hermes-agent` 的逐字副本（MIT），见 [`vendor/hermes/PROVENANCE.md`](./vendor/hermes/PROVENANCE.md)。

---
