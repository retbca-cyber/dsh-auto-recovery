<div align="center">
  <img src="assets/banner-en.png" width="880" alt="dsh-auto-recovery: Error? Interrupted? Let it recover.">
  <h1>dsh-auto-recovery</h1>
  <p><strong>When a conversation trips, let it pick up where it left off.</strong></p>
  <p>Conversation recovery for DeepSeek Harness (DSH) that picks up where the error left off —<br>with a visual control panel you will actually use.</p>
  <p><a href="https://github.com/retbca-cyber/dsh-auto-recovery/releases/download/v0.1.9/dsh-auto-recovery-0.1.9-installer.zip"><strong>Download the Windows installer</strong></a> · <a href="#why-it-earns-a-place-in-your-dsh">See how it works</a> · <a href="README.md">简体中文</a></p>
</div>

> One red error should not wipe out a conversation worth having.

![10-second demo: after an error, dropped connection or crash, dsh-auto-recovery checks what already exists and continues only what is left](docs/demo-en.gif)

<p align="center"><sub>10-second demo: after an error, dropped connection or crash, check what already exists and continue only what is left.</sub></p>

![The dsh-auto-recovery visual settings page](docs/settings-page.png)

<p align="center"><sub>Real settings UI: master switch, recovery policies, retry pacing, counters and recent activity in one panel.</sub></p>

## Why it earns a place in your DSH

### 1. An error is not the end of the turn

When a request, tool call, or turn ends with `error`, the plugin waits for the session to settle and sends a continuation prompt. Retries use exponential backoff and a cap, so a passing outage gets another chance without becoming a runaway loop.

### 2. An unexpected interruption does not have to be the end of the conversation

Crashes, restarts and abrupt process exits can leave unfinished conversations behind. Turn on **“Recover after unexpected interruptions”** and unfinished turns are picked up again after the host recovers. This opt-in is off by default; the choice stays yours.

### 3. It continues with care, not blindly

The continuation prompt asks the model to **check what already exists and verify the real state of interrupted tool calls before finishing only what is left**. Completed turns, `max-tokens`, `blocked`, parent cancellations and a fresh real user message all cancel or supersede a queued recovery.

### 4. You stay in control

Automatic recovery stops after at most 2 attempts by default and records why it gave up. Error recovery, interruption recovery, manual-stop recovery and subagent handling can be toggled separately, and the retry pacing and continuation prompt are editable at any time. Settings, counters and the waiting queue persist in the current DSH profile across restarts.

## The control panel at a glance

| What you see | What it lets you do |
|---|---|
| **Master switch and status** | Pause or enable recovery and see the active policy at once |
| **Recovery policies** | Control error recovery, unexpected-interruption recovery, manual-stop recovery and subagent handling separately |
| **Retry pacing** | Set the maximum attempts, initial delay, max delay, startup delay and continuation prompt — in Chinese or English |
| **Counters and history** | See errors captured, interruptions captured, recoveries succeeded and continuations sent; inspect the waiting queue and recent events |
| **Recover now / Clear history** | Operate from the UI instead of editing files |

Defaults: error recovery on, unexpected-interruption recovery off, at most 2 automatic attempts, initial delay 2000 ms, max delay 30000 ms, and a 2500 ms post-startup delay. Settings, counters and queue are persisted in `.dsh-auto-recovery/state.json` inside the current DSH profile.

When upgrading from 0.1.5, untouched default settings move to the new limit of 2 automatically. A profile where you already customized the policy, prompt or retry limit keeps its existing values.

## Install: three steps and you are done

### Option 1: one-click installer (recommended)

No terminal, no Node.js/npm setup and no build step:

1. Open the [v0.1.9 release](https://github.com/retbca-cyber/dsh-auto-recovery/releases/tag/v0.1.9) and download `dsh-auto-recovery-0.1.9-installer.zip` under **Assets**.
2. Extract it, save your work, **quit DeepSeek Harness completely**, then double-click **`一键安装.cmd`**.
3. When the window says the install succeeded, reopen DeepSeek Harness and open **Settings → Auto Recovery**.

The installer finds DeepSeek Harness, its profile and its bundled runtime automatically, backs up the profile configuration before changing it, and does not delete any conversations or recovery records.

### Option 2: DSH marketplace or local package

- Once listed, search for `dsh-auto-recovery` in the [DSH plugin marketplace](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) and install it from there.
- Or download the attached `dsh-auto-recovery-0.1.9.tgz` and use **Plugins → Install from file/local package** — no build step. Restart DSH, then open **Settings → Auto Recovery**.

### Option 3: command line (after the npm release is available)

```sh
dsh plugin add dsh-auto-recovery@0.1.9
```

Suggested first run:

1. Leave **Recover after errors** on and keep the default backoff.
2. If you already use the official `dsh-session-auto-resume`, leave this plugin’s **Recover after unexpected interruptions** off so a conversation is not resumed twice.
3. Otherwise, enable interruption recovery when you want crash/restart recovery as well.

## Compatibility and boundaries

- Requires DSH `>=0.2.3-alpha.1` and Node `>=22`. The UI uses the host’s `settings.section` slot and HTTP routes rather than private UI components.
- **Recover after unexpected interruptions** is off by default and overlaps in purpose with the official `dsh-session-auto-resume`. If you enable both, keep only one of them responsible. This plugin adds error recovery, retry caps and the visual panel.
- Recovery continues the **conversation**; it does not roll back tool side effects, restore deleted files, or guarantee success when the model service itself is unavailable. After recovery, check the transcript if tools with side effects (file writes, payments, messages) were interrupted.
- Automatic recovery consumes model quota.
- Recovery data is accessible only to the local DSH owner; the plugin includes no telemetry and sends recovery data to no third party. Continuations go through the current DSH host.

## FAQ

**What counts as a successful recovery?**
The turn after an automatic continuation completes normally.

**Will it resume after I press Stop?**
Not by default. Only if you explicitly turn on **Recover after manual stops**.

**Does it recover background subagents?**
No by default. Turn off **Ignore subagent sessions** if you want them handled.

**Why did nothing resume after a restart?**
Check that **Recover after unexpected interruptions** is enabled and the conversation is not protected as completed, cancelled, a subagent, or a manual stop. The panel’s history and queue show what happened.

## Development and checks

Pure ESM, no build step. Host code lives in `lib/`, the client bundle in `client/`, and tests in `test/`.

```sh
pnpm install --frozen-lockfile
pnpm test                     # settings, state repair, backoff, retry caps and client registration
pnpm run check                # syntax checks + full test suite
pnpm pack --pack-destination dist
pnpm run pack:installer       # Windows one-click installer
```

On every push to `main` and every pull request, GitHub Actions installs the locked dependencies, runs the full suite on Ubuntu and Windows, and builds the tarball (plus the one-click installer on Windows).

## Participate

Check [Issues](https://github.com/retbca-cyber/dsh-auto-recovery/issues) for bugs and join [Discussions](https://github.com/retbca-cyber/dsh-auto-recovery/discussions) for usage questions. If this plugin saves you from starting over, a Star or a share with another DSH user is welcome.

## License

[MIT](LICENSE)
