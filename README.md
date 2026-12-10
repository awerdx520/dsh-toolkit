# dsh-toolkit

一个 DSH 插件承载多个小功能 —— **功能合集包**。目标是替代过去「一个小功能一个插件」的做法：装一次、开关在设置页、以后新增的功能也长在这个仓库里。

## 当前功能

| 功能 | 默认 | 迁移自 | 说明 |
| --- | --- | --- | --- |
| 活动 | 开 | — | 右下角浮动图标，点开后常驻（再点图标或按 Esc 关闭）。面板分两个可折叠区：**活动会话**列出所有工作区的会话（进行中/待查看，右上角带徽标），**后台命令**汇总所有会话只列长时间运行与高风险的作业；两个功能都关时图标自动消失。 |
| 凭据设置 | 开 | `@local/dsh-credentials-settings` | 设置页「凭据」节：列出 `.credentials.yaml` 里所有引用名、哪些已配置、查看明文、写入新值、删除。查看明文走一条仅回环的路由（`/api/credentials-plain/read`）。 |
| plot / flow 图 | 开 | `dsh-plot-fence` | 对话里的 ` ```plot `（函数曲线，滚轮缩放 / 拖拽 / hover 读数）与 ` ```flow `（流程与架构图，自动分层、点击高亮上下游、全屏）。 |
| 后台任务监控 | 开 | `dsh-jobs-monitor` | 对话页签汇总本会话正在运行的后台命令；所有会话的汇总并入上面的「活动」浮动面板，不再单独浮动。 |
| 重启 / 热重载 | 开 | `dsh-restart` | 账户菜单里的「重启」「关闭」、侧栏热重启与硬刷新按钮。具体命令与确认框在插件设置（`unit` / `restartMode` / `hotMode` 等）里。 |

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

## 新增一个功能

1. 在 `client.js` 的 `FEATURES` 里加一条：`{ id, labelKey, hintKey, defaultEnabled }`。
2. 在 `ZH` / `EN` 字典里补 `feature.<id>.label` 与 `feature.<id>.hint`。
3. 在 `apply(ctx)` 里用 `ctx.slots.inject(...)` 挂载它，并把挂载逻辑包进 `isFeatureEnabled('<id>')` 判断 —— 参考「active-sessions」那一段：`ctx.effect` 里 `sync()` 根据开关状态注册/注销，`subscribeFeatureChanges(sync)` 让设置页的切换立即生效。
4. 需要宿主侧能力（文件、进程、服务）时，把实现写进 `index.js` 的 host 半，用 `ctx.inject(['webServer'], ...)` 而不是硬声明 `inject: ['webServer']` —— headless profile 没有 webServer，硬依赖会让插件在那里加载失败。

约定：所有功能共用同一个 `settings.section`（id `dsh-toolkit`），新增功能只加行，不新增设置页。`client.js` 必须保持**单文件**：DSH 的客户端模块加载器只解析已注册模块与裸包名，不支持相对路径的多文件 import。

## 结构

```
package.json      # dsh.bundle → cordis.patch.yml，dsh.client → client.js
cordis.patch.yml  # 把本包装成一个 Loader 行
index.js          # Host 半：凭据明文路由 + 重启/停止/热重载路由
client.js         # 全部界面功能，免构建：window.__ModuleLoader__.load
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
