'use strict';

(function () {
  const Domains = globalThis.AntifishDomains;
  if (!Domains) return;
  const I18n = globalThis.AntifishI18n;
  if (!I18n) return;

  const t = I18n.t.bind(I18n);

  const cardEl = document.getElementById('status-card');
  const hostnameEl = document.getElementById('hostname');
  const statusTextEl = document.getElementById('status-text');
  const detailEl = document.getElementById('detail');
  const openOptionsButton = document.getElementById('open-options');
  const addCurrentDomainButton = document.getElementById('add-current-domain');
  const domainActions = document.getElementById('domain-actions');
  const pauseStatusEl = document.getElementById('pause-status');
  const resumeNowButton = document.getElementById('resume-now');
  const pauseNowButton = document.getElementById('pause-now');
  const pauseDurationSelect = document.getElementById('pause-duration');

  let lastStatus = null;
  let pauseUntil = null;
  let pauseTimer = null;

  function formatRemaining(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0');
  }

  function setPausedView(visible, until) {
    pauseUntil = visible && typeof until === 'number' ? until : null;
    if (pauseUntil !== null) {
      pauseStatusEl.hidden = false;
      pauseStatusEl.textContent = t('popCountdown', [formatRemaining(pauseUntil - Date.now())]);
      resumeNowButton.hidden = false;
      startCountdown();
    } else {
      pauseStatusEl.hidden = true;
      resumeNowButton.hidden = true;
    }
  }

  function render(state, hostname, warningVisible, paused, pausedUntil) {
    lastStatus = { state: state, hostname: hostname || '', warningVisible: !!warningVisible, paused: !!paused };

    // The domain actions (add current domain / pause controls) are offered
    // whenever a web page is active.
    domainActions.hidden = !(state === 'trusted' || state === 'untrusted');

    // "Add current domain" is offered only for untrusted web pages with a
    // valid hostname.
    if (state === 'untrusted') {
      const normalized = hostname ? Domains.normalizeDomain(hostname) : null;
      addCurrentDomainButton.hidden = !normalized;
    } else {
      addCurrentDomainButton.hidden = true;
    }

    if (paused) {
      cardEl.dataset.state = 'paused';
      hostnameEl.textContent = hostname || '—';
      statusTextEl.textContent = t('popPaused');
      detailEl.hidden = true;
      detailEl.textContent = '';
      if (pausedUntil === null || pausedUntil === undefined) {
        chrome.storage.local.get({ protectionPausedUntil: null }, (items) => {
          const u = items && items.protectionPausedUntil;
          setPausedView(true, typeof u === 'number' ? u : null);
        });
      } else {
        setPausedView(true, pausedUntil);
      }
      return;
    }

    cardEl.dataset.state = state;
    if (state === 'trusted') {
      hostnameEl.textContent = hostname || '—';
      statusTextEl.textContent = t('popStatusTrusted');
      detailEl.textContent = t('popDetailTrusted');
      detailEl.hidden = false;
    } else if (state === 'untrusted') {
      hostnameEl.textContent = hostname || '—';
      statusTextEl.textContent = t('popStatusUntrusted');
      detailEl.textContent = warningVisible ? t('popDetailUntrustedShown') : t('popDetailUntrustedHidden');
      detailEl.hidden = false;
    } else if (state === 'not-inspectable') {
      hostnameEl.textContent = '—';
      statusTextEl.textContent = t('popStatusNotInspectable');
      detailEl.textContent = t('popDetailNotInspectable');
      detailEl.hidden = false;
    } else {
      hostnameEl.textContent = '…';
      statusTextEl.textContent = t('popStatusLoading');
      detailEl.hidden = true;
      detailEl.textContent = '';
    }
    setPausedView(false, null);
  }

  function queryStatus() {
    try {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (chrome.runtime.lastError) {
          render('not-inspectable');
          return;
        }
        const tab = tabs && tabs[0];
        if (!tab || typeof tab.id !== 'number') {
          render('not-inspectable');
          return;
        }
        try {
          chrome.tabs.sendMessage(
            tab.id,
            { type: 'antifish:status' },
            { frameId: 0 },
            (response) => {
              if (chrome.runtime.lastError || !response || !response.ok) {
                render('not-inspectable');
                return;
              }
              render(
                response.trusted ? 'trusted' : 'untrusted',
                response.hostname,
                !!response.warningVisible,
                !!response.paused,
                response.pausedUntil || null
              );
            }
          );
        } catch (_) {
          render('not-inspectable');
        }
      });
    } catch (_) {
      render('not-inspectable');
    }
  }

  function setStorageValue(area, key, value) {
    return new Promise((resolve) => {
      const storageArea = area === 'sync' ? chrome.storage.sync : chrome.storage.local;
      try {
        if (value === null || value === undefined) {
          storageArea.remove(key, () => resolve());
        } else {
          storageArea.set({ [key]: value }, () => resolve());
        }
      } catch (error) {
        resolve({ error: error });
      }
    });
  }

  function addCurrentDomain() {
    if (!lastStatus || !lastStatus.hostname) return;
    const hostname = lastStatus.hostname;
    if (Domains.normalizeDomain(hostname) === null) return;
    chrome.storage.sync.get({ trustedDomains: [] }, (items) => {
      if (chrome.runtime.lastError) return;
      const list = Domains.normalizeDomains(items && items.trustedDomains);
      const next = Domains.addTrustedDomain(list, hostname);
      setStorageValue('sync', 'trustedDomains', next).then(() => {
        detailEl.textContent = t('popAddedCurrent', [hostname]);
        detailEl.hidden = false;
        queryStatus();
      });
    });
  }

  function requestPause() {
    if (!pauseDurationSelect) return;
    const selected = pauseDurationSelect.value;
    const minutes = parseInt(selected, 10);
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    const until = Date.now() + minutes * 60 * 1000;
    setStorageValue('local', 'protectionPausedUntil', until).then(() => {
      setPausedView(true, until);
      queryStatus();
    });
  }

  function requestResume() {
    setStorageValue('local', 'protectionPausedUntil', null).then(() => {
      setPausedView(false, null);
      queryStatus();
    });
  }

  function startCountdown() {
    if (pauseTimer) return;
    pauseTimer = setInterval(() => {
      if (pauseUntil === null) {
        pauseTimer = null;
        clearInterval(pauseTimer);
        return;
      }
      const remaining = pauseUntil - Date.now();
      if (remaining <= 0) {
        setPausedView(false, null);
        return;
      }
      if (pauseStatusEl.hidden === false) {
        pauseStatusEl.textContent = t('popCountdown', [formatRemaining(remaining)]);
      }
    }, 1000);
  }

  openOptionsButton.addEventListener('click', () => {
    try {
      chrome.runtime.openOptionsPage(() => {
        void chrome.runtime.lastError;
        window.close();
      });
    } catch (_) {
      window.close();
    }
  });

  if (addCurrentDomainButton) {
    addCurrentDomainButton.addEventListener('click', addCurrentDomain);
  }
  if (pauseNowButton) {
    pauseNowButton.addEventListener('click', requestPause);
  }
  if (resumeNowButton) {
    resumeNowButton.addEventListener('click', requestResume);
  }

  try {
    document.documentElement.setAttribute('lang', I18n.locale());
    if (typeof I18n.localize === 'function') I18n.localize(document);
  } catch (_) {}

  render('loading');
  queryStatus();
  startCountdown();
})();
