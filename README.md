<p align="center">
  <img src="icons/logo.png" alt="StoryCompass Logo" width="112" />
</p>

<h1 align="center">StoryCompass — FanFiction.net Advanced Search</h1>

<p align="center">
  A lightweight, zero-backend browser extension (Chrome / Edge / Brave / Firefox) that adds advanced client-side filtering directly inside <strong>FanFiction.net</strong> browse, search, community, and crossover pages.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Browsers-Chrome%20%7C%20Edge%20%7C%20Brave%20%7C%20Firefox-38bdf8?style=flat-square" alt="Supported Browsers" />
  <img src="https://img.shields.io/badge/Privacy-Zero%20Backend-34d399?style=flat-square" alt="Zero Backend" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-6366f1?style=flat-square" alt="MIT License" /></a>
  <a href="https://microsoftedge.microsoft.com/addons/detail/kjhdaopngglodkmecmklleidkcipdedn"><img src="https://img.shields.io/badge/Edge%20Add--ons-Install-0078D7?style=flat-square&logo=microsoftedge&logoColor=white" alt="Install on Microsoft Edge" /></a>
  <a href="https://github.com/ghostrager1990/storycompass/releases"><img src="https://img.shields.io/github/v/release/ghostrager1990/storycompass?style=flat-square&label=Release" alt="Latest Release" /></a>
</p>

<p align="center">
  <a href="#-features">Features</a> ·
  <a href="#-install">Install</a> ·
  <a href="PRIVACY.md">Privacy</a> ·
  <a href="https://ghostrager1990.github.io/">More Tools</a>
</p>

---

## 📸 Screenshots

| Light Mode | Dark Mode |
| :---: | :---: |
| ![StoryCompass Light Mode](screenshots/filter-bar-light.png) | ![StoryCompass Dark Mode](screenshots/filter-bar-dark.png) |

---

## ✨ Features
- **Exact Word Count:** Min / Max inputs + one-click presets (`Any`, `50k+`, `100k+`, `250k+`, `500k+`, `1M+`).
- **Native Dropdown Character & Pairing Rules:** Zero-typo `<select>` dropdowns pulled directly from FF.net's fandom character list (no 2-character or 1-pairing limits). Pairings match both `A/B` and `B/A` inside `[...]` brackets.
- **Title / Summary Keywords:** Require or exclude arbitrary keywords (`bashing`, `harem`, `slash`, `abandoned`, etc.).
- **Status, Rating & Recency:** Complete / In Progress, `K` / `K+` / `T` / `M` chips, and Updated within `30d` / `90d` / `1y` (parsed from FFN's exact `data-xutime` timestamps).
- **Stats & Sorting:** Min Favs / Follows / Reviews + sort loaded cards by Words, Favs, Follows, Reviews, or Updated date.
- **Per-Card Hide / Skip & Hide Panel Toggle:** Hide individual stories locally, or hide the whole panel (auto-pauses filtering and restores your previous Filter ON/OFF state when shown again).
- **Polite Auto-Pagination:** User-triggered **Load +3 / +5 Pages** (`2.0–3.5s` delay) and **Load All** (`3.0–5.5s` human-slow delay + warning prompt + automatic Cloudflare pause).
- **Saved Presets & Native FF.net Light / Dark UI:** Save named filter profiles and switch themes seamlessly.
- **Live Indicator & Tooltips:** Updates immediately with zero page refresh needed.

---

## 🚀 Install
### Microsoft Edge (Recommended — Official Store)
**[Install StoryCompass from Microsoft Edge Add-ons →](https://microsoftedge.microsoft.com/addons/detail/kjhdaopngglodkmecmklleidkcipdedn)**

### Chrome / Brave / Manual Install
1. Download or clone this repository (or unzip the latest Release).
2. Open `chrome://extensions` (or `edge://extensions`).
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the project folder.
5. Visit any [FanFiction.net](https://www.fanfiction.net/book/Harry-Potter/) browse or search page—the filter bar appears automatically above the story list.

### Firefox
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select `manifest.json`.

---

## 📄 License, Privacy & Disclaimer
- **Developer:** [Stanorius Software](https://ghostrager1990.github.io/) · [@ghostrager1990](https://github.com/ghostrager1990)
- **License:** [MIT](LICENSE)
- **Privacy:** Zero tracking, zero external servers—see [PRIVACY.md](PRIVACY.md).
- *StoryCompass is an independent fan-made utility and is **not affiliated with or endorsed by FanFiction.net**.*
