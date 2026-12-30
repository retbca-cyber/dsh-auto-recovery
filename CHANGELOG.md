# Changelog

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
