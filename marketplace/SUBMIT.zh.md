# 上传到 DSH 插件市场

DSH 插件市场（dshmarket / awesome-dsh-plugin）的收录方式是向公共目录提交一个条目 PR，而不是在网站后台上传压缩包。条目指向一个公开的 GitHub 仓库；仓库需要声明 `dsh.bundle`、带有 `dsh-plugin` topic，并且创建满 1 天。npm 发布不是收录的必要条件。

当前包已经包含 `dsh.bundle` 与 `cordis.patch.yml`，可以直接从仓库源码安装，不需要构建步骤。

当前源码版本：`0.1.9`。市场收录通过公共目录 PR 完成，已有提交见 [awesome-dsh-plugin#28300](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/28300)；早期发布版本为 `v0.1.5`、`v0.1.6`、`v0.1.7`、`v0.1.8`。

## 0. 一键自动发布（需要你的 GitHub 写权限）

`publish-github.mjs` 会通过 GitHub REST API 完成：按 `git ls-files` 读取 Git 跟踪的源码（正式发布前要求工作区没有未提交的修改或未跟踪的新文件，先 `git add` 并提交）、上传源码并设置 `dsh-plugin` 等 topic、创建当前版本的 Release、上传 tarball 与一键安装包。附件先在发布端计算 SHA-256，上传后再下载回读并逐字节校验；替换旧附件时保留备份名，新附件校验通过后才删除备份。仓库创建满 24 小时后，脚本会同步市场 fork 的提交分支，新建或刷新上游 PR；未满 24 小时则自动跳过市场步骤。支持 `--dry-run` 只预览（没有 token 也能读取公开远端信息）、`--skip-catalog` 只发仓库与 Release。需要本机能够访问 `api.github.com`，并确保 `git` 在 `PATH` 中。

1. 在 GitHub 创建一个 Classic PAT，勾选 `public_repo`（或 `repo`）；也可以使用对目标仓库与市场 fork 具有 Contents、Releases、Pull requests 写权限的 fine-grained token。不要使用他人的 token，也不要把 token 写进仓库。
2. 在项目根目录执行（`GITHUB_TOKEN` 只在当前终端会话中设置）：

```powershell
$env:GITHUB_TOKEN = 'github_pat_你的token'
node marketplace/publish-github.mjs
```

如果系统 PATH 中没有 `node`，使用 DSH 自带的运行时：

```powershell
$node = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
& $node marketplace/publish-github.mjs --dry-run
```

脚本结束时会打印源码仓库地址和 PR 地址。若仓库创建未满 24 小时，脚本会先完成仓库与 Release，再跳过市场步骤；等满 24 小时后重新运行即可刷新条目与 PR。以下第 1–3 步是等价的手动流程。

## 1. 发布源码仓库

把本目录提交到公开仓库 `dsh-auto-recovery`（不要提交 `node_modules` 和 `dist`）。将 `package.json` 的 `repository` 写成该仓库地址：

```json
"repository": {
  "type": "git",
  "url": "https://github.com/retbca-cyber/dsh-auto-recovery.git"
}
```

在 GitHub 仓库添加 topic：`dsh-plugin`。仓库创建后需等待至少 1 天再提交市场条目。

## 2. 提交市场条目

Fork `awesome-dsh-plugin/awesome-dsh-plugin`，`entry.template.yml` 已填入实际仓库地址，新增文件：

```text
data/plugins/retbca-cyber__dsh-auto-recovery.yml
```

条目包含中文简介、市场卡片位图 `assets/icon-180.png`，以及指向 `v0.1.9` Release 附件的 `tarball`。只改这一个文件，然后向上游 `main` 提交 PR。CI 会自动检查 manifest、仓库年龄、条目格式并生成 README；维护者审核代码和描述后合并，网站随后自动上线。

参考：[官方投稿指南](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md)

## 3. 可选：npm 发布

```sh
npm publish --access public
```

发布后确认 `https://registry.npmjs.org/dsh-auto-recovery` 的 `dist-tags.latest` 为 `0.1.9`，且 `dist.tarball` 可下载，再通知市场。若仓库挂载 GitHub Release，可把预先打包的 `dsh-auto-recovery-0.1.9.tgz` 上传为附件。
