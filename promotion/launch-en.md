# dsh-auto-recovery launch kit (English)

> Version: v0.1.9 · Repository: https://github.com/retbca-cyber/dsh-auto-recovery

## One-liner

**One error shouldn't wipe out a great conversation.** dsh-auto-recovery is a conversation-recovery plugin for DeepSeek Harness (DSH): after an error, dropped connection or crash, check what already exists and continue only what is left.

## Short post (X / Mastodon / dev.to status)

Long tasks rarely fail because they are slow. They fail because one red error resets the whole conversation.

I built **dsh-auto-recovery**, an open-source plugin for DeepSeek Harness:

- capped exponential backoff after errors — 2 attempts by default
- asks the model to verify existing results and interrupted tool calls first
- crash recovery is opt-in, manual stops stay stopped, subagents ignored by default
- bilingual control panel, visible queue and history, no telemetry

It continues the conversation; it does not roll back tool side effects.

10-second demo + Windows installer:
https://github.com/retbca-cyber/dsh-auto-recovery

## Reddit / dev.to / Show HN draft

### Title options

1. I built a conversation-recovery plugin for DeepSeek Harness
2. When a long DSH task errors halfway, let it pick up where it left off
3. dsh-auto-recovery: bounded, verify-first recovery for DeepSeek Harness

### Body

One of the most frustrating parts of a long agent task is not the wait. It is watching a single error end a conversation that was almost done.

The context is still there. The work is still there. But you have to reconstruct what happened and tell the model to continue — and if tool calls were involved, you need to know what actually ran before it stopped.

I have been working on **dsh-auto-recovery**, an MIT-licensed plugin for DeepSeek Harness (DSH).

What it does:

- When a turn ends with an error, it waits for the session to settle and queues a continuation with capped exponential backoff. The default is at most 2 attempts, starting at 2 seconds.
- The continuation prompt tells the model to inspect existing results and verify interrupted tool calls before doing only the remaining work.
- Recovery after an unexpected interruption is opt-in and off by default. Manual stops are not resumed unless explicitly enabled; subagents are ignored by default.
- A bilingual control panel exposes policy switches, retry limits and delays, a manual recovery button, the waiting queue and recent history.

What it does **not** do:

- It does not roll back tool side effects or restore deleted files.
- It cannot guarantee recovery when the model service itself is unavailable.
- It does not eliminate model quota usage.
- It includes no telemetry. State lives in `.dsh-auto-recovery/state.json` inside the current DSH profile.

I also took some care with the boring parts: failed state writes are retried with backoff, host lookups and log reads time out instead of hanging a recovery attempt, and the test suite covers those paths. There is a Windows one-click installer, a local `.tgz` package and a submission to the community plugin catalog.

Links:

- Repository: https://github.com/retbca-cyber/dsh-auto-recovery
- 10-second demo: https://github.com/retbca-cyber/dsh-auto-recovery/blob/main/docs/demo-en.gif
- Release v0.1.9 (Windows installer + tarball): https://github.com/retbca-cyber/dsh-auto-recovery/releases/tag/v0.1.9

If you try it, I would especially like to hear which interruption patterns matter in your workflow and whether the default retry policy feels right.

## Hacker News submission note

Title: **Show HN: dsh-auto-recovery – verify-first recovery for DeepSeek Harness**

First comment: I built an MIT-licensed plugin for DeepSeek Harness that replaces blind “continue” retries with bounded recovery after errors and interruptions. It checks existing results, verifies interrupted tool calls and keeps retries capped. It does not roll back tool side effects. The project includes a Windows installer, a local package, tests and full source. Feedback on the recovery policy and the DSH plugin API is welcome.

## YouTuber / streamer description

**Title:** One error shouldn't wipe out a great conversation — dsh-auto-recovery

**Description:** A 36-second look at dsh-auto-recovery, an open-source DeepSeek Harness plugin that picks up a conversation after an error or interruption. See the settings panel, the bounded retry policy and the three-step Windows install. The plugin continues the conversation; it does not undo file changes or other tool side effects.

**Links:** https://github.com/retbca-cyber/dsh-auto-recovery

## Reply templates

**“How is this different from typing continue?”**

It detects recoverable endings, waits for the session to settle, queues recovery with capped backoff and asks the model to verify what already exists before continuing. It still stops at a hard attempt cap and records why it gave up.

**“Will it loop forever?”**

No. The default cap is 2 attempts (configurable from 1 to 10). Completed turns, `max-tokens`, `blocked`, parent cancellations, manual stops and new user messages cancel or supersede a queued recovery.

**“Will it repeat tool calls?”**

The continuation prompt asks the model to verify tool state first, but the plugin cannot undo side effects. Check the transcript after recovery if files, messages or payments were involved.

**“Where is my data stored?”**

Only in the current DSH profile's `.dsh-auto-recovery/state.json`. No telemetry is bundled; continuations go through the current DSH host.

## Launch checklist

- Verify README version references and Release links match the published assets.
- Run `pnpm run check`; download both Release assets again and verify their SHA-256 digests.
- Keep claims accurate: conversation-level recovery, bounded retries, explicit opt-ins, no rollback of tool effects.
- Review each community's self-promotion rules; no vote manipulation or repetitive cross-posting.
- Confirm no local paths, tokens or private conversations appear in screenshots or logs.
