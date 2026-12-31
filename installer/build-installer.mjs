#!/usr/bin/env node
/**
 * Build the downloadable, double-click Windows installer bundle:
 *   dist/dsh-auto-recovery-<version>-installer.zip
 *
 * The archive contains the tarball, install.ps1, the .cmd launcher, the DSH CLI
 * bridge and a short Chinese quick-start. No dependencies and no build step for
 * the plugin itself are required.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const installerDir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(installerDir, '..')
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = manifest.version
const tarballName = `dsh-auto-recovery-${version}.tgz`
const tarballPath = path.join(root, 'dist', tarballName)
const outputPath = path.join(root, 'dist', `dsh-auto-recovery-${version}-installer.zip`)
const tempOutputPath = path.join(path.dirname(outputPath), `.${path.basename(outputPath)}.${process.pid}.${Date.now()}.tmp.zip`)

if (!fs.existsSync(tarballPath)) {
  throw new Error(`Missing ${tarballPath}. Run pnpm pack --pack-destination dist first.`)
}

const staging = fs.mkdtempSync(path.join(os.tmpdir(), `dsh-auto-recovery-installer-${version}-`))
try {
  const files = [
    ['一键安装.cmd', path.join(installerDir, '一键安装.cmd')],
    ['install.ps1', path.join(installerDir, 'install.ps1')],
    ['dsh-plugin-helper.mjs', path.join(installerDir, 'dsh-plugin-helper.mjs')],
    ['使用说明.txt', path.join(installerDir, '使用说明.txt')],
    [tarballName, tarballPath],
  ]
  for (const [name, source] of files) {
    if (!fs.existsSync(source)) throw new Error(`Missing installer source: ${source}`)
    fs.copyFileSync(source, path.join(staging, name))
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true })
  fs.rmSync(tempOutputPath, { force: true })
  const psQuote = value => `'${String(value).replaceAll("'", "''")}'`
  const script = `$ErrorActionPreference='Stop'; Compress-Archive -Path ${psQuote(path.join(staging, '*'))} -DestinationPath ${psQuote(tempOutputPath)} -Force`
  const result = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
  })
  if (result.status !== 0) {
    throw new Error(`Compress-Archive failed: ${result.stderr || result.stdout}`)
  }
  if (!fs.existsSync(tempOutputPath)) {
    throw new Error(`Compress-Archive reported success but did not create ${tempOutputPath}: ${result.stderr || result.stdout}`)
  }
  if (fs.statSync(tempOutputPath).size === 0) {
    throw new Error(`Compress-Archive produced an empty archive: ${tempOutputPath}`)
  }
  // Publish only a complete archive; the previous release file stays intact if
  // compression or the size check above fails.
  fs.renameSync(tempOutputPath, outputPath)

  const bytes = fs.readFileSync(outputPath)
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
  console.log(`Built ${outputPath}`)
  console.log(`bytes=${bytes.length}`)
  console.log(`sha256=${sha256}`)
} finally {
  fs.rmSync(staging, { recursive: true, force: true })
  fs.rmSync(tempOutputPath, { force: true })
}
