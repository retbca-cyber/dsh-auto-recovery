#!/usr/bin/env node
/**
 * Bridge the one-click installer to the DSH CLI using DSH's own bundled
 * Node and pnpm, without requiring either one on PATH.
 *
 * Environment:
 *   DSH_CLI_BIN   path to @deepseek-ai/dsh/lib/bin.js
 *   DSH_PNPM_MJS  path to pnpm/bin/pnpm.mjs
 *
 * Remaining argv is forwarded verbatim to `dsh`.
 */
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const cliBin = process.env.DSH_CLI_BIN
const pnpmMjs = process.env.DSH_PNPM_MJS
if (!cliBin || !pnpmMjs) {
  console.error('DSH_CLI_BIN and DSH_PNPM_MJS must point to the installed DeepSeek Harness files.')
  process.exit(2)
}

const { runCli } = await import(pathToFileURL(path.resolve(cliBin)).href)
await runCli({
  manageDesktopProfile: true,
  packageManager: {
    command: process.execPath,
    args: [path.resolve(pnpmMjs)],
  },
})
