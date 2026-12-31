# dsh-auto-recovery

> **A DeepSeek Harness plugin that automatically sends “continue” when a task hits an error or a dropped request.**

You are using DeepSeek Harness for a long task, and the model returns an error or the request is interrupted. Without this plugin, you have to check what has already been done and type “continue” yourself. With it, that part is handled for you.

By default it makes at most **2 automatic attempts**. Each continuation first checks what has already been done, then finishes only what is left. If it still fails, it stops instead of looping forever.

<p>
  <a href="https://github.com/retbca-cyber/dsh-auto-recovery/releases/download/v0.1.9/dsh-auto-recovery-0.1.9-installer.zip"><strong>Download the Windows installer</strong></a> · <a href="#in-30-seconds">Understand it in 30 seconds</a> · <a href="#install-three-steps">How to install</a> · <a href="README.md">简体中文</a>
</p>

<img src="assets/banner-en.png" width="880" alt="dsh-auto-recovery: automatically continue a DeepSeek Harness conversation after an error or interruption">

## In 30 seconds

**In one sentence:** dsh-auto-recovery is a plugin for DeepSeek Harness (DSH). When the model returns an error or the request is interrupted, it sends the follow-up “continue” for you.

**An example:** You ask DSH to edit 20 files. At file 12, the model request fails.

- **Without the plugin:** the task stops. You check what has already been changed and manually send “continue”.
- **With the plugin:** it waits briefly, sends a continuation prompt, and asks the model to verify the first 12 files and the state of interrupted tool calls before finishing the rest. It makes at most 2 automatic attempts by default; if those fail, it stops and records why instead of retrying forever.

It takes just four steps:

`detect that an error stopped the turn` → `wait 2 seconds (doubling each time, up to 30 seconds)` → `send a continuation prompt` → `try at most 2 times, then stop`

![10-second demo: after an error, dropped connection or crash, dsh-auto-recovery checks what already exists and continues only what is left](docs/demo-en.gif)

<p align="center"><sub>10-second demo: after an error, dropped connection or unexpected exit, it checks what is already done and continues only what is left.</sub></p>

> **The limits, up front:** this plugin continues the conversation; it does not undo file changes that have already been made, restore deleted files, or guarantee success when the model service itself is unavailable. A manual Stop is not resumed by default, and recovery after an unexpected exit is also something you turn on in Settings.

## What changes once it is installed?

| What happens | Without the plugin | With dsh-auto-recovery |
|---|---|---|
| The model returns an error or the request drops | The conversation stops; you send “continue” manually | It waits and continues automatically; at most 2 attempts by default |
| Could it repeat work? | You have to check yourself | The continuation prompt asks the model to verify existing results and tool state, then finish only what is left |
| DSH crashes or exits unexpectedly | You have to resume it yourself after restarting | Turn on **“Recover after unexpected interruptions”** to pick it up after restart (off by default) |
| You press Stop | It stays stopped | It does not resume unless you turn on the matching option |
| Background subagent sessions | Not handled | Ignored by default; you can turn that off |

**Starting defaults:** error recovery is on, unexpected-interruption recovery is off, and the maximum is 2 automatic attempts. Settings, counters and the waiting queue are stored in the current DSH profile and survive a restart.

## How does it continue without starting over?

A recovery is more than sending “continue” again. The continuation prompt explicitly asks the model to:

1. **Check existing results first** — do not discard work that is already complete.
2. **Verify the real state of tool calls interrupted by the failure** before deciding what to do next.
3. **Finish only what is left.**

A queued recovery is cancelled automatically if the conversation has finished, been cancelled, hit `max-tokens`, been superseded by a new message, or belongs to an ignored subagent session.

## What the settings page looks like

![The dsh-auto-recovery visual settings page](docs/settings-page.png)

<p align="center"><sub>Real settings UI: master switch, recovery policies, retry pacing, counters and recent activity in one panel.</sub></p>

| What you see | What it means in plain words |
|---|---|
| **Master switch and status** | Turn recovery on or pause it, and see the active policy at a glance |
| **Recovery policies** | Control error recovery, interruption recovery, manual-stop recovery and subagent handling separately |
| **Retry pacing** | Set the maximum attempts, how long to wait between them, and what the model is told when continuing |
| **Counters and history** | See how many errors and interruptions were caught, how many recoveries succeeded, and what happened recently |
| **Recover now / Clear history** | Operate from the UI instead of editing configuration files |

Defaults: error recovery on, unexpected-interruption recovery off, at most 2 automatic attempts, initial delay 2000 ms, max delay 30000 ms, and a 2500 ms wait after startup. Detailed state lives in `.dsh-auto-recovery/state.json` inside the current DSH profile.

When upgrading from 0.1.4/0.1.5, untouched settings automatically adopt the new 2-attempt default in 0.1.6; a profile where you already customized the policy, prompt or retry limit keeps its existing values.

## Install: three steps

### Option 1: one-click installer (recommended)

No terminal, no separate Node.js or npm setup, and no build step:

1. Open the [v0.1.9 release](https://github.com/retbca-cyber/dsh-auto-recovery/releases/tag/v0.1.9) and, under **Assets**, download `dsh-auto-recovery-0.1.9-installer.zip`.
2. Extract it, save your work, **quit DeepSeek Harness completely**, then double-click **`一键安装.cmd`**.
3. When the window says the install succeeded, reopen DeepSeek Harness and open **Settings → Auto Recovery**.

The installer finds DeepSeek Harness, its profile and bundled runtime automatically, backs up the profile configuration before changing it, and does not delete any conversations or recovery records.

After installation, **recover after errors** is on with at most **2 attempts**. If you also want DSH to continue after a crash or restart, open Settings and turn on **“Recover after unexpected interruptions”**.

### Option 2: DSH plugin marketplace or local package

- Once listed, search for `dsh-auto-recovery` in the [DSH plugin marketplace](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) and install it from there.
- Or download `dsh-auto-recovery-0.1.9.tgz` and use **Plugins → Install from file/local package** — no build step. Restart DSH, then open **Settings → Auto Recovery**.

### Option 3: command line (once the npm release is available)

```sh
dsh plugin add dsh-auto-recovery@0.1.9
```

After installing:

1. Leave **Recover after errors** on and keep the default backoff.
2. If you already use the official `dsh-session-auto-resume`, leave this plugin's **Recover after unexpected interruptions** off so a conversation is not resumed twice.
3. Otherwise, enable interruption recovery when you also want crash/restart recovery.

## Compatibility and boundaries

- Requires DSH `>=0.2.3-alpha.1` and Node `>=22`. The UI uses the host's `settings.section` slot and HTTP routes, not private UI components.
- **Recover after unexpected interruptions** is off by default and overlaps with the official `dsh-session-auto-resume`. If both are enabled, keep only one of them responsible. This plugin adds error recovery, retry caps and a visual panel.
- Recovery continues the **conversation**: it does not roll back tool side effects, restore deleted files, or guarantee success when the model service itself is unavailable. After a recovery, check the transcript if tools with side effects (file writes, payments, messages) were interrupted.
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
Check that **Recover after unexpected interruptions** is enabled and the conversation is not protected as completed, cancelled, a subagent, or a manual stop. The panel's history and queue show what happened.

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
