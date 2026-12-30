#!/usr/bin/env node
/**
 * Publish dsh-auto-recovery to GitHub and open the awesome-dsh-plugin listing PR.
 * Requires a GitHub token with public repository + fork + pull-request access:
 *   GITHUB_TOKEN=... node marketplace/publish-github.mjs
 * Classic PAT scope: public_repo (repo also works). Optional: GITHUB_OWNER to
 * override the account returned by GET /user.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const token = process.env.GITHUB_TOKEN
if (!token) {
  console.error('Missing GITHUB_TOKEN. Create a classic PAT with public_repo scope, then rerun.')
  process.exit(1)
}
const repoName = 'dsh-auto-recovery'
const upstreamOwner = 'awesome-dsh-plugin'
const upstreamRepo = 'awesome-dsh-plugin'
const upstream = `${upstreamOwner}/${upstreamRepo}`
const api = 'https://api.github.com'

async function github (method, route, body, allow = []) {
  const response = await fetch(route.startsWith('http') ? route : `${api}${route}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      'user-agent': 'dsh-auto-recovery-publisher',
      'x-github-api-version': '2022-11-28',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let data
  try { data = text ? JSON.parse(text) : undefined } catch { data = text }
  if (!response.ok && !allow.includes(response.status)) {
    const detail = typeof data === 'object' && data?.message ? data.message : String(data || response.statusText)
    throw new Error(`${method} ${route} -> ${response.status}: ${detail}`)
  }
  return { status: response.status, data }
}

async function exists (route) {
  const result = await github('GET', route, undefined, [404])
  return result.status === 200 ? result.data : null
}

function walk (dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git', '.dsh-auto-recovery'].includes(entry.name)) continue
    const absolute = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(absolute, out)
    else if (entry.isFile()) out.push(absolute)
  }
  return out
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const me = (await github('GET', '/user')).data
const owner = process.env.GITHUB_OWNER || me.login
if (!owner) throw new Error('Could not determine GitHub login; set GITHUB_OWNER.')
const repoUrl = `https://github.com/${owner}/${repoName}`
const repoApi = `/repos/${owner}/${repoName}`
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = manifest.version
const tag = `v${version}`
const assetName = `${repoName}-${version}.tgz`
console.log(`GitHub account: ${owner}; target repository: ${repoUrl}`)

let repo = await exists(repoApi)
const repoDescription = '别让一句报错，清空一场好对话。为 DeepSeek Harness 打造的对话自动恢复插件：报错、断线、意外退出后自动续跑，指数退避与次数上限；先核对再继续，避免重复操作，附可视化设置面板。'
if (!repo) {
  repo = (await github('POST', '/user/repos', {
    name: repoName,
    description: repoDescription,
    homepage: '',
    private: false,
    has_issues: true,
    has_wiki: false,
    auto_init: false,
  })).data
  console.log(`Created ${repoUrl}`)
} else {
  repo = (await github('PATCH', repoApi, { description: repoDescription })).data
  console.log('Repository already exists; refreshed description.')
}

const rootContents = await github('GET', `${repoApi}/contents/`, undefined, [404])
if (rootContents.status === 404 || (Array.isArray(rootContents.data) && rootContents.data.length === 0)) {
  const files = walk(root)
  const branch = repo.default_branch || 'main'
  for (let i = 0; i < files.length; i += 1) {
    const absolute = files[i]
    const relative = path.relative(root, absolute).replaceAll('\\', '/')
    let text = fs.readFileSync(absolute, 'utf8')
    if (relative === 'package.json') {
      const manifest = JSON.parse(text)
      manifest.repository = { type: 'git', url: `${repoUrl}.git` }
      manifest.homepage = `${repoUrl}#readme`
      manifest.bugs = { url: `${repoUrl}/issues` }
      text = `${JSON.stringify(manifest, null, 2)}\n`
    }
    const body = {
      message: `Add ${relative}`,
      content: Buffer.from(text, 'utf8').toString('base64'),
    }
    if (i > 0) body.branch = branch
    await github('PUT', `${repoApi}/contents/${relative.split('/').map(encodeURIComponent).join('/')}`, body)
    console.log(`Uploaded ${relative}`)
  }
  repo = (await github('GET', repoApi)).data
} else {
  console.log('Repository is not empty; leaving existing source files untouched.')
}

await github('PUT', `${repoApi}/topics`, {
  names: [
    'dsh-plugin',
    'deepseek',
    'deepseek-harness',
    'dsh',
    'auto-recovery',
    'auto-resume',
    'conversation-recovery',
    'reliability',
    'settings-ui',
  ],
})

// Attach the prebuilt tarball to a GitHub Release so the catalog can point at it.
const tarballPath = path.join(root, 'dist', assetName)
if (!fs.existsSync(tarballPath)) {
  throw new Error(`Missing release tarball: ${tarballPath}. Run pnpm pack first.`)
}
let release = await exists(`${repoApi}/releases/tags/${encodeURIComponent(tag)}`)
if (!release) {
  release = (await github('POST', `${repoApi}/releases`, {
    tag_name: tag,
    target_commitish: repo.default_branch || 'main',
    name: `${repoName} ${tag} — 报错、断线、意外退出，让对话自己接着说`,
    body: [
      '### 别让一句报错，清空一场好对话',
      '',
      '**dsh-auto-recovery** 为 DeepSeek Harness 打造：报错或意外中断后自动续跑，带指数退避、次数上限、先核对后继续，以及一个中英双语可视化面板。',
      '',
      '### 亮点',
      '',
      '- 报错后按指数退避自动续跑，可配置最大尝试次数，不会无限重发。',
      '- 可选意外中断恢复：崩溃、重启、断连或 hook 中断后接回未完成的对话；手动停止默认保持停止。',
      '- 续跑前先核对已有结果和中断前工具调用的真实状态，只继续未完成的部分。',
      '- 可视化设置页：总开关、恢复策略、重试节奏、提示词、等待队列、最近记录、立即恢复。',
      '',
      '### 一键安装（推荐）',
      '',
      `1. 先完全退出 DeepSeek Harness。`,
      `2. 下载 \`${repoName}-${version}-installer.zip\`，解压并双击 \`一键安装.cmd\`。`,
      '3. 按窗口提示完成，重新打开 DeepSeek Harness，进入 **设置 → 自动恢复**。',
      '',
      `也可以下载 \`${assetName}\`，在 DSH 中打开 **插件 → 从文件/本地包安装**；市场收录后可直接在插件市场搜索 \`${repoName}\` 安装。`,
      '',
      '需要 DSH `>=0.2.3-alpha.1` 与 Node `>=22`。',
      '',
      `Full changelog: [CHANGELOG.md](https://github.com/${owner}/${repoName}/blob/${repo.default_branch || 'main'}/CHANGELOG.md)`,
    ].join('\n'),
  })).data
  console.log(`Created release ${tag}`)
}
const assets = (await github('GET', `${repoApi}/releases/${release.id}/assets`)).data
const installerName = `${repoName}-${version}-installer.zip`
const installerPath = path.join(root, 'dist', installerName)
const releaseAssets = [
  { name: assetName, file: tarballPath, type: 'application/gzip' },
  { name: installerName, file: installerPath, type: 'application/zip' },
]
for (const item of releaseAssets) {
  if (!fs.existsSync(item.file)) {
    throw new Error(`Missing release asset: ${item.file}. Run pnpm pack and pnpm run pack:installer first.`)
  }
  if (Array.isArray(assets) && assets.some(asset => asset.name === item.name)) continue
  const uploadUrl = `https://uploads.github.com/repos/${owner}/${repoName}/releases/${release.id}/assets?name=${encodeURIComponent(item.name)}`
  const response = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'content-type': item.type,
      'user-agent': 'dsh-auto-recovery-publisher',
      'x-github-api-version': '2022-11-28',
    },
    body: fs.readFileSync(item.file),
  })
  if (!response.ok) throw new Error(`Upload release asset -> ${response.status}: ${await response.text()}`)
  console.log(`Uploaded release asset ${item.name}`)
}

const ageHours = (Date.now() - Date.parse(repo.created_at)) / 3600000
console.log(`Repository age: ${ageHours.toFixed(2)} hours (catalog gate requires at least 24 hours).`)

// Fork the curated catalog and wait for GitHub to finish preparing it.
let fork = await exists(`/repos/${owner}/${upstreamRepo}`)
if (!fork) {
  await github('POST', `/repos/${upstream}/forks`, { default_branch_only: true }, [202])
  for (let i = 0; i < 30 && !fork; i += 1) {
    await sleep(3000)
    fork = await exists(`/repos/${owner}/${upstreamRepo}`)
  }
}
if (!fork) throw new Error('Fork was not ready after 90 seconds; rerun the script.')

const upstreamMain = (await github('GET', `/repos/${upstream}/git/ref/heads/main`)).data.object.sha
const branch = 'add-dsh-auto-recovery'
const forkApi = `/repos/${owner}/${upstreamRepo}`
const branchRef = `/git/ref/heads/${encodeURIComponent(branch)}`
const existingBranch = await exists(`${forkApi}${branchRef}`)
if (!existingBranch) {
  await github('POST', `${forkApi}/git/refs`, { ref: `refs/heads/${branch}`, sha: upstreamMain })
} else {
  console.log('Submission branch already exists on the fork; updating it.')
}

const entryPath = `data/plugins/${owner}__${repoName}.yml`
const entry = [
  `url: ${repoUrl}`,
  `name: ${owner}/${repoName}`,
  'category: workflow',
  'description:',
  '  en: Let a good conversation survive an error. Auto-resume DSH turns after failures or unexpected interruptions with capped backoff, verify-first safeguards and a visual control panel.',
  '  zh: 别让一句报错清空一场好对话。报错或意外中断后自动续跑，指数退避、次数上限；先核对已有结果再继续，避免重做与重复操作，并配有可视化设置面板。',
  `icon: https://raw.githubusercontent.com/${owner}/${repoName}/main/assets/icon-180.png`,
  `tarball: https://github.com/${owner}/${repoName}/releases/download/${tag}/${assetName}`,
  '',
].join('\n')
const encodedEntryPath = entryPath.split('/').map(encodeURIComponent).join('/')
const existingEntry = await exists(`${forkApi}/contents/${encodedEntryPath}?ref=${encodeURIComponent(branch)}`)
const putEntry = {
  message: `Add ${repoName} to the plugin catalog`,
  content: Buffer.from(entry, 'utf8').toString('base64'),
  branch,
}
if (existingEntry?.sha) putEntry.sha = existingEntry.sha
await github('PUT', `${forkApi}/contents/${encodedEntryPath}`, putEntry)
console.log(`Wrote ${entryPath} on ${owner}:${branch}`)

const existingPrs = await github('GET', `/repos/${upstream}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`)
let pr = Array.isArray(existingPrs.data) ? existingPrs.data[0] : undefined
if (!pr) {
  const body = [
    '## 别让一句报错，清空一场好对话',
    '',
    '思路正顺、代码改到一半、长任务还在跑——一行红色报错，或一次意外退出，整段对话就停在了那里。',
    '',
    `**${repoName}** 是为 DeepSeek Harness（DSH）打造的对话自动恢复插件。它会等会话稳定，再把对话接回正轨；不是机械重发，而是先让模型核对已有结果和中断前工具调用的真实状态，只继续没完成的部分。`,
    '',
    '### 为什么值得装',
    '',
    '- **报错，不再打断思路**：按指数退避自动续跑，可设置最大尝试次数。',
    '- **意外退出，也能把上下文接回来**：崩溃、重启、断连或 hook 中断后，未完成的对话会在宿主恢复后继续；默认关闭。',
    '- **会接着做，但不会鲁莽重做**：先核对已有结果与工具调用的真实状态，只继续未完成的部分。',
    '- **看得见，也管得住**：总开关、恢复策略、退避节奏、提示词、等待队列、最近记录与立即恢复，都在中英双语设置面板里。',
    '- **数据留在本机**：不内置遥测，恢复接口仅允许本机所有者访问。',
    '',
    '### 安装',
    '',
    `- 下载 [一键安装包](https://github.com/${owner}/${repoName}/releases/download/${tag}/${repoName}-${version}-installer.zip)，解压后双击 \`一键安装.cmd\`。`,
    `- 或在 DSH 中打开 **插件 → 从文件/本地包安装**，选择 [dsh-auto-recovery-${version}.tgz](https://github.com/${owner}/${repoName}/releases/download/${tag}/${assetName})。`,
    '',
    '### 验证',
    '',
    '- 27 项自动测试全部通过：设置校验、状态修复、退避、重试上限、客户端注册与集成流程。',
    '- 一键安装器已在隔离的 DSH 配置档案中完成安装、启用 bundle 与结果校验。',
    '- 源码与完整说明：https://github.com/retbca-cyber/dsh-auto-recovery',
  ].join('\n')
  const created = await github('POST', `/repos/${upstream}/pulls`, {
    title: `新增 ${repoName}：报错、断线、意外退出，让对话自己接着说`,
    head: `${owner}:${branch}`,
    base: 'main',
    body,
  }, [422])
  if (created.status === 422) {
    const retry = await github('GET', `/repos/${upstream}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`)
    pr = Array.isArray(retry.data) ? retry.data[0] : undefined
    if (!pr) throw new Error(`PR creation failed: ${JSON.stringify(created.data)}`)
  } else {
    pr = created.data
  }
}

console.log(`Repository: ${repoUrl}`)
console.log(`Catalog PR: ${pr.html_url}`)
if (ageHours < 24) {
  console.log(`NOTE: the catalog gate checks that the repository is at least 24 hours old; this PR may stay red until ${new Date(Date.parse(repo.created_at) + 86400000).toISOString()} then be rechecked automatically.`)
}
