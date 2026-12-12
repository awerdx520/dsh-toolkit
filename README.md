# dsh-toolkit

一个 DSH 插件承载多个小功能 —— **功能合集包**。目标是替代过去「一个小功能一个插件」的做法：装一次、开关在设置页、以后新增的功能也长在这个仓库里。

## 当前功能

| 功能 | 默认 | 迁移自 | 说明 |
| --- | --- | --- | --- |
| 活动 | 开 | — | 右下角浮动图标，点开后常驻（再点图标或按 Esc 关闭）。面板分两个可折叠区：**活动会话**列出所有工作区的会话（进行中/待查看，右上角带徽标），**后台命令**汇总所有会话只列长时间运行与高风险的作业；两个功能都关时图标自动消失。 |
| 底部信息 | 开 | `dsh-bottom-info-bar` | 输入框下方一行，只补原生底栏没有的信息：供应商与服务模型（modlens 包装路由显示原模型并带「视觉」标记）、本次 / 今日 / 30 天 / 累计花费（人民币元）、当前时间。上下文占用、输入输出 token、缓存命中、速度、首字延迟、轮次/步数已由 DSH 原生 ContextMeter 与「活动 / 用量」按钮显示，这里不再重复。点这一行在「完整 / 精简」之间切换（精简只留前 3 项）；设置页可勾选字段。花费由宿主在 `llm/stream` 的 usage 块上记账（`~/.dsh/dsh-toolkit/usage-ledger.jsonl`），按内置价格表折算，模型不在表里显示 `+` 并计入未定价 token；浏览器经 `/api/dsh-toolkit/usage` 只读汇总。 |
| 凭据设置 | 开 | `@local/dsh-credentials-settings` | 设置页「凭据」节：列出 `.credentials.yaml` 里所有引用名、哪些已配置、查看明文、写入新值、重命名、删除。点输入框直接编辑（查看明文后点击输入框即转入编辑），行尾 ✓ 保存、× 删除、铅笔改名称（回车提交，Esc 取消）：改名会读旧值写入新名再删旧名，失败时回滚，不会在两个名字下留同一份密钥；旧名称若仍被设置引用会保留在列表并提示。标题旁「刷新」重读全部，窗口重新获得焦点时也会自动重读。删除后该名称若仅来自本页或凭据库则整行消失，仍被设置文本引用的保留并提示。查看明文走一条仅回环的路由（`/api/credentials-plain/read`）。 |
| 图与流程图 | 开 | `dsh-plot-fence` | 对话里的 ` ```plot `（函数曲线，滚轮缩放 / 拖拽 / hover 读数）、` ```flow `（流程与架构图，自动分层、点击高亮上下游、全屏），外加 ` ```sequence `（时序）、` ```tree `（缩进树）、` ```er `（实体关系）、` ```gantt `（甘特）四种纯 HTML/CSS 围栏。一个开关管全部图种。 |
| 后台任务监控 | 开 | `dsh-jobs-monitor` | 对话页签汇总本会话正在运行的后台命令；所有会话的汇总并入上面的「活动」浮动面板，不再单独浮动。 |
| 重启 / 热重载 | 开 | `dsh-restart` | 账户菜单里的「重启」「关闭」、侧栏热重启与硬刷新按钮。具体命令与确认框在插件设置（`unit` / `restartMode` / `hotMode` 等）里。 |
| 命令面板 | 开 | — | `Ctrl`/`⌘`+`K` 打开：搜索会话（含还没打开的）并按关键词切换任意功能开关；`↑`/`↓` 选择，`↵` 执行，`Esc` 关闭。 |
| 补丁重放 | 开 | — | 设置页「补丁」区列出 `patches/` 下的脚本与修改时间，一键运行，输出就地展示 —— 升级 DSH 后重放本地修复不用再开终端。 |
| 代码块工具 | 开 | — | 每个代码块顶部显示语言与行数；超过 24 行的非流式代码可折叠。plot / flow / 图种 / math / diff 这些自身有渲染的块不处理。 |
| 会话标签 | 开 | — | 侧栏会话上右键「设置会话标签…」：输入文字并选 8 色之一，会话行上显示同色圆点；设置页里统一查看与清除。 |
| 客户端诊断 | 关 | — | 设置页「诊断」区：URL、UA、功能开关、自定义 CSS 长度、标签数量、最近几条前端错误，一键复制 —— 页面白屏或插件没加载时用来定位。 |
| 会话导出 | 开 | — | 侧栏会话上右键「导出 Markdown / 导出 HTML」：导出当前会话（含工具调用与结果）。宿主直接读 `~/.dsh/sessions/**/session.v4.jsonl.zstd`，不改动会话。 |
| 自定义 CSS | 关 | — | 设置页「自定义 CSS」区：注入任意样式（字体、间距、配色），保存即时生效，清空即移除。 |
| 锁定宽度 | 关 | — | 会话内容区左右两条手柄和侧栏手柄全部失效（拖动、滚轮调宽都拦掉），布局不会被误拖改变；设置页「锁定面板宽度」或 `Ctrl`/`⌘`+`K` 里切换。 |
| 插件诊断 | 开 | `@ragnoryok1/dsh-plugin-doctor` | 内置「插件」设置页新增「诊断」标签：列出加载失败、声明但未运行（失败更新留下的空壳）、无法从界面管理、已禁用和带版本警告的插件。 |
| 通知 | 开 | `dsh-notify` | 同一事件只走一条通道，不双弹。**浏览器开着时**用浏览器通知：审批请求带「允许一次 / 拒绝」按钮，点了就直接应答该审批；回复完成点开直达对应会话（仅后台标签页时提醒，可关）。**页面与浏览器都关了**（或从没授权过浏览器通知）自动退回 Windows 通知中心（WSL 主机）：审批带「打开处理」按钮——宿主拿不到审批应答权，按钮只负责把页面叫回来。设置页可选审批提醒 / 完成提醒 / 仅后台提醒，并显示当前生效通道；浏览器通知权限要在页面点一次「授权」。非 WSL 主机且浏览器没有通知权限时，通知静默。 |

每个功能都能在 **设置 → 功能合集** 里单独关闭；关闭后对应的界面立刻消失，不需要卸载插件，也不需要重启。

## 安装

仓库以 `link:` 装进 profile（改仓库里的文件立即生效，不用重装）：

```bash
cd ~/.dsh/profiles/web
pnpm add link:/home/thomas/Workspace/dsh-toolkit
```

然后在 `~/.dsh/profiles/web/package.json` 的 `dsh.profile.bundles` 里加上 `"dsh-toolkit"`，热重载：

```bash
curl -X POST http://127.0.0.1:3080/api/dsh-restart/hot
```

> `file:` 会把仓库**复制**进 node_modules，之后改仓库不再生效；用 `link:`。仓库自己的依赖（`js-yaml`、`@deepseek-ai/schemastery`）需要 `pnpm install`。

没有本地仓库、想直接跟 GitHub 时：

```bash
cd ~/.dsh/profiles/web
pnpm add github:awerdx520/dsh-toolkit
```

（`link:` 用于本地开发改一行生效；`github:` 用于其他机器，升级靠改 tag/重新 add。）

## 底部信息与花费账本

分工原则：原生底栏已有的（上下文占用、token、缓存命中、速度、轮次/步数）不重复，这里只补原生没有的供应商身份、花费与时间。

- 账本：`~/.dsh/dsh-toolkit/usage-ledger.jsonl`，一行一次对话请求（时间、会话、供应商、模型、输入 / 缓存读 / 缓存写 / 输出 token）。删掉即清零历史。
- 价格表在 `index.js` 的 `USAGE_PRICES`，单位是人民币元 / 百万 token，`peak` 与 `offpeak` 按北京时间工作日 09:00–12:00、14:00–18:00 切换。加模型直接加键，支持 `供应商:模型`、`供应商:模型名`、裸模型名三种写法。
- modlens 的 `modlens-<上游>` 包装路由会在 `llm/stream` 里再进一程上游调用：带 `via` 的那一程不记账，账本统一记到上游供应商；展示时去掉 `(modlens vision)` 后缀并标「视觉」，视觉层自身的开销暂不单独计。

## 会话导出与图种语法

导出与标签都在侧栏会话的右键菜单里（默认开，可关），标题栏上不加任何按钮。颜色与排版全部内联，HTML 是单文件；导出保留工具调用与结果，方便复盘。

```sequence
客户端 -> 网关: POST /login
网关 --> 服务: 校验凭据
服务 -> 客户端: 200 token
```

- `sequence`：`A -> B: 内容`，`-->` 画虚线，`: ` 后是消息文本。
- `tree`：每行一个节点，缩进表示层级，`- ` 前缀可有可无。
- `er`：`users ||--o{ orders : 下单`，中间连接符写什么都可以。
- `gantt`：`名称 : 5`，或 `名称 : 2, 5`（起始天, 持续天数）。

## 新增一个功能

1. 在 `client.js` 的 `FEATURES` 里加一条：`{ id, labelKey, hintKey, defaultEnabled }`。
2. 在 `ZH` / `EN` 字典里补 `feature.<id>.label` 与 `feature.<id>.hint`。
3. 在 `apply(ctx)` 里用 `ctx.slots.inject(...)` 挂载它，并把挂载逻辑包进 `isFeatureEnabled('<id>')` 判断 —— 参考「active-sessions」那一段：`ctx.effect` 里 `sync()` 根据开关状态注册/注销，`subscribeFeatureChanges(sync)` 让设置页的切换立即生效。
4. 需要宿主侧能力（文件、进程、服务）时，把实现写进 `index.js` 的 host 半，用 `ctx.inject(['webServer'], ...)` 而不是硬声明 `inject: ['webServer']` —— headless profile 没有 webServer，硬依赖会让插件在那里加载失败。

宿主侧功能的完整例子见 `index.js` 的 `applyWslNotify`：`detectWsl()` 判断后建实例、`ctx.effect` 订阅 `session/event`、`ctx.inject(['webServer'])` 只加路由，不在 `inject` 里硬声明。

约定：所有功能共用同一个 `settings.section`（id `dsh-toolkit`），新增功能只加行，不新增设置页。`client.js` 必须保持**单文件**：DSH 的客户端模块加载器只解析已注册模块与裸包名，不支持相对路径的多文件 import。

## 结构

```
package.json      # dsh.bundle → cordis.patch.yml，dsh.client → client.js
cordis.patch.yml  # 把本包装成一个 Loader 行
index.js          # Host 半：凭据明文路由 + 重启/热重载路由 + 会话导出与补丁路由 + 通知（浏览器 + Windows 兜底） + 用量账本
client.js         # 全部界面功能，免构建：window.__ModuleLoader__.load
wsl-toast.js      # Windows 通知渠道（浏览器不在时的兜底）：经 PowerShell 调 BurntToast / 本地 toast 桥（自 dsh-notify 移植）
wsl-toast.ps1     # 上面的 PowerShell 发送脚本
wsl-dbus-bridge.py # 无 BurntToast 时的本地回退（小窗口 + DBus）
patches/          # 对 DSH 内置包的本地修复（升级后需重放）
icon.svg          # 插件卡片图标
```

`client.js` 不需要构建：它直接用 `window.__ModuleLoader__.load` 注册工厂，只 `require('react')`。改完跑一次热重载、刷新页面即可看到效果。

## 补丁（`patches/`）

DSH 内置包在 npm 包里，手改只能落在 `node_modules`，升级即丢失。`patches/` 下保存可重放的修复：

| 脚本 | 目标 | 修复内容 |
| --- | --- | --- |
| `fix-plugin-inventory.mjs` | `@deepseek-ai/dsh-client-ui-settings-plugin-inventory` | ① `moduleShortName()` 遇到空/缺失的包名会抛错；② 卡片没有标题时退化为空身份，改为回退到 entryId。 |

升级 DSH 后执行一次（幂等，找不到锚点会报错退出）：

```bash
node patches/fix-plugin-inventory.mjs
```

## 开关存在哪里

开关状态在 **浏览器 localStorage**（key `dsh-toolkit.features.v1`）。这么存是因为 client 插件读不到宿主侧的插件 Config；代价是不跨设备同步。设置页底部也写明了这一点。

重启 / 热重载的配置（`unit`、命令、确认框、菜单文字等）走插件 Config，在 **设置 → 插件列表 → dsh-toolkit** 的配置里改。
