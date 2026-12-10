# dsh-toolkit

一个 DSH 插件承载多个小功能 —— **功能合集包**。目标是替代过去「一个小功能一个插件」的做法：装一次、开关在设置页、以后新增的功能也长在这个仓库里。

## 当前功能

| 功能 | 默认 | 说明 |
| --- | --- | --- |
| 活动会话（Active sessions） | 开 | 右下角浮动图标。点开分两组列出**所有工作区正在运行的会话**（绿点）与**已完成但还没打开查看的会话**（红点计数），点任意一条直接切过去。 |

每个功能都能在 **设置 → 功能合集** 里单独关闭；关闭后对应的界面立刻消失，不需要卸载插件，也不需要重启。

## 安装

```bash
cd ~/.dsh/profiles/web
pnpm add file:/home/thomas/Workspace/dsh-toolkit
```

然后在 `~/.dsh/profiles/web/package.json` 的 `dsh.profile.bundles` 里加上 `"dsh-toolkit"`，热重载：

```bash
curl -X POST http://127.0.0.1:3080/api/dsh-restart/hot
```

## 新增一个功能

1. 在 `client.js` 的 `FEATURES` 里加一条：`{ id, labelKey, hintKey, defaultEnabled }`。
2. 在 `ZH` / `EN` 字典里补 `feature.<id>.label` 与 `feature.<id>.hint`。
3. 在 `apply(ctx)` 里用 `ctx.slots.inject(...)` 挂载它，并把挂载逻辑包进 `isFeatureEnabled('<id>')` 判断 —— 参考「active-sessions」那一段：`ctx.effect` 里 `sync()` 根据开关状态注册/注销，`subscribeFeatureChanges(sync)` 让设置页的切换立即生效。
4. 需要宿主侧能力（文件、进程、服务）时，再把实现写进 `index.js` 的 host 半，并在 `apply` 里访问对应 service。

约定：所有功能共用同一个 `settings.section`（id `dsh-toolkit`），新增功能只加行，不新增设置页。

## 结构

```
package.json      # dsh.bundle → cordis.patch.yml，dsh.client → client.js
cordis.patch.yml  # 把本包装成一个 Loader 行
index.js          # Host 半（目前为空实现）
client.js         # 全部界面功能，免构建：window.__ModuleLoader__.load
icon.svg          # 插件卡片图标
```

`client.js` 不需要构建：它直接用 `window.__ModuleLoader__.load` 注册工厂，只 `require('react')`。改完 `client.js` 跑一次热重载、刷新页面即可看到效果。

## 开关存在哪里

开关状态在 **浏览器 localStorage**（key `dsh-toolkit.features.v1`）。这么存是因为 client 插件读不到宿主侧的插件 Config；代价是不跨设备同步。设置页底部也写明了这一点。
