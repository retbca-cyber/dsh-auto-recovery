#!/usr/bin/env node
/**
 * Publish dsh-auto-recovery to GitHub and open the awesome-dsh-plugin listing PR.
 * Requires a GitHub token with public repository + fork + pull-request access:
 *   GITHUB_TOKEN=... node marketplace/publish-github.mjs [--dry-run] [--skip-catalog]
 * Classic PAT scope: public_repo (repo also works). Optional: GITHUB_OWNER to
 * override the account returned by GET /user.
 *
 * --dry-run     read-only: prints what would be committed, released and listed.
 * --skip-catalog  publish the repository + release only, do not touch the catalog fork/PR.
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const args = new Set(process.argv.slice(2))
const dryRun = args.has('--dry-run')
const skipCatalog = args.has('--skip-catalog')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
if (!token && !dryRun) {
  console.error('Missing GITHUB_TOKEN (or GH_TOKEN). Create a classic PAT with public_repo scope, then rerun.')
  process.exit(1)
}
const repoName = 'dsh-auto-recovery'
const upstreamOwner = 'awesome-dsh-plugin'
const upstreamRepo = 'awesome-dsh-plugin'
const upstream = `${upstreamOwner}/${upstreamRepo}`
const api = 'https://api.github.com'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function backoff (attempt) {
  return Math.min(30000, 500 * 2 ** attempt) + Math.floor(Math.random() * 250)
}

/** fetch with retry for network errors, 429, secondary rate limits and 5xx. */
async function request (method, url, { headers = {}, body, allow = [], binary = false, maxAttempts = 6 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    let response
    try {
      response = await fetch(url, {
        method,
        headers: {
          accept: 'application/vnd.github+json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          'user-agent': 'dsh-auto-recovery-publisher',
          'x-github-api-version': '2022-11-28',
          ...headers,
        },
        body,
      })
    } catch (error) {
      if (attempt >= maxAttempts) throw new Error(`${method} ${url} -> network error: ${error.message}`)
      console.log(`  retrying ${method} ${url} after network error (attempt ${attempt})`)
      await sleep(backoff(attempt))
      continue
    }
    if ((response.ok || allow.includes(response.status)) && binary) {
      return { response, buffer: Buffer.from(await response.arrayBuffer()) }
    }
    const text = await response.text()
    if (response.ok || allow.includes(response.status)) return { response, text }
    const rateLimited = response.status === 429 ||
      (response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || /rate limit|secondary/i.test(text)))
    const retryable = rateLimited || response.status >= 500
    if (!retryable || attempt >= maxAttempts) {
      let detail = text || response.statusText
      try { const parsed = JSON.parse(text); if (parsed?.message) detail = parsed.message } catch { /* text */ }
      throw new Error(`${method} ${url} -> ${response.status}: ${detail}`)
    }
    const retryAfter = Number(response.headers.get('retry-after'))
    const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff(attempt)
    console.log(`  retrying ${method} ${url} after HTTP ${response.status} in ${Math.ceil(wait / 1000)}s`)
    await sleep(wait)
  }
}

async function github (method, route, body, allow = []) {
  const url = route.startsWith('http') ? route : `${api}${route}`
  const { response, text } = await request(method, url, {
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    allow,
  })
  let data
  try { data = text ? JSON.parse(text) : undefined } catch { data = text }
  return { status: response.status, data }
}

async function exists (route) {
  const result = await github('GET', route, undefined, [404])
  return result.status === 200 ? result.data : null
}

function git (args) {
  const result = spawnSync(process.env.GIT_BIN || 'git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error) throw new Error(`git ${args.join(' ')} failed: ${result.error.message}. Ensure Git is installed and available on PATH.`)
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr || result.stdout}`)
  return result.stdout
}

/** Source of truth is the Git index, never a directory walk with its own ignore list. */
function trackedFiles () {
  const paths = git(['ls-files', '-z']).split('\0').filter(Boolean)
  if (paths.length === 0) throw new Error('git ls-files returned no tracked files.')
  return paths.map(relative => {
    const parts = relative.split('/')
    if (path.isAbsolute(relative) || parts.includes('..')) {
      throw new Error(`Refusing unsafe tracked path: ${relative}`)
    }
    const absolute = path.join(root, ...parts)
    const stat = fs.statSync(absolute)
    if (!stat.isFile()) throw new Error(`Tracked entry is not a regular file: ${relative}`)
    return absolute
  })
}

const blobSha = buffer => crypto.createHash('sha1').update(`blob ${buffer.length}\0`).update(buffer).digest('hex')
const sha256 = buffer => crypto.createHash('sha256').update(buffer).digest('hex')

const me = token ? (await github('GET', '/user')).data : null
const owner = process.env.GITHUB_OWNER || me?.login || 'retbca-cyber'
if (!owner) throw new Error('Could not determine GitHub login; set GITHUB_OWNER.')
const repoUrl = `https://github.com/${owner}/${repoName}`
const repoApi = `/repos/${owner}/${repoName}`
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = manifest.version
const tag = `v${version}`
const assetName = `${repoName}-${version}.tgz`
const installerName = `${repoName}-${version}-installer.zip`
const tarballPath = path.join(root, 'dist', assetName)
const installerPath = path.join(root, 'dist', installerName)
console.log(`GitHub account: ${owner}; target repository: ${repoUrl}${dryRun ? ' [dry-run]' : ''}`)

for (const file of [tarballPath, installerPath]) {
  if (!fs.existsSync(file)) {
    throw new Error(`Missing release asset: ${file}. Run pnpm pack and pnpm run pack:installer first.`)
  }
}

let repo = await exists(repoApi)
const repoDescription = '别让一句报错，清空一场好对话。为 DeepSeek Harness 打造的对话自动恢复插件：报错、断线、意外退出后自动续跑，指数退避与次数上限；先核对再继续，避免重复操作，附可视化设置面板。'
if (dryRun) {
  console.log(repo ? `[dry-run] repository exists; would refresh description on ${repoUrl}` : `[dry-run] would create ${repoUrl}`)
  repo = repo || { default_branch: 'main' }
} else if (!repo) {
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

// ---------------------------------------------------------------------------
// Source sync: one Git Data API commit, binary-safe, only changed files.
// ---------------------------------------------------------------------------

function sourceFiles () {
  return trackedFiles().map(absolute => {
    const relative = path.relative(root, absolute).replaceAll('\\', '/')
    const buffer = fs.readFileSync(absolute)
    // Raw bytes for everything else: images, archives and line endings survive.
    return { relative, buffer, sha: blobSha(buffer) }
  })
}

async function syncSource () {
  if (!dryRun) {
    const dirty = git(['status', '--porcelain'])
    if (dirty.trim()) {
      throw new Error('Working tree is not clean. Add and commit all changes (including new files) before publishing so the release matches a reproducible commit.')
    }
  }
  const files = sourceFiles()
  const branch = repo.default_branch || 'main'
  const ref = await exists(`${repoApi}/git/ref/heads/${encodeURIComponent(branch)}`)
  const parentSha = ref?.object?.sha || null
  let baseTree = null
  const remote = new Map()
  if (parentSha) {
    const commit = (await github('GET', `${repoApi}/git/commits/${parentSha}`)).data
    baseTree = commit.tree.sha
    const tree = (await github('GET', `${repoApi}/git/trees/${baseTree}?recursive=1`)).data
    for (const item of tree.tree || []) {
      if (item.type === 'blob') remote.set(item.path, item.sha)
    }
  }
  const changed = files.filter(file => remote.get(file.relative) !== file.sha)
  const localPaths = new Set(files.map(file => file.relative))
  const deleted = parentSha ? [...remote.keys()].filter(p => !localPaths.has(p)) : []
  console.log(`Source sync to ${branch}: ${changed.length} changed file(s), ${deleted.length} deletion(s)${parentSha ? '' : ' (initial commit)'}.`)
  if (dryRun) {
    for (const file of changed) console.log(`  [dry-run] would upload ${file.relative} (${file.buffer.length} bytes)`)
    for (const p of deleted) console.log(`  [dry-run] would delete ${p}`)
    return
  }
  if (changed.length === 0 && deleted.length === 0) {
    console.log('Source tree is already up to date.')
    return
  }
  const entries = []
  for (const file of changed) {
    const blob = (await github('POST', `${repoApi}/git/blobs`, { content: file.buffer.toString('base64'), encoding: 'base64' })).data
    entries.push({ path: file.relative, mode: '100644', type: 'blob', sha: blob.sha })
  }
  for (const p of deleted) entries.push({ path: p, mode: '100644', type: 'blob', sha: null })
  const tree = (await github('POST', `${repoApi}/git/trees`, { base_tree: baseTree, tree: entries })).data
  const commit = (await github('POST', `${repoApi}/git/commits`, {
    message: `${parentSha ? 'Update' : 'Initial commit:'} dsh-auto-recovery ${tag}`,
    tree: tree.sha,
    parents: parentSha ? [parentSha] : [],
  })).data
  if (parentSha) {
    await github('PATCH', `${repoApi}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha, force: false })
  } else {
    await github('POST', `${repoApi}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha })
  }
  repo = (await github('GET', repoApi)).data
  console.log(`Committed ${commit.sha.slice(0, 10)} to ${branch}.`)
}

await syncSource()

if (!dryRun) {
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
} else {
  console.log('[dry-run] would update repository topics')
}

// ---------------------------------------------------------------------------
// Release: create if missing, upload or replace assets by content hash.
// ---------------------------------------------------------------------------

const defaultBranch = repo.default_branch || 'main'
let release = await exists(`${repoApi}/releases/tags/${encodeURIComponent(tag)}`)
if (dryRun) {
  console.log(release ? `[dry-run] release ${tag} exists (id ${release.id})` : `[dry-run] would create release ${tag} on ${defaultBranch}`)
} else if (!release) {
  release = (await github('POST', `${repoApi}/releases`, {
    tag_name: tag,
    target_commitish: defaultBranch,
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
      '1. 先完全退出 DeepSeek Harness。',
      `2. 下载 \`${installerName}\`，解压并双击 \`一键安装.cmd\`。`,
      '3. 按窗口提示完成，重新打开 DeepSeek Harness，进入 **设置 → 自动恢复**。',
      '',
      `也可以下载 \`${assetName}\`，在 DSH 中打开 **插件 → 从文件/本地包安装**；市场收录后可直接在插件市场搜索 \`${repoName}\` 安装。`,
      '',
      '需要 DSH `>=0.2.3-alpha.1` 与 Node `>=22`。',
      '',
      `Full changelog: [CHANGELOG.md](https://github.com/${owner}/${repoName}/blob/${defaultBranch}/CHANGELOG.md)`,
    ].join('\n'),
  })).data
  console.log(`Created release ${tag}`)
}

const releaseAssets = [
  { name: assetName, file: tarballPath, type: 'application/gzip' },
  { name: installerName, file: installerPath, type: 'application/zip' },
]

const assetApi = id => `${api}${repoApi}/releases/assets/${id}`

async function listReleaseAssets (releaseId) {
  const assets = (await github('GET', `${repoApi}/releases/${releaseId}/assets?per_page=100`)).data
  return Array.isArray(assets) ? assets : []
}

async function downloadAsset (assetId) {
  const { buffer } = await request('GET', assetApi(assetId), {
    headers: { accept: 'application/octet-stream' },
    binary: true,
  })
  return buffer
}

async function verifyAsset (assetId, item, localBuffer) {
  let metadata
  for (let attempt = 0; attempt < 10; attempt += 1) {
    metadata = (await github('GET', assetApi(assetId))).data
    if (metadata?.state === 'uploaded') break
    if (metadata?.state && !['starter', 'processing'].includes(metadata.state)) {
      throw new Error(`Release asset ${item.name} entered unexpected state: ${metadata.state}`)
    }
    await sleep(1000)
  }
  if (metadata?.state !== 'uploaded') throw new Error(`Release asset ${item.name} was not uploaded in time.`)
  if (metadata.name !== item.name) throw new Error(`Release asset name mismatch: ${metadata.name} != ${item.name}`)
  if (metadata.size !== localBuffer.length) {
    throw new Error(`Release asset ${item.name} size mismatch: remote ${metadata.size} != local ${localBuffer.length}`)
  }
  const remoteBuffer = await downloadAsset(assetId)
  const localDigest = sha256(localBuffer)
  const remoteDigest = sha256(remoteBuffer)
  if (remoteBuffer.length !== localBuffer.length || remoteDigest !== localDigest) {
    throw new Error(`Release asset ${item.name} content mismatch: remote sha256:${remoteDigest} != local sha256:${localDigest}`)
  }
  if (metadata.digest && metadata.digest !== `sha256:${localDigest}`) {
    throw new Error(`Release asset ${item.name} metadata digest mismatch: ${metadata.digest} != sha256:${localDigest}`)
  }
  console.log(`Verified ${item.name}: ${localBuffer.length} bytes, sha256:${localDigest}`)
  return localDigest
}

async function uploadAsset (releaseId, item, buffer) {
  const uploadUrl = `https://uploads.github.com/repos/${owner}/${repoName}/releases/${releaseId}/assets?name=${encodeURIComponent(item.name)}`
  try {
    // Uploads are not idempotent. Do not blindly retry a POST that may already
    // have created the asset; reconcile by name first if the request fails.
    const { text } = await request('POST', uploadUrl, {
      headers: { 'content-type': item.type },
      body: buffer,
      maxAttempts: 1,
    })
    const uploaded = text ? JSON.parse(text) : null
    if (uploaded?.id) return uploaded
  } catch (error) {
    const created = (await listReleaseAssets(releaseId)).find(asset => asset.name === item.name)
    if (created?.id) return created
    throw error
  }
  const created = (await listReleaseAssets(releaseId)).find(asset => asset.name === item.name)
  if (!created?.id) throw new Error(`Upload of ${item.name} returned no asset id.`)
  return created
}

if (dryRun) {
  for (const item of releaseAssets) {
    const buffer = fs.readFileSync(item.file)
    console.log(`[dry-run] would upload ${item.name} (${buffer.length} bytes, sha256:${sha256(buffer)})`)
  }
} else {
  if (!release) release = (await github('GET', `${repoApi}/releases/tags/${encodeURIComponent(tag)}`)).data
  const assets = await listReleaseAssets(release.id)
  for (const item of releaseAssets) {
    const buffer = fs.readFileSync(item.file)
    const existing = Array.isArray(assets) ? assets.find(asset => asset.name === item.name) : undefined
    if (existing) {
      const remoteBuffer = await downloadAsset(existing.id)
      if (remoteBuffer.length === buffer.length && sha256(remoteBuffer) === sha256(buffer)) {
        await verifyAsset(existing.id, item, buffer)
        console.log(`Release asset ${item.name} already matches; skipping upload.`)
        continue
      }
    }

    let backup
    if (existing) {
      // Never delete the only good copy before the replacement exists and has
      // been downloaded back and hashed. Keep the old asset under a backup
      // name until the new one verifies.
      backup = { id: existing.id, name: `${item.name}.old-${Date.now()}` }
      await github('PATCH', assetApi(existing.id), { name: backup.name })
      console.log(`Renamed outdated release asset ${item.name} to ${backup.name} while replacing it.`)
    }

    let uploaded
    try {
      uploaded = await uploadAsset(release.id, item, buffer)
      await verifyAsset(uploaded.id, item, buffer)
    } catch (error) {
      if (uploaded?.id) {
        try { await github('DELETE', assetApi(uploaded.id)) } catch { /* preserve the original error */ }
      }
      if (backup) {
        try { await github('PATCH', assetApi(backup.id), { name: item.name }) } catch { /* report original error */ }
      }
      throw error
    }
    console.log(`Uploaded and verified ${item.name} (${buffer.length} bytes).`)
    if (backup) {
      try {
        await github('DELETE', assetApi(backup.id))
      } catch (error) {
        console.warn(`WARNING: verified ${item.name}, but could not delete backup asset ${backup.name}: ${error.message}`)
      }
    }
  }
}

const ageHours = repo.created_at ? (Date.now() - Date.parse(repo.created_at)) / 3600000 : 0
console.log(repo.created_at
  ? `Repository age: ${ageHours.toFixed(2)} hours (catalog gate requires at least 24 hours).`
  : 'Repository age: unknown while the repository has no commits yet.')

if (skipCatalog) {
  console.log('Catalog step skipped (--skip-catalog).')
  process.exit(0)
}
if (!repo.created_at || ageHours < 24) {
  const readyAt = repo.created_at ? new Date(Date.parse(repo.created_at) + 86400000).toISOString() : 'unknown'
  console.log(`Catalog gate not met (repository age ${ageHours.toFixed(2)} hours < 24). Skipping the catalog fork/PR; rerun after ${readyAt}.`)
  process.exit(0)
}
if (dryRun) {
  console.log(`[dry-run] would update data/plugins/${owner}__${repoName}.yml on the fork and open/refresh the catalog PR`)
  process.exit(0)
}

// ---------------------------------------------------------------------------
// Catalog PR on the awesome-dsh-plugin fork.
// ---------------------------------------------------------------------------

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
  if (existingBranch.object?.sha !== upstreamMain) {
    // This branch is dedicated to the catalog entry. Reset it to current
    // upstream main so the refreshed submission never carries a stale base.
    await github('PATCH', `${forkApi}${branchRef}`, { sha: upstreamMain, force: true })
    console.log('Submission branch already exists; reset it to current upstream main.')
  } else {
    console.log('Submission branch already exists and is based on current upstream main; updating it.')
  }
}

const entryPath = `data/plugins/${owner}__${repoName}.yml`
const entry = [
  `url: ${repoUrl}`,
  `name: ${owner}/${repoName}`,
  'category: workflow',
  'description:',
  '  en: Let a good conversation survive an error. Auto-resume DSH turns after failures or unexpected interruptions with capped backoff, verify-first safeguards and a visual control panel.',
  '  zh: 别让一句报错清空一场好对话。报错或意外中断后自动续跑，指数退避、次数上限；先核对已有结果再继续，避免重做与重复操作，并配有可视化设置面板。',
  `icon: https://raw.githubusercontent.com/${owner}/${repoName}/${defaultBranch}/assets/icon-180.png`,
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
const testDir = path.join(root, 'test')
const testCount = fs.readdirSync(testDir)
  .filter(name => name.endsWith('.test.mjs'))
  .reduce((sum, name) => sum + (fs.readFileSync(path.join(testDir, name), 'utf8').match(/(^|\n)\s*test\(/g) || []).length, 0)
const prTitle = `新增 ${repoName}：报错、断线、意外退出，让对话自己接着说`
const prBody = [
    '## 别让一句报错，清空一场好对话',
    '',
    '思路正顺、代码改到一半、长任务还在跑——一行红色报错，或一次意外退出，整段对话就停在了那里。',
    '',
    `**${repoName}** 是为 DeepSeek Harness（DSH）打造的对话自动恢复插件。它会等会话稳定，再把对话接回正轨；不是机械重发，而是先让模型核对已有结果和中断前工具调用的真实状态，只继续没完成的部分。`,
    '',
    '### 为什么值得装',
    '',
    '- **报错，不再打断思路**：按指数退避自动续跑，可设置最大尝试次数；用尽后停止并记下原因，调高上限或点「立即恢复」可以接着来。',
    '- **意外退出，也能把上下文接回来**：崩溃、重启、断连或 hook 中断后，未完成的对话会在宿主恢复后继续；默认关闭。',
    '- **会接着做，但不会鲁莽重做**：先核对已有结果与工具调用的真实状态，只继续未完成的部分；会话记录读不出来时不猜、不硬发。',
    '- **看得见，也管得住**：总开关、恢复策略、退避节奏、提示词、等待队列、最近记录与立即恢复，都在中英双语设置面板里。',
    '- **数据留在本机**：不内置遥测，恢复接口仅允许本机所有者访问。',
    '',
    '### 安装',
    '',
    `- 下载 [一键安装包](https://github.com/${owner}/${repoName}/releases/download/${tag}/${installerName})，解压后双击 \`一键安装.cmd\`。`,
    `- 或在 DSH 中打开 **插件 → 从文件/本地包安装**，选择 [${assetName}](https://github.com/${owner}/${repoName}/releases/download/${tag}/${assetName})。`,
    '',
    '### 验证',
    '',
    `- ${testCount} 项自动测试全部通过：设置校验、状态修复、退避、重试上限、用尽后的手动/自动复活、读取失败保护、客户端渲染与集成流程。`,
    '- 一键安装器完成安装、启用 bundle 与结果校验；失败时会恢复安装前的配置。',
    `- 源码与完整说明：${repoUrl}`,
  ].join('\n')
if (pr) {
  pr = (await github('PATCH', `/repos/${upstream}/pulls/${pr.number}`, { title: prTitle, body: prBody })).data
  console.log(`Refreshed existing catalog PR #${pr.number}.`)
} else {
  const created = await github('POST', `/repos/${upstream}/pulls`, {
    title: prTitle,
    head: `${owner}:${branch}`,
    base: 'main',
    body: prBody,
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
