# Changelog

## 0.1.5

- Keep automatic retries bounded by the configured attempt cap and record why recovery stopped.
- Add a double-click Windows installer bundle (`dsh-auto-recovery-0.1.5-installer.zip`) that finds DSH and its bundled runtime, backs up the profile configuration, installs the plugin and verifies the bundle is active.
- Refresh the Chinese storefront description and installation guide.
- Add bilingual marketplace copy, raster storefront icon and screenshot declaration.

## 0.1.4

- Initial public package: error recovery, opt-in unexpected-interruption recovery, backoff, retry cap, manual-stop and subagent controls, persistent state, owner-only HTTP routes and a bilingual settings page.
