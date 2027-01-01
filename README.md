<p align="center">
  <img src="icons/logo.png" alt="StoryCompass Logo" width="112" />
</p>

<h1 align="center">StoryCompass — FanFiction.net Advanced Search</h1>

<p align="center">
  A lightweight, zero-backend browser extension (Chrome / Edge / Brave / Firefox) that adds advanced client-side filtering directly inside <strong>FanFiction.net</strong> browse, search, community, and crossover pages.
</p>

## Features
- **Exact Word Count:** Min / Max inputs + one-click presets (`Any`, `50k+`, `100k+`, `250k+`, `500k+`, `1M+`).
- **Native Dropdown Character & Pairing Rules:** Zero-typo `<select>` dropdowns pulled directly from FF.net's fandom character list (no 2-character or 1-pairing limits). Pairings match both `A/B` and `B/A` inside `[...]` brackets.
- **Title / Summary Keywords:** Require or exclude arbitrary keywords (`bashing`, `harem`, `slash`, `abandoned`, etc.).
- **Status, Rating & Recency:** Complete / In Progress, `K` / `K+` / `T` / `M` chips, and Updated within `30d` / `90d` / `1y` (parsed from FFN's exact `data-xutime` timestamps).
- **Stats & Sorting:** Min Favs / Follows / Reviews + sort loaded cards by Words, Favs, Follows, Reviews, or Updated date.
- **Per-Card Hide / Skip & Hide Panel Toggle:** Hide individual stories locally, or hide the whole panel (auto-pauses filtering and restores your previous Filter ON/OFF state when shown again).
- **Polite Auto-Pagination:** User-triggered **Load +3 / +5 Pages** (`2.0–3.5s` delay) and **Load All** (`3.0–5.5s` human-slow delay + warning prompt + automatic Cloudflare pause).
- **Saved Presets & Native FF.net Light / Dark UI:** Save named filter profiles and switch themes seamlessly.
- **Live Indicator & Tooltips:** Updates immediately with zero page refresh needed.

## Install
### Chrome / Edge / Brave
1. Download or clone this repository (or unzip the latest Release).
2. Open `chrome://extensions` (or `edge://extensions`).
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the project folder.
5. Visit any [FanFiction.net](https://www.fanfiction.net/book/Harry-Potter/) browse or search page—the filter bar appears automatically above the story list.

### Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json`.
   *(For permanent install, the extension includes `browser_specific_settings.gecko` and is ready to submit for free on [addons.mozilla.org](https://addons.mozilla.org/developers/).)*

## License, Privacy & Disclaimer
- **Developer:** Stanorius Software
- **License:** [MIT](LICENSE)
- **Privacy:** Zero tracking, zero external servers—see [PRIVACY.md](PRIVACY.md).
- *StoryCompass is an independent fan-made utility and is **not affiliated with or endorsed by FanFiction.net**.*
