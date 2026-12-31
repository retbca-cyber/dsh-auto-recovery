# Changelog

## 0.1.9

- Make the Chinese README the GitHub landing page and keep the English version at `README.en.md`; `README.zh.md` remains as a pointer for existing links.
- Add a 10-second looping demo GIF to each README, a 36-second 720p demo video, bilingual posters, a GitHub Social Preview card and a reproducible media builder under `promotion/`. Add a direct installer download to the first screen.
- Keep the version, install links, release artifacts and marketplace entry aligned on 0.1.9.

## 0.1.8

- Retry failed state writes instead of dropping them: the dirty flag stays set and writes back off from 500 ms up to 30 s, while an explicit flush can still try immediately. Temporary files are cleaned up on failure.
- Bound host calls: session resolution, durable log reads, and session flush now time out instead of leaving a recovery attempt stuck forever. A timed-out lookup or log read goes through the normal bounded retry/skip path and never blindly sends a duplicate continuation.
- Make a fresh clone testable: declare the DSH host test dependencies, lock the dependency graph with `pnpm-lock.yaml`, and add GitHub Actions that run the suite on Ubuntu and Windows, then build the tarball and Windows installer.
- Harden publishing: the source list comes from `git ls-files` (no hardcoded directory walk), the worktree must be clean (including untracked files) before publishing, release assets are downloaded back and SHA-256 verified, and replacements keep the old asset under a backup name until the new one passes. The catalog fork/PR is refreshed when eligible and skipped automatically before the repository is 24 hours old.
- Build the installer atomically: compress to a temporary archive, reject an empty result, then replace the published zip. Update documentation and all version references to 0.1.8.
- Expand the suite to 40 tests, including state-write retry, hung session lookup and hung session log read.

## 0.1.7

- Give up once per failure streak: a session that hit the retry limit stays marked until a real user message opens a fresh budget, so repeated end-of-turn errors no longer inflate `gaveUp` or keep rescheduling. Exhausted sessions are listed in the panel with a manual **retry now** button, and raising `maxRetries` revives them automatically when the budget allows.
- Make the panel honest: the status block and policy chips now describe the saved configuration the server enforces, while switches and inputs keep editing the draft. A refresh shows feedback, a manual retry reports whether it was queued or is already running, and stale responses can no longer overwrite a newer save.
- Count attempts and followup sends race-free with a single in-flight guard per session, retire `pending` on disk right after each attempt is queued, and debounce ordinary writes so history no longer hits the disk on every event.
- Guard the log check: an unreadable session log is never guessed at; it is rechecked three times with backoff and then skipped with a visible reason. Oversized request bodies are rejected without breaking the server, and restart evidence is sanitized on load.
- Harden the tooling: the publisher syncs sources through the Git Data API (binary-safe, changed files only, one commit), retries rate-limited requests, compares release assets by SHA-256 and supports `--dry-run` / `--skip-catalog`. The installer honours `DSH_PROFILE_DIR`, validates `-Profile`, picks the highest semver tarball, verifies the installed version and restores the previous configuration on failure.
- Expand the suite to 37 tests, including a real client render pass over the gave-up queue and the saved-versus-draft split.

## 0.1.6

- Lower the default maximum automatic recovery attempts from 3 to 2. On upgrade, an untouched version 1 settings block adopts the new default automatically; profiles with customized policy, prompt or retry values keep their choices.
- Render structured recovery history in the panel's active language, so new entries stay readable in the English UI. Older entries keep their stored text as a fallback.
- Add regression tests for the retry default, legacy-state migration, version synchronization and bilingual history copy.
- Rebuild the one-click Windows installer and refresh the documented default values and release links for 0.1.6.

## 0.1.5

- Keep automatic retries bounded by the configured attempt cap and record why recovery stopped.
- Add a double-click Windows installer bundle (`dsh-auto-recovery-0.1.5-installer.zip`) that finds DSH and its bundled runtime, backs up the profile configuration, installs the plugin and verifies the bundle is active.
- Refresh the Chinese storefront description and installation guide.
- Add bilingual marketplace copy, raster storefront icon and screenshot declaration.

## 0.1.4

- Initial public package: error recovery, opt-in unexpected-interruption recovery, backoff, retry cap, manual-stop and subagent controls, persistent state, owner-only HTTP routes and a bilingual settings page.
