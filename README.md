<div align="center">
  <img src="assets/banner-zh.png" width="880" alt="dsh-auto-recovery：报错、中断？让对话自己接上。">
  <h1>dsh-auto-recovery</h1>
  <p><strong>报错、断线、意外退出——让没说完的话，接着说。</strong></p>
  <p>为 DeepSeek Harness（DSH）而生的对话自动恢复插件：把中断的对话从悬崖边接回来，<br>再给你一个真正看得懂、管得住的可视化面板。</p>
  <p><a href="https://github.com/retbca-cyber/dsh-auto-recovery/releases/download/v0.1.9/dsh-auto-recovery-0.1.9-installer.zip"><strong>下载 Windows 一键安装包</strong></a> · <a href="#为什么值得装">先看它怎么用</a> · <a href="README.en.md">English</a></p>
</div>

> 一条红色报错，不该让一段进行到一半的对话戛然而止。

![10 秒演示：报错、断线、意外退出后，dsh-auto-recovery 先核对已有结果，再继续未完成的部分](docs/demo.gif)

<p align="center"><sub>10 秒演示：报错、断线、意外退出后，先核对已有结果，再继续未完成的部分。</sub></p>

![dsh-auto-recovery 的可视化设置页面](docs/settings-page.png)

<p align="center"><sub>设置页实机截图：总开关、恢复策略、退避节奏、统计与最近记录，都在一个面板里。</sub></p>

## 为什么值得装

### 1. 报错之后，不用你重新开口

模型请求失败、工具异常或一轮对话以 `error` 结束时，插件按指数退避自动发送续跑指令。第一次不用立刻重试，后面也不会把失败的请求刷成一片——每一次尝试都有上限。

### 2. 意外退出，也能把上下文接回来

崩溃、重启、进程退出……这些是不是就该自认倒霉？在设置中打开 **「意外中断后自动恢复」** 后，尚未结束的对话会在宿主恢复后重新接上。这个开关默认关闭，把决定权留给你。

### 3. 会接着做，但不会无脑重发

续跑指令会提醒模型：**先核对已有结果，再确认中断前工具调用的真实状态，只继续未完成的部分。** 已完成的对话、`max-tokens`、`blocked`、父任务取消，以及你刚刚发出的新消息，都会取消或取代已经排队的恢复。

### 4. 每一次续跑，都由你说了算

自动恢复默认最多尝试 2 次，到达上限就停下并记下原因，不会无限重发。报错恢复、意外中断恢复、手动停止恢复和子代理会话可以分别开关，重试节奏与续跑提示词也能随时调整。设置、统计与等待队列都保存在当前 DSH 配置档案，重启不丢。

## 一眼看懂的设置页

| 你会看到 | 它能做什么 |
|---|---|
| **总开关与状态** | 一键开启/暂停恢复，快速确认当前策略 |
| **恢复策略** | 分别控制报错恢复、意外中断恢复、手动停止恢复和子代理会话 |
| **重试节奏** | 设置最大次数、首次等待、最长等待、启动后等待，以及续跑指令（中英双语页面） |
| **统计与记录** | 查看已捕获错误、已捕获中断、恢复成功和已发续跑；查看等待队列与最近记录 |
| **立即恢复 / 清空记录** | 不用改配置文件，直接在界面操作 |

默认值：报错恢复开启，意外中断恢复关闭，最多自动恢复 2 次，首次等待 2000 ms，最长等待 30000 ms，启动后等待 2500 ms。设置、统计与队列保存在当前 DSH 配置档案的 `.dsh-auto-recovery/state.json`，重启不丢。

从 0.1.5 升级时，如果此前从未改动过任何设置，0.1.6 会自动采用新的 2 次默认值；已自定义过策略、提示词或重试次数的配置会保留原样。

## 安装：三步就能用

### 方式一：一键安装包（推荐，下载即用）

不需要命令行，不需要安装 Node.js 或 npm，也不用自己构建：

1. 打开 [v0.1.9 Release](https://github.com/retbca-cyber/dsh-auto-recovery/releases/tag/v0.1.9)，在 **Assets** 中下载 `dsh-auto-recovery-0.1.9-installer.zip`。
2. 解压后先保存工作，**完全退出 DeepSeek Harness**，再双击 **`一键安装.cmd`**。
3. 窗口提示“安装成功”后，重新打开 DeepSeek Harness，进入 **设置 → 自动恢复**。

安装器会自动寻找 DeepSeek Harness、它的配置档案和自带运行时，并在修改前备份配置；不会删除任何对话记录或恢复记录。

### 方式二：DSH 插件市场或本地包

- 收录后，可在 DSH 的 [插件市场](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 搜索 `dsh-auto-recovery` 一键安装。
- 也可以直接下载 `dsh-auto-recovery-0.1.9.tgz`，在 DSH 中打开 **插件 → 从文件/本地包安装**，选中压缩包即可，无需构建。安装后重启 DSH，进入 **设置 → 自动恢复**。

### 方式三：命令行（npm 发布后可用）

```sh
dsh plugin add dsh-auto-recovery@0.1.9
```

首次使用建议：

1. 保持「报错后自动恢复」开启，接受默认退避节奏。
2. 如果已经在使用官方 `dsh-session-auto-resume`，让本插件的「意外中断后自动恢复」保持关闭，避免同一会话被续跑两次。
3. 没有该冲突时，再按需打开意外中断恢复。

## 兼容性与边界

- 需要 DSH `>=0.2.3-alpha.1` 与 Node `>=22`。页面使用宿主的 `settings.section` 插槽和 HTTP 路由，不依赖私有 UI 组件。
- 「意外中断后自动恢复」默认关闭。它与官方 `dsh-session-auto-resume` 在用途上有重叠；同时开启时请只保留一个负责方。本插件另提供报错恢复、最大次数和可视化面板。
- 恢复的是**对话层面的继续执行**：它不会回滚已产生的工具副作用，不会恢复被删除的文件，也不能在模型服务本身不可用时保证续跑成功。涉及写文件、支付、发送消息等有副作用的工具，请在恢复后检查执行记录。
- 自动恢复会消耗模型额度。
- 恢复数据只允许当前 DSH 所有者读取或修改；插件不内置遥测，也不把恢复数据发送到第三方。续跑只通过当前 DSH 宿主进行。

## 常见问题

**“恢复成功”怎么算？**
自动恢复后的这一轮正常完成，才算恢复成功。

**手动停止会恢复吗？**
默认不会。只有你在设置页明确打开「手动停止后也恢复」，它才会被视为可恢复的中断。

**后台子代理也会被恢复吗？**
默认忽略子代理会话。关闭「忽略子代理会话」后才会处理它们。

**为什么我重启后没恢复？**
检查是否开启了「意外中断后自动恢复」，以及该对话是否属于完成、取消、子代理或手动停止等受保护状态。具体原因会出现在设置页的记录和等待队列里。

## 开发与验证

纯 ESM、无需构建。宿主代码位于 `lib/`，客户端 bundle 位于 `client/`，测试位于 `test/`。

```sh
pnpm install --frozen-lockfile
pnpm test                     # 设置校验、状态修复、退避、重试上限与客户端注册
pnpm run check                # 语法检查 + 完整测试
pnpm pack --pack-destination dist
pnpm run pack:installer       # Windows 一键安装包
```

每次推送到 `main` 或提交 PR 时，GitHub Actions 会在 Ubuntu 与 Windows 上安装锁定依赖、运行完整测试，并构建 tarball（Windows 额外构建一键安装包）。

## 参与和反馈

遇到问题可以先看 [Issues](https://github.com/retbca-cyber/dsh-auto-recovery/issues)，使用交流欢迎来 [Discussions](https://github.com/retbca-cyber/dsh-auto-recovery/discussions)。如果这个插件帮你少重来一次，欢迎点个 Star 或把它分享给同样在用 DSH 的朋友。

## 许可证

[MIT](LICENSE)
