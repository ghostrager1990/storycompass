/**
 * StoryCompass — FanFiction.net Advanced Search Content Script
 * Runs cleanly on FFN browse, search, community, and crossover listing pages.
 */
(function () {
  'use strict';

  const P = window.SC_FFN_PARSER;
  if (!P) return;

  // Never inject on story chapter reader pages (`/s/<id>/...`) or duplicate
  if (/^\/s\/\d+/i.test(window.location.pathname)) return;
  if (document.getElementById('sc-ffn-panel')) return;

  const initialCards = Array.from(document.querySelectorAll('.z-list'));
  if (initialCards.length === 0) return;

  const STORAGE_KEYS = {
    filters: 'sc_ffn_filters',
    presets: 'sc_ffn_presets',
    hidden: 'sc_ffn_hidden',
    theme: 'sc_ffn_theme',
    collapsed: 'sc_ffn_collapsed',
    panelVisible: 'sc_ffn_panel_visible',
    enabledBeforeHide: 'sc_ffn_enabled_before_hide',
  };

  let state = {
    filters: { ...P.DEFAULT_FILTERS },
    presets: [],
    hiddenIds: new Set(),
    theme: 'light', // Matches native FF.net classic light UI by default
    collapsed: false,
    panelVisible: true,
  };

  const cardEntries = [];
  const seenStoryIds = new Set();
  const cardParent = initialCards[0].parentElement;
  const endAnchor = document.createComment('sc-ffn-end-anchor');
  let nextPageUrl = null;
  let nextPageReason = '';
  let loadingPages = false;
  let stopRequested = false;

  // Pending first-character picks for the 2-slot pairing dropdowns
  let pendingIncPairA = '';
  let pendingExcPairA = '';

  // Harvested exact fandom character list
  let fandomCharList = [];

  // --- Storage helpers ---
  function loadState(cb) {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get(Object.values(STORAGE_KEYS), (res) => {
        if (res[STORAGE_KEYS.filters]) {
          state.filters = { ...P.DEFAULT_FILTERS, ...res[STORAGE_KEYS.filters] };
        }
        if (Array.isArray(res[STORAGE_KEYS.presets])) {
          state.presets = res[STORAGE_KEYS.presets];
        }
        if (Array.isArray(res[STORAGE_KEYS.hidden])) {
          state.hiddenIds = new Set(res[STORAGE_KEYS.hidden]);
        }
        if (res[STORAGE_KEYS.theme] === 'light' || res[STORAGE_KEYS.theme] === 'dark') {
          state.theme = res[STORAGE_KEYS.theme];
        }
        if (typeof res[STORAGE_KEYS.collapsed] === 'boolean') {
          state.collapsed = res[STORAGE_KEYS.collapsed];
        }
        if (typeof res[STORAGE_KEYS.panelVisible] === 'boolean') {
          state.panelVisible = res[STORAGE_KEYS.panelVisible];
        }
        cb();
      });
    } else {
      cb();
    }
  }

  function saveKey(key, value) {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ [key]: value });
    }
  }

  function saveFilters() {
    saveKey(STORAGE_KEYS.filters, state.filters);
    setTimeout(flashLiveUpdated, 0);
  }

  function saveHidden() {
    saveKey(STORAGE_KEYS.hidden, Array.from(state.hiddenIds));
  }

  // --- Pagination URL detection (with clear reason when unavailable) ---
  function detectPagination(doc, baseUrl = window.location.href) {
    let currentUrl;
    try {
      currentUrl = new URL(baseUrl, window.location.origin);
    } catch {
      currentUrl = new URL(window.location.href);
    }
    const links = Array.from(doc.querySelectorAll('a[href]'));
    const hasPageParamLinks = links.some((a) =>
      /[?&](?:p|ppage|page)=\d+/i.test(a.getAttribute('href') || '')
    );

    // Strategy 1: Match "Next" / "Next »" / "»" link text
    const byText = links.find((a) => {
      const txt = (a.textContent || '')
        .replace(/[\u00a0\s]+/g, ' ')
        .trim();
      return /^(next(\s*[»>›])?|[»>›])$/i.test(txt);
    });
    if (byText) {
      try {
        return { url: new URL(byText.getAttribute('href'), currentUrl).toString(), reason: '' };
      } catch {
        // fall through
      }
    }

    // Strategy 2: Match pagination link pointing to `p` / `ppage` / `page` = currentPage + 1
    const pageKey = currentUrl.searchParams.has('ppage')
      ? 'ppage'
      : currentUrl.searchParams.has('page')
      ? 'page'
      : 'p';
    const currentPageForKey = parseInt(currentUrl.searchParams.get(pageKey), 10) || 1;
    const targetPage = currentPageForKey + 1;
    const byPageParam = links.find((a) => {
      const href = a.getAttribute('href') || '';
      if (!/[?&](?:p|ppage|page)=\d+/i.test(href)) return false;
      try {
        const u = new URL(href, currentUrl);
        return (
          parseInt(u.searchParams.get('p'), 10) === targetPage ||
          parseInt(u.searchParams.get('ppage'), 10) === targetPage ||
          parseInt(u.searchParams.get('page'), 10) === targetPage
        );
      } catch {
        return false;
      }
    });
    if (byPageParam) {
      try {
        return { url: new URL(byPageParam.getAttribute('href'), currentUrl).toString(), reason: '' };
      } catch {
        // ignore
      }
    }

    if (/^\/u\/\d+/i.test(currentUrl.pathname)) {
      return {
        url: null,
        reason: 'Author profile pages show all stories on one page (no pagination).',
      };
    }
    if (hasPageParamLinks) {
      return { url: null, reason: `Already on the last page (page ${currentPageForKey}).` };
    }
    return {
      url: null,
      reason: 'No next page link found on this page (only 1 page of results).',
    };
  }

  /**
   * Harvests the exact fandom character list directly from FFN's native Plus Filters
   * `<select>` dropdown ("All Characters..."), plus any characters on loaded story cards.
   */
  function refreshCharacterList() {
    const charSet = new Set();

    const allSelects = Array.from(document.querySelectorAll('select'));
    const charSelect = allSelects.find((sel) => {
      if (sel.closest('#sc-ffn-panel')) return false;
      if (sel.options.length < 3) return false;
      const firstText = (sel.options[0]?.textContent || '').trim();
      return /^all\s+characters/i.test(firstText);
    });
    if (charSelect) {
      for (const opt of charSelect.options) {
        const txt = (opt.textContent || '').trim();
        if (
          !txt ||
          /^all\s+/i.test(txt) ||
          /^without$/i.test(txt) ||
          /^none$/i.test(txt) ||
          /^rated\b/i.test(txt) ||
          /^rating:/i.test(txt) ||
          /^\(\?/i.test(txt) ||
          /^world:/i.test(txt)
        ) {
          continue;
        }
        charSet.add(txt);
      }
    }

    // Merge characters seen on loaded `.z-list` story cards (useful on /search/ pages)
    for (const entry of cardEntries) {
      for (const c of entry.data.characters || []) {
        if (c) charSet.add(c);
      }
    }

    fandomCharList = Array.from(charSet).sort((a, b) => a.localeCompare(b));
  }

  // --- Card registration & Hide button ---
  function registerCard(cardEl) {
    const data = P.parseStoryCard(cardEl);
    if (data.storyId && seenStoryIds.has(data.storyId)) return false;
    if (data.storyId) seenStoryIds.add(data.storyId);

    if (!cardEl.querySelector('.sc-ffn-card-hide-btn') && data.storyId) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sc-ffn-card-hide-btn';
      btn.dataset.storyId = data.storyId;
      btn.title = 'Hide or unhide this story locally';
      updateHideButton(btn, data.storyId);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (state.hiddenIds.has(data.storyId)) {
          state.hiddenIds.delete(data.storyId);
        } else {
          state.hiddenIds.add(data.storyId);
        }
        saveHidden();
        updateHideButton(btn, data.storyId);
        applyFiltersAndSort();
      });
      cardEl.insertBefore(btn, cardEl.firstChild);
    }

    cardEntries.push({ el: cardEl, data, originalIndex: cardEntries.length });
    return true;
  }

  function updateHideButton(btn, storyId) {
    const isHidden = state.hiddenIds.has(storyId);
    btn.textContent = isHidden ? 'Unhide' : 'Hide';
    btn.classList.toggle('is-hidden', isHidden);
  }

  // --- DOM Helper ---
  const panel = document.createElement('section');
  panel.id = 'sc-ffn-panel';

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else {
        node.setAttribute(k, v);
      }
    }
    for (const child of children) {
      if (child) node.appendChild(child);
    }
    return node;
  }

  function wrapWithHoverReason(btn, getReason) {
    const wrap = el('span', { class: 'sc-tooltip-wrap' });
    const tip = el('span', { class: 'sc-tooltip', role: 'tooltip', text: '' });
    let timer = null;

    wrap.addEventListener('mouseenter', () => {
      const reason = getReason();
      if (!reason) return;
      timer = setTimeout(() => {
        tip.textContent = reason;
        tip.classList.add('is-visible');
      }, 1000);
    });

    const hide = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      tip.classList.remove('is-visible');
    };

    wrap.addEventListener('mouseleave', hide);
    wrap.addEventListener('mousedown', hide);

    wrap.appendChild(btn);
    wrap.appendChild(tip);
    return wrap;
  }

  // Dynamic UI refs
  let statsEl;
  let liveNoteEl;
  let liveFlashTimer = null;
  let statusMsgEl;
  let stopBtn;
  let load3Btn;
  let load5Btn;
  let loadAllBtn;

  function syncPanelVisibility() {
    panel.classList.toggle('sc-panel-hidden', !state.panelVisible);
    document.body.classList.toggle('sc-ffn-ui-hidden', !state.panelVisible);
  }

  function renderPanel() {
    panel.classList.toggle('sc-dark', state.theme === 'dark');
    panel.classList.toggle('sc-collapsed', state.collapsed);
    syncPanelVisibility();
    panel.innerHTML = '';

    // Header
    statsEl = el('span', { class: 'sc-stats', text: 'Scanning…' });
    liveNoteEl = el('span', {
      class: 'sc-live-note',
      title: 'All filters apply instantly — no Search or Refresh needed.',
    }, [
      el('span', { class: 'sc-live-dot' }),
      el('span', { class: 'sc-live-text', text: 'Live — no refresh needed' }),
    ]);
    const toggleEnableBtn = el('button', {
      type: 'button',
      class: `sc-btn ${state.filters.enabled ? 'sc-btn-active' : ''}`,
      text: state.filters.enabled ? 'Filter: ON' : 'Filter: OFF',
      title: 'Master switch: toggles ALL filters (word count, characters, pairings, keywords, stats, and hidden stories). Turning OFF keeps your rules saved.',
      onClick: () => {
        state.filters.enabled = !state.filters.enabled;
        saveFilters();
        renderPanel();
        applyFiltersAndSort();
      },
    });
    const themeBtn = el('button', {
      type: 'button',
      class: 'sc-btn',
      text: state.theme === 'dark' ? 'FFN Light' : 'Dark',
      title: 'Switch this filter panel between native FF.net Light and Dark theme.',
      onClick: () => {
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        saveKey(STORAGE_KEYS.theme, state.theme);
        renderPanel();
      },
    });
    const resetBtn = el('button', {
      type: 'button',
      class: 'sc-btn sc-btn-danger',
      text: 'Reset',
      title: 'Clear all active filter rules (does NOT delete your saved presets or manually hidden stories).',
      onClick: () => {
        const keepEnabled = state.filters.enabled;
        state.filters = { ...P.DEFAULT_FILTERS, enabled: keepEnabled };
        pendingIncPairA = '';
        pendingExcPairA = '';
        saveFilters();
        renderPanel();
        applyFiltersAndSort();
      },
    });
    const collapseBtn = el('button', {
      type: 'button',
      class: 'sc-btn',
      text: state.collapsed ? 'Expand ▾' : 'Collapse ▴',
      title: 'Collapse or expand this panel to save screen space (filtering stays active).',
      onClick: () => {
        state.collapsed = !state.collapsed;
        saveKey(STORAGE_KEYS.collapsed, state.collapsed);
        panel.classList.toggle('sc-collapsed', state.collapsed);
        collapseBtn.textContent = state.collapsed ? 'Expand ▾' : 'Collapse ▴';
      },
    });

    const hidePanelBtn = el('button', {
      type: 'button',
      class: 'sc-btn',
      text: '×',
      title: 'Hide this panel and pause filtering. Showing it again from the extension icon restores your previous Filter ON/OFF state.',
      onClick: () => {
        const wasEnabled = state.filters.enabled !== false;
        state.panelVisible = false;
        state.filters = { ...state.filters, enabled: false };
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          chrome.storage.local.set({
            [STORAGE_KEYS.panelVisible]: false,
            [STORAGE_KEYS.enabledBeforeHide]: wasEnabled,
            [STORAGE_KEYS.filters]: state.filters,
          });
        }
        syncPanelVisibility();
        applyFiltersAndSort();
      },
    });

    panel.appendChild(
      el('div', { class: 'sc-header' }, [
        el('div', { class: 'sc-brand' }, [
          el('span', { class: 'sc-brand-dot' }),
          el('span', { text: 'StoryCompass — Plus Filters' }),
          statsEl,
          liveNoteEl,
        ]),
        el('div', { class: 'sc-header-actions' }, [
          toggleEnableBtn,
          themeBtn,
          resetBtn,
          collapseBtn,
          hidePanelBtn,
        ]),
      ])
    );

    const body = el('div', { class: 'sc-body' });

    // Row 1: Word Count, Status/Updated/Rating, Stats & Sort
    body.appendChild(
      el('div', { class: 'sc-grid-3' }, [
        buildWordCountBox(),
        buildMetaBox(),
        buildStatsBox(),
      ])
    );

    // Row 2: Characters (Pure dropdowns — auto-adds on click, zero typos!)
    const incCharBox = buildCharSelectBox({
      label: `Include Characters (${fandomCharList.length})`,
      placeholder: 'Select character to include…',
      listKey: 'includeChars',
      isExclude: false,
      extraRight: el('button', {
        type: 'button',
        class: 'sc-chip',
        text: `Mode: ${state.filters.includeCharsMode.toUpperCase()}`,
        title: 'Toggle ALL vs ANY character matching',
        onClick: () => {
          state.filters.includeCharsMode =
            state.filters.includeCharsMode === 'all' ? 'any' : 'all';
          saveFilters();
          renderPanel();
          applyFiltersAndSort();
        },
      }),
    });
    const excCharBox = buildCharSelectBox({
      label: 'Exclude Characters (Unlimited)',
      placeholder: 'Select character to exclude…',
      listKey: 'excludeChars',
      isExclude: true,
    });
    body.appendChild(el('div', { class: 'sc-grid-2' }, [incCharBox, excCharBox]));

    // Row 3: Pairings (Pure 2-slot dropdowns with `/` — auto-adds on 2nd pick!)
    const incPairBox = buildPairingSelectBox({
      label: 'Include Pairings (A / B or B / A)',
      listKey: 'includePairings',
      isExclude: false,
    });
    const excPairBox = buildPairingSelectBox({
      label: 'Exclude Pairings (Unlimited)',
      listKey: 'excludePairings',
      isExclude: true,
    });
    body.appendChild(el('div', { class: 'sc-grid-2' }, [incPairBox, excPairBox]));

    // Row 4: Title / Summary Keywords (free text since summaries are open prose)
    const incKwBox = buildKeywordBox({
      label: 'Include Keywords (Title/Summary)',
      placeholder: 'e.g., time travel, kingdom, uplift',
      listKey: 'includeKeywords',
      isExclude: false,
    });
    const excKwBox = buildKeywordBox({
      label: 'Exclude Keywords (Title/Summary)',
      placeholder: 'e.g., bashing, harem, slash, hiatus',
      listKey: 'excludeKeywords',
      isExclude: true,
    });
    body.appendChild(el('div', { class: 'sc-grid-2' }, [incKwBox, excKwBox]));

    // Row 5: Pagination + Presets + Hide Skipped
    statusMsgEl = el('span', { class: 'sc-status-msg', text: '' });
    const getDisabledReason = () => {
      if (loadingPages) return 'Already loading pages… click Stop to cancel.';
      if (!nextPageUrl) return nextPageReason || 'No next page link detected on this page.';
      return '';
    };
    const isLoadDisabled = !nextPageUrl || loadingPages;

    load3Btn = el('button', {
      type: 'button',
      class: 'sc-btn sc-btn-amber',
      text: 'Load +3 Pages',
      'aria-disabled': isLoadDisabled ? 'true' : 'false',
      onClick: () => {
        if (!nextPageUrl || loadingPages) {
          statusMsgEl.textContent = getDisabledReason();
          return;
        }
        loadNextPages(3);
      },
    });
    load5Btn = el('button', {
      type: 'button',
      class: 'sc-btn sc-btn-amber',
      text: 'Load +5 Pages',
      'aria-disabled': isLoadDisabled ? 'true' : 'false',
      onClick: () => {
        if (!nextPageUrl || loadingPages) {
          statusMsgEl.textContent = getDisabledReason();
          return;
        }
        loadNextPages(5);
      },
    });
    loadAllBtn = el('button', {
      type: 'button',
      class: 'sc-btn sc-btn-danger',
      text: 'Load All',
      'aria-disabled': isLoadDisabled ? 'true' : 'false',
      onClick: () => {
        if (!nextPageUrl || loadingPages) {
          statusMsgEl.textContent = getDisabledReason();
          return;
        }
        const ok = window.confirm(
          'Load ALL remaining pages?\n\n' +
            '• This will take a long time if there are many pages.\n' +
            '• Requests are paced slowly (3.0–5.5s random delay per page, with extra pauses every 10 pages) to stay human-like and avoid Cloudflare flags.\n' +
            '• Click "Stop" at any time to cancel.\n\n' +
            'Continue?'
        );
        if (!ok) return;
        loadNextPages(Infinity, { humanSlow: true });
      },
    });
    stopBtn = el('button', {
      type: 'button',
      class: 'sc-btn sc-btn-danger',
      text: 'Stop',
      style: loadingPages ? '' : 'display:none',
      onClick: () => {
        stopRequested = true;
      },
    });

    const presetSelect = el('select', {
      class: 'sc-select',
      title: 'Quickly load a previously saved filter profile.',
    }, [
      el('option', { value: '', text: 'Load preset…' }),
      ...state.presets.map((p, idx) =>
        el('option', { value: String(idx), text: p.name })
      ),
    ]);
    presetSelect.addEventListener('change', () => {
      const idx = parseInt(presetSelect.value, 10);
      if (!Number.isFinite(idx) || !state.presets[idx]) return;
      state.filters = { ...P.DEFAULT_FILTERS, ...state.presets[idx].filters, enabled: true };
      saveFilters();
      renderPanel();
      applyFiltersAndSort();
    });

    const savePresetBtn = el('button', {
      type: 'button',
      class: 'sc-btn sc-btn-primary',
      text: 'Save Preset',
      title: 'Save your current filter setup as a reusable named profile (stored locally in your browser).',
      onClick: () => {
        const name = window.prompt('Preset name (e.g., "500k+ No Harem"):');
        if (!name || !name.trim()) return;
        const clean = name.trim();
        state.presets = state.presets.filter((p) => p.name.toLowerCase() !== clean.toLowerCase());
        state.presets.unshift({ name: clean, filters: { ...state.filters } });
        saveKey(STORAGE_KEYS.presets, state.presets);
        renderPanel();
        applyFiltersAndSort();
      },
    });

    const hideReadToggle = el('button', {
      type: 'button',
      class: `sc-chip ${state.filters.hideRead ? 'sc-chip-active' : ''}`,
      text: `Hide skipped (${state.hiddenIds.size})`,
      title: 'Toggles ONLY stories you manually hid with the "Hide" button on each card. All other filters remain active.',
      onClick: () => {
        state.filters.hideRead = !state.filters.hideRead;
        saveFilters();
        renderPanel();
        applyFiltersAndSort();
      },
    });

    body.appendChild(
      el('div', { class: 'sc-footer-row' }, [
        el('div', { class: 'sc-row' }, [
          wrapWithHoverReason(load3Btn, getDisabledReason),
          wrapWithHoverReason(load5Btn, getDisabledReason),
          wrapWithHoverReason(loadAllBtn, getDisabledReason),
          stopBtn,
          statusMsgEl,
        ]),
        el('div', { class: 'sc-row' }, [hideReadToggle, presetSelect, savePresetBtn]),
      ])
    );

    panel.appendChild(body);
    updateStatsText();
  }

  function buildWordCountBox() {
    const presets = [
      { label: 'Any', val: 0 },
      { label: '50k+', val: 50000 },
      { label: '100k+', val: 100000 },
      { label: '250k+', val: 250000 },
      { label: '500k+', val: 500000 },
      { label: '1M+', val: 1000000 },
    ];

    const minInput = el('input', {
      type: 'number',
      min: '0',
      step: '10000',
      placeholder: 'Min words',
      class: 'sc-input sc-input-sm',
      value: state.filters.minWords > 0 ? String(state.filters.minWords) : '',
      onInput: (e) => {
        state.filters.minWords = parseInt(e.target.value, 10) || 0;
        saveFilters();
        applyFiltersAndSort();
      },
    });
    const maxInput = el('input', {
      type: 'number',
      min: '0',
      step: '10000',
      placeholder: 'Max words',
      class: 'sc-input sc-input-sm',
      value: state.filters.maxWords > 0 ? String(state.filters.maxWords) : '',
      onInput: (e) => {
        state.filters.maxWords = parseInt(e.target.value, 10) || 0;
        saveFilters();
        applyFiltersAndSort();
      },
    });

    return el('div', { class: 'sc-box' }, [
      el('div', { class: 'sc-label' }, [el('span', { text: 'Word Count' })]),
      el(
        'div',
        { class: 'sc-row' },
        presets.map((p) =>
          el('button', {
            type: 'button',
            class: `sc-chip ${state.filters.minWords === p.val ? 'sc-chip-active' : ''}`,
            text: p.label,
            onClick: () => {
              state.filters.minWords = p.val;
              saveFilters();
              renderPanel();
              applyFiltersAndSort();
            },
          })
        )
      ),
      el('div', { class: 'sc-row', style: 'margin-top:5px' }, [
        minInput,
        el('span', { text: 'to' }),
        maxInput,
      ]),
    ]);
  }

  function buildMetaBox() {
    const statusSel = el('select', { class: 'sc-select' }, [
      el('option', { value: 'any', text: 'Status: Any' }),
      el('option', { value: 'complete', text: 'Complete' }),
      el('option', { value: 'in-progress', text: 'In Progress' }),
    ]);
    statusSel.value = state.filters.status;
    statusSel.addEventListener('change', () => {
      state.filters.status = statusSel.value;
      saveFilters();
      applyFiltersAndSort();
    });

    const updatedSel = el('select', { class: 'sc-select' }, [
      el('option', { value: '0', text: 'Updated: Any' }),
      el('option', { value: '30', text: 'Last 30 days' }),
      el('option', { value: '90', text: 'Last 90 days' }),
      el('option', { value: '365', text: 'Last 1 year' }),
    ]);
    updatedSel.value = String(state.filters.updatedWithinDays);
    updatedSel.addEventListener('change', () => {
      state.filters.updatedWithinDays = parseInt(updatedSel.value, 10) || 0;
      saveFilters();
      applyFiltersAndSort();
    });

    const ratingChips = ['K', 'K+', 'T', 'M'].map((r) => {
      const active = state.filters.ratings.includes(r);
      return el('button', {
        type: 'button',
        class: `sc-chip sc-chip-rating ${active ? 'sc-chip-active' : ''}`,
        text: r,
        onClick: () => {
          state.filters.ratings = active
            ? state.filters.ratings.filter((x) => x !== r)
            : [...state.filters.ratings, r];
          saveFilters();
          renderPanel();
          applyFiltersAndSort();
        },
      });
    });

    return el('div', { class: 'sc-box' }, [
      el('div', { class: 'sc-label' }, [el('span', { text: 'Status, Updated & Rating' })]),
      el('div', { class: 'sc-row' }, [statusSel, updatedSel]),
      el('div', { class: 'sc-row', style: 'margin-top:5px' }, [
        el('span', { style: 'font-size:10px;color:var(--sc-muted)', text: 'Rated:' }),
        ...ratingChips,
      ]),
    ]);
  }

  function buildStatsBox() {
    const makeStatInput = (placeholder, key) =>
      el('input', {
        type: 'number',
        min: '0',
        placeholder,
        class: 'sc-input sc-input-sm',
        value: state.filters[key] > 0 ? String(state.filters[key]) : '',
        onInput: (e) => {
          state.filters[key] = parseInt(e.target.value, 10) || 0;
          saveFilters();
          applyFiltersAndSort();
        },
      });

    const sortSel = el('select', {
      class: 'sc-select',
      title: 'Re-order all currently loaded stories on this page (loads apply immediately).',
    }, [
      el('option', { value: 'default', text: 'Sort: Page Default' }),
      el('option', { value: 'words', text: 'Sort: Words ↓' }),
      el('option', { value: 'favs', text: 'Sort: Favs ↓' }),
      el('option', { value: 'follows', text: 'Sort: Follows ↓' }),
      el('option', { value: 'reviews', text: 'Sort: Reviews ↓' }),
      el('option', { value: 'updated', text: 'Sort: Updated ↓' }),
    ]);
    sortSel.value = state.filters.sortBy;
    sortSel.addEventListener('change', () => {
      state.filters.sortBy = sortSel.value;
      saveFilters();
      applyFiltersAndSort();
    });

    return el('div', { class: 'sc-box' }, [
      el('div', { class: 'sc-label' }, [el('span', { text: 'Stats & Sort' })]),
      el('div', { class: 'sc-row' }, [
        makeStatInput('Min Favs', 'minFavs'),
        makeStatInput('Min Follows', 'minFollows'),
        makeStatInput('Min Revs', 'minReviews'),
      ]),
      el('div', { class: 'sc-row', style: 'margin-top:5px' }, [sortSel]),
    ]);
  }

  function renderTagsList(listKey, isExclude) {
    if (state.filters[listKey].length === 0) return null;
    return el(
      'div',
      { class: 'sc-tags' },
      state.filters[listKey].map((item) =>
        el('span', { class: `sc-tag ${isExclude ? 'sc-tag-exclude' : ''}` }, [
          el('span', { text: `${isExclude ? '-' : '+'}${item}` }),
          el('button', {
            type: 'button',
            text: '×',
            title: `Remove ${item}`,
            onClick: () => {
              state.filters[listKey] = state.filters[listKey].filter((x) => x !== item);
              saveFilters();
              renderPanel();
              applyFiltersAndSort();
            },
          }),
        ])
      )
    );
  }

  /**
   * Pure `<select>` character picker (zero typing, auto-adds chip on select).
   */
  function buildCharSelectBox({ label, placeholder, listKey, isExclude, extraRight }) {
    const selectedSet = new Set(state.filters[listKey].map((x) => x.toLowerCase()));
    const available = fandomCharList.filter((name) => !selectedSet.has(name.toLowerCase()));

    const sel = el('select', { class: 'sc-select sc-select-grow' }, [
      el('option', {
        value: '',
        text: available.length > 0 ? placeholder : 'No character list on this page',
      }),
      ...available.map((name) => el('option', { value: name, text: name })),
    ]);

    sel.addEventListener('change', () => {
      const picked = sel.value;
      if (!picked) return;
      if (!state.filters[listKey].some((x) => x.toLowerCase() === picked.toLowerCase())) {
        state.filters[listKey].push(picked);
      }
      saveFilters();
      renderPanel();
      applyFiltersAndSort();
    });

    return el('div', {
      class: `sc-box ${isExclude ? 'sc-box-exclude' : 'sc-box-include'}`,
      title: isExclude
        ? 'Exclude stories containing ANY of these characters (unlimited — unlike FF.net’s 2-character limit).'
        : 'Require stories to include these characters. Click Mode: ALL / ANY to switch matching.',
    }, [
      el('div', { class: 'sc-label' }, [
        el('span', { text: label }),
        extraRight || null,
      ]),
      el('div', { class: 'sc-row' }, [sel]),
      renderTagsList(listKey, isExclude),
    ]);
  }

  /**
   * Pure 2-slot `<select>` pairing builder with `/` (zero typing, auto-adds on 2nd pick).
   */
  function buildPairingSelectBox({ label, listKey, isExclude }) {
    const pendingA = isExclude ? pendingExcPairA : pendingIncPairA;
    const setPendingA = (val) => {
      if (isExclude) pendingExcPairA = val;
      else pendingIncPairA = val;
    };

    const selA = el('select', { class: 'sc-select sc-select-grow' }, [
      el('option', { value: '', text: 'Character 1…' }),
      ...fandomCharList.map((name) => {
        const opt = el('option', { value: name, text: name });
        if (name === pendingA) opt.selected = true;
        return opt;
      }),
    ]);

    const selB = el('select', { class: 'sc-select sc-select-grow' }, [
      el('option', {
        value: '',
        text: pendingA ? 'Pick Character 2…' : 'Character 2…',
      }),
      ...fandomCharList
        .filter((name) => name !== pendingA)
        .map((name) => el('option', { value: name, text: name })),
    ]);
    selB.disabled = !pendingA;

    selA.addEventListener('change', () => {
      setPendingA(selA.value);
      renderPanel();
    });

    selB.addEventListener('change', () => {
      const charA = pendingA;
      const charB = selB.value;
      if (!charA || !charB) return;
      const pair = `${charA}/${charB}`;
      if (!state.filters[listKey].some((x) => x.toLowerCase() === pair.toLowerCase())) {
        state.filters[listKey].push(pair);
      }
      setPendingA('');
      saveFilters();
      renderPanel();
      applyFiltersAndSort();
    });

    return el('div', {
      class: `sc-box ${isExclude ? 'sc-box-exclude' : 'sc-box-include'}`,
      title: isExclude
        ? 'Hide stories with ANY of these bracketed pairings [A, B] or [B, A]. Order does not matter.'
        : 'Show only stories matching at least one bracketed pairing [A, B] or [B, A]. Order does not matter.',
    }, [
      el('div', { class: 'sc-label' }, [el('span', { text: label })]),
      el('div', { class: 'sc-row' }, [
        selA,
        el('span', { class: 'sc-pair-slash', text: '/' }),
        selB,
      ]),
      renderTagsList(listKey, isExclude),
    ]);
  }

  /**
   * Free-text box strictly for open prose keywords (title & summary).
   */
  function buildKeywordBox({ label, placeholder, listKey, isExclude }) {
    const input = el('input', {
      type: 'text',
      placeholder,
      class: 'sc-input sc-input-grow',
      autocomplete: 'off',
    });

    const commit = () => {
      const parts = input.value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length === 0) return;
      for (const part of parts) {
        if (!state.filters[listKey].some((x) => x.toLowerCase() === part.toLowerCase())) {
          state.filters[listKey].push(part);
        }
      }
      input.value = '';
      saveFilters();
      renderPanel();
      applyFiltersAndSort();
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        commit();
      }
    });

    const addBtn = el('button', {
      type: 'button',
      class: `sc-btn ${isExclude ? 'sc-btn-danger' : 'sc-btn-primary'}`,
      text: isExclude ? 'Exclude' : 'Add',
      onClick: commit,
    });

    return el('div', {
      class: `sc-box ${isExclude ? 'sc-box-exclude' : 'sc-box-include'}`,
      title: isExclude
        ? 'Hide stories if ANY of these words/phrases appear in the title, author, or summary (comma-separated).'
        : 'Require ALL of these words/phrases in the title, author, or summary (comma-separated).',
    }, [
      el('div', { class: 'sc-label' }, [el('span', { text: label })]),
      el('div', { class: 'sc-row' }, [input, addBtn]),
      renderTagsList(listKey, isExclude),
    ]);
  }

  // --- Filtering & Sorting ---
  let lastShown = 0;
  let lastTotal = 0;

  function updateStatsText() {
    if (!statsEl) return;
    const hiddenCount = lastTotal - lastShown;
    statsEl.textContent = `Showing ${lastShown} / ${lastTotal} (${hiddenCount} hidden)`;
    statsEl.classList.toggle('sc-has-hidden', hiddenCount > 0);
  }

  function flashLiveUpdated() {
    if (!liveNoteEl) return;
    const textNode = liveNoteEl.querySelector('.sc-live-text');
    if (textNode) textNode.textContent = 'Updated live';
    liveNoteEl.classList.add('is-flash');
    if (liveFlashTimer) clearTimeout(liveFlashTimer);
    liveFlashTimer = setTimeout(() => {
      if (textNode) textNode.textContent = 'Live — no refresh needed';
      liveNoteEl.classList.remove('is-flash');
    }, 1100);
  }

  function applyFiltersAndSort(shouldFlash = false) {
    let shown = 0;
    for (const entry of cardEntries) {
      const res = P.evaluateStory(entry.data, state.filters, state.hiddenIds);
      entry.el.classList.toggle('sc-ffn-hidden-card', !res.match);
      if (res.match) shown += 1;

      const hideBtn = entry.el.querySelector('.sc-ffn-card-hide-btn');
      if (hideBtn && entry.data.storyId) updateHideButton(hideBtn, entry.data.storyId);
    }

    lastShown = shown;
    lastTotal = cardEntries.length;
    updateStatsText();
    if (shouldFlash) flashLiveUpdated();

    const sorted = [...cardEntries];
    const sortBy = state.filters.sortBy;
    if (sortBy === 'default') {
      sorted.sort((a, b) => a.originalIndex - b.originalIndex);
    } else if (sortBy === 'updated') {
      sorted.sort((a, b) => (b.data.updatedMs || 0) - (a.data.updatedMs || 0));
    } else {
      sorted.sort((a, b) => (b.data[sortBy] || 0) - (a.data[sortBy] || 0));
    }

    if (cardParent && endAnchor.parentNode === cardParent) {
      const frag = document.createDocumentFragment();
      for (const entry of sorted) {
        frag.appendChild(entry.el);
      }
      cardParent.insertBefore(frag, endAnchor);
    }
  }

  // --- Polite Auto-Pagination ---
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function loadNextPages(count, options = {}) {
    if (loadingPages || !nextPageUrl) return;
    const isAllMode = !Number.isFinite(count);
    const humanSlow = Boolean(options.humanSlow);

    loadingPages = true;
    stopRequested = false;
    load3Btn.setAttribute('aria-disabled', 'true');
    load5Btn.setAttribute('aria-disabled', 'true');
    if (loadAllBtn) loadAllBtn.setAttribute('aria-disabled', 'true');
    stopBtn.style.display = '';

    let loaded = 0;
    let addedStories = 0;

    try {
      for (let i = 0; i < count; i++) {
        if (stopRequested) {
          statusMsgEl.textContent = `Stopped after +${loaded} page(s) (+${addedStories} stories).`;
          break;
        }
        if (!nextPageUrl) {
          statusMsgEl.textContent = `Reached last page (+${loaded} page(s), +${addedStories} stories).`;
          break;
        }

        statusMsgEl.textContent = isAllMode
          ? `Loading page ${i + 1} (All mode)…`
          : `Loading page ${i + 1}/${count}…`;
        const fetchedUrl = nextPageUrl;
        const res = await fetch(fetchedUrl, { credentials: 'include' });

        if (!res.ok) {
          statusMsgEl.textContent =
            res.status === 403 || res.status === 503
              ? 'Paused: Cloudflare check detected. Browse normally and retry.'
              : `Stopped: HTTP ${res.status}`;
          break;
        }

        const html = await res.text();
        if (/cf-browser-verification|Just a moment\.\.\./i.test(html)) {
          statusMsgEl.textContent = 'Paused: Cloudflare check detected. Browse normally and retry.';
          break;
        }

        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const newCards = Array.from(doc.querySelectorAll('.z-list'));

        if (newCards.length === 0) {
          statusMsgEl.textContent = 'No more stories found on next page.';
          nextPageUrl = null;
          break;
        }

        for (const card of newCards) {
          const imported = document.importNode(card, true);
          imported.classList.add('sc-ffn-loaded-card');
          // Hydrate FFN lazy-loaded cover thumbnails (`data-original` / `data-src`)
          for (const img of imported.querySelectorAll('img[data-original], img[data-src]')) {
            let realSrc = (
              img.getAttribute('data-original') ||
              img.getAttribute('data-src') ||
              ''
            ).trim();
            if (realSrc.startsWith('//')) realSrc = `https:${realSrc}`;
            if (realSrc) {
              img.setAttribute('src', realSrc);
              img.setAttribute('loading', 'lazy');
              img.classList.remove('lazy');
            }
          }
          if (registerCard(imported) && cardParent && endAnchor.parentNode === cardParent) {
            cardParent.insertBefore(imported, endAnchor);
            addedStories += 1;
          }
        }

        const nextInfo = detectPagination(doc, fetchedUrl);
        nextPageUrl = nextInfo.url;
        nextPageReason = nextInfo.reason;
        loaded += 1;
        refreshCharacterList();
        applyFiltersAndSort();
        statusMsgEl.textContent = `Loaded +${loaded} page(s) (+${addedStories} stories).`;

        if (i < count - 1 && nextPageUrl && !stopRequested) {
          let delayMs;
          if (humanSlow) {
            const isBreather = loaded > 0 && loaded % 10 === 0;
            delayMs = isBreather
              ? 6000 + Math.floor(Math.random() * 4000)
              : 3000 + Math.floor(Math.random() * 2500);
            const label = isBreather ? 'Taking a short breather' : 'Pacing slowly';
            statusMsgEl.textContent = `Loaded +${loaded} page(s) (+${addedStories} stories). ${label} (${(delayMs / 1000).toFixed(1)}s)…`;
          } else {
            delayMs = 2000 + Math.floor(Math.random() * 1500);
            statusMsgEl.textContent = `Loaded +${loaded} page(s) (+${addedStories} stories). Waiting ${(delayMs / 1000).toFixed(1)}s…`;
          }
          await sleep(delayMs);
        }
      }
    } catch (err) {
      statusMsgEl.textContent = `Stopped: ${err.message || 'Network error'}`;
    } finally {
      loadingPages = false;
      stopRequested = false;
      stopBtn.style.display = 'none';
      const dis = !nextPageUrl ? 'true' : 'false';
      load3Btn.setAttribute('aria-disabled', dis);
      load5Btn.setAttribute('aria-disabled', dis);
      if (loadAllBtn) loadAllBtn.setAttribute('aria-disabled', dis);
    }
  }

  // --- Boot ---
  loadState(() => {
    const lastInitialCard = initialCards[initialCards.length - 1];
    if (cardParent && lastInitialCard) {
      cardParent.insertBefore(endAnchor, lastInitialCard.nextSibling);
    }
    for (const card of initialCards) registerCard(card);
    if (cardParent) {
      cardParent.insertBefore(panel, initialCards[0]);
    }
    const initPage = detectPagination(document, window.location.href);
    nextPageUrl = initPage.url;
    nextPageReason = initPage.reason;
    refreshCharacterList();
    renderPanel();
    applyFiltersAndSort();
  });

  // React to popup changes live
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let dirty = false;
      if (changes[STORAGE_KEYS.filters]?.newValue) {
        state.filters = { ...P.DEFAULT_FILTERS, ...changes[STORAGE_KEYS.filters].newValue };
        dirty = true;
      }
      if (changes[STORAGE_KEYS.hidden]?.newValue) {
        state.hiddenIds = new Set(changes[STORAGE_KEYS.hidden].newValue);
        dirty = true;
      }
      if (changes[STORAGE_KEYS.presets]?.newValue) {
        state.presets = changes[STORAGE_KEYS.presets].newValue;
        dirty = true;
      }
      if (typeof changes[STORAGE_KEYS.panelVisible]?.newValue === 'boolean') {
        state.panelVisible = changes[STORAGE_KEYS.panelVisible].newValue;
        syncPanelVisibility();
      }
      if (dirty) {
        renderPanel();
        applyFiltersAndSort();
      }
    });
  }
})();
