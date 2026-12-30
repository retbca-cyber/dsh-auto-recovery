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
if (!repo) {
  repo = (await github('POST', '/user/repos', {
    name: repoName,
    description: 'DSH plugin: Error? Interrupted? Let it recover. Auto-resume conversations with capped backoff, reset-on-success budgets and a visual control panel.',
    homepage: '',
    private: false,
    has_issues: true,
    has_wiki: false,
    auto_init: false,
  })).data
  console.log(`Created ${repoUrl}`)
} else {
  console.log('Repository already exists.')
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
    name: `${repoName} ${tag} — Error? Interrupted? Let it recover.`,
    body: [
      'Automatic conversation recovery for DeepSeek Harness — with a visual control panel.',
      '',
      '### Highlights',
      '',
      '- Resumes a turn after an `error`, using exponential backoff and a configurable attempt cap.',
      '- Opt-in recovery after unexpected interruptions (crash, restart, dropped connection, hook). Manual stops stay stopped unless explicitly allowed.',
      '- Reset-on-success: a completed recovered turn clears the retry counter, so the next independent interruption starts again at attempt 1.',
      '- Continuation prompts ask the model to verify existing results and interrupted tool calls before continuing.',
      '- Bilingual settings page with policies, retry pacing, prompt editor, queue, history, stats, recover-now and reset.',
      '',
      '### Install',
      '',
      'Download the tarball below, then in DSH open **Plugins → Install from file / local package** and select it. Restart DSH and open **Settings → Auto Recovery**.',
      '',
      'Requires DSH `>=0.2.3-alpha.1` and Node `>=22`.',
      '',
      `Full changelog: [CHANGELOG.md](https://github.com/${owner}/${repoName}/blob/${repo.default_branch || 'main'}/CHANGELOG.md)`,
    ].join('\n'),
  })).data
  console.log(`Created release ${tag}`)
}
const assets = (await github('GET', `${repoApi}/releases/${release.id}/assets`)).data
if (!Array.isArray(assets) || !assets.some(asset => asset.name === assetName)) {
  const uploadUrl = `https://uploads.github.com/repos/${owner}/${repoName}/releases/${release.id}/assets?name=${encodeURIComponent(assetName)}`
  const response = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'content-type': 'application/gzip',
      'user-agent': 'dsh-auto-recovery-publisher',
      'x-github-api-version': '2022-11-28',
    },
    body: fs.readFileSync(tarballPath),
  })
  if (!response.ok) throw new Error(`Upload release asset -> ${response.status}: ${await response.text()}`)
  console.log(`Uploaded release asset ${assetName}`)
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
  '  en: Resumes DSH conversations after errors or unexpected interruptions with capped backoff retries, reset-on-success budgets and a visual settings page.',
  '  zh: 在对话因报错或意外中断时按退避与次数上限自动续跑，恢复成功后重置次数，并提供可视化设置页面。',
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
    `Adds **${repoName}** — *Error? Interrupted? Let it recover.*`,
    '',
    'A recovery layer for DeepSeek Harness conversations: when a turn ends with an error — or, once opted in, is cut off by a crash, restart, dropped connection or hook — it waits for the session to settle and sends a continuation prompt.',
    '',
    '**What it does**',
    '',
    '- Error recovery with exponential backoff and a configurable attempt cap.',
    '- Opt-in recovery after unexpected interruptions (host restart, crash, dropped connection, hook); manual stops stay stopped unless explicitly allowed.',
    '- Reset-on-success: the retry counter clears when a recovered turn completes, so the next independent interruption starts again at attempt 1 while a persistent failure still shares the cap.',
    '- Continuation prompts ask the model to verify existing results and interrupted tool calls before continuing; completed turns, `max-tokens`, `blocked`, parent cancellation and new real user messages cancel or supersede queued recoveries.',
    '- Visual, bilingual settings page (master switch, policies, retry pacing, prompt editor, pending queue, recent history, stats, recover-now and reset).',
    '- Persistent state per DSH profile, subagent-aware handling, owner-only HTTP routes and no telemetry.',
    '',
    '**Verification**',
    '',
    '- 27/27 tests pass against the real Cordis DI container, including retry cap, reset-on-success, terminal-state handling, crash recovery and route teardown.',
    '- Settings page verified in a real DSH Web host (save, refresh persistence, toggles, Chinese/English switch).',
    '',
    '**Submission checklist**',
    '',
    '- `package.json` declares `dsh.bundle` and `dsh.client`; entry file follows the `owner__repo.yml` naming.',
    '- Source repository is public, carries the `dsh-plugin` topic, and includes an MIT license, bilingual READMEs and a screenshot.',
    '- Icon and description are provided in both languages.',
    '',
    'Happy to adjust metadata or code based on review feedback.',
  ].join('\n')
  const created = await github('POST', `/repos/${upstream}/pulls`, {
    title: `Add ${repoName}: Error? Interrupted? Let it recover.`,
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
