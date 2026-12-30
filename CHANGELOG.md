# Changelog

## 0.1.5

- Reset the automatic recovery counter after a recovered turn completes, so the next independent interruption gets a fresh budget while a persistent failure still respects the cap.
- Clarify reset behavior in the settings page, README and FAQ.
- Add bilingual marketplace copy, raster storefront icon and screenshot declaration.

## 0.1.4

- Initial public package: error recovery, opt-in unexpected-interruption recovery, backoff, retry cap, manual-stop and subagent controls, persistent state, owner-only HTTP routes and a bilingual settings page.
