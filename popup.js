(function () {
  'use strict';

  const KEYS = {
    filters: 'sc_ffn_filters',
    presets: 'sc_ffn_presets',
    hidden: 'sc_ffn_hidden',
    panelVisible: 'sc_ffn_panel_visible',
    enabledBeforeHide: 'sc_ffn_enabled_before_hide',
  };

  const toggleBtn = document.getElementById('toggle-enabled');
  const toggleVisibleBtn = document.getElementById('toggle-visible');
  const hiddenCountEl = document.getElementById('hidden-count');
  const clearHiddenBtn = document.getElementById('clear-hidden');
  const presetListEl = document.getElementById('preset-list');
  const presetEmptyEl = document.getElementById('preset-empty');
  const devCreditEl = document.getElementById('dev-credit');

  if (devCreditEl && typeof chrome !== 'undefined' && chrome.runtime?.getManifest) {
    const manifest = chrome.runtime.getManifest();
    devCreditEl.textContent = `${manifest.author || 'Stanorius Software'} · v${manifest.version}`;
  }

  let currentFilters = { enabled: true };
  let panelVisible = true;
  let presets = [];

  function renderToggle() {
    const on = currentFilters.enabled !== false;
    toggleBtn.textContent = on ? 'ON' : 'OFF';
    toggleBtn.classList.toggle('btn-on', on);
  }

  function renderVisibleToggle() {
    toggleVisibleBtn.textContent = panelVisible ? 'ON' : 'OFF';
    toggleVisibleBtn.classList.toggle('btn-on', panelVisible);
  }

  function renderPresets() {
    presetListEl.innerHTML = '';
    presetEmptyEl.style.display = presets.length === 0 ? 'block' : 'none';
    presets.forEach((preset, idx) => {
      const li = document.createElement('li');
      li.className = 'preset-item';

      const name = document.createElement('span');
      name.className = 'preset-name';
      name.textContent = preset.name;

      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.gap = '4px';

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'btn';
      applyBtn.textContent = 'Apply';
      applyBtn.addEventListener('click', () => {
        chrome.storage.local.set({ [KEYS.filters]: { ...preset.filters, enabled: true } });
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => {
        presets = presets.filter((_, i) => i !== idx);
        chrome.storage.local.set({ [KEYS.presets]: presets });
        renderPresets();
      });

      actions.appendChild(applyBtn);
      actions.appendChild(delBtn);
      li.appendChild(name);
      li.appendChild(actions);
      presetListEl.appendChild(li);
    });
  }

  chrome.storage.local.get(Object.values(KEYS), (res) => {
    currentFilters = res[KEYS.filters] || { enabled: true };
    panelVisible = res[KEYS.panelVisible] !== false;
    presets = Array.isArray(res[KEYS.presets]) ? res[KEYS.presets] : [];
    const hidden = Array.isArray(res[KEYS.hidden]) ? res[KEYS.hidden] : [];
    hiddenCountEl.textContent = String(hidden.length);
    renderToggle();
    renderVisibleToggle();
    renderPresets();
  });

  toggleBtn.addEventListener('click', () => {
    currentFilters = { ...currentFilters, enabled: !(currentFilters.enabled !== false) };
    chrome.storage.local.set({ [KEYS.filters]: currentFilters });
    renderToggle();
  });

  toggleVisibleBtn.addEventListener('click', () => {
    const nextVisible = !panelVisible;
    if (!nextVisible) {
      // Hiding panel: remember current Filter ON/OFF state, then pause filtering
      const wasEnabled = currentFilters.enabled !== false;
      panelVisible = false;
      currentFilters = { ...currentFilters, enabled: false };
      chrome.storage.local.set({
        [KEYS.panelVisible]: false,
        [KEYS.enabledBeforeHide]: wasEnabled,
        [KEYS.filters]: currentFilters,
      });
      renderVisibleToggle();
      renderToggle();
    } else {
      // Showing panel again: restore Filter ON/OFF state from before it was hidden
      chrome.storage.local.get([KEYS.enabledBeforeHide], (res) => {
        const restoreEnabled =
          typeof res[KEYS.enabledBeforeHide] === 'boolean' ? res[KEYS.enabledBeforeHide] : true;
        panelVisible = true;
        currentFilters = { ...currentFilters, enabled: restoreEnabled };
        chrome.storage.local.set({
          [KEYS.panelVisible]: true,
          [KEYS.filters]: currentFilters,
        });
        renderVisibleToggle();
        renderToggle();
      });
    }
  });

  clearHiddenBtn.addEventListener('click', () => {
    chrome.storage.local.set({ [KEYS.hidden]: [] }, () => {
      hiddenCountEl.textContent = '0';
    });
  });
})();
