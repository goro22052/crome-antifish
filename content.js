(function () {
  'use strict';

  const Domains = globalThis.AntifishDomains;
  if (!Domains) return;

  // Translation helper (common/i18n.js, loaded before this script).
  const I18n = globalThis.AntifishI18n;
  if (!I18n) return;

  const STRONG_AUTOCOMPLETE = new Set([
    'current-password',
    'new-password',
    'username',
    'email',
  ]);
  const WEAK_TYPES = new Set(['text', 'email', 'tel']);
  const WEAK_KEYWORDS = ['login', 'user', 'email', 'mail', 'account'];

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const HOST_TAG = 'antifish-warning-root';

  const state = {
    loaded: false,
    trustedDomains: [],
    trusted: false,
    dismissed: false,
    bannerVisible: false,
    paused: false,
    pausedUntil: null,
  };

  /** @type {HTMLElement | null} */
  let bannerHost = null;
  let loadPromise = null;
  let mutationCheckScheduled = false;

  function uiLocale() {
    return typeof I18n.locale === 'function' ? I18n.locale() : 'uk';
  }

  function notifyIcon() {
    // Only the top frame decides the toolbar icon; subframes warn locally.
    let isTop = true;
    try {
      isTop = window.top === window;
    } catch (_) {
      isTop = false;
    }
    if (!isTop) return;

    try {
      chrome.runtime.sendMessage(
        { type: 'antifish:icon', trusted: !!state.trusted, paused: !!state.paused },
        () => {
          // Reading lastError suppresses "Unchecked runtime.lastError" noise when
          // the service worker is restarting or the extension was reloaded.
          void chrome.runtime.lastError;
        }
      );
    } catch (_) {
      // Extension context invalidated; nothing to update.
    }
  }

  function isPauseActive() {
    return typeof state.pausedUntil === 'number' && state.pausedUntil > Date.now();
  }

  function refreshPause() {
    const wasPaused = state.paused;
    state.paused = isPauseActive();
    if (state.paused !== wasPaused) {
      if (state.paused) {
        // While paused, suppress the warning banner.
        if (bannerHost) hideBanner();
      }
      notifyIcon();
    }
  }

  function loadPause() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get({ protectionPausedUntil: null }, (items) => {
          if (chrome.runtime.lastError) {
            resolve();
            return;
          }
          const until = items && items.protectionPausedUntil;
          state.pausedUntil = (typeof until === 'number' && !Number.isNaN(until)) ? until : null;
          resolve();
        });
      } catch (_) {
        resolve();
      }
    });
  }

  function schedulePauseTimer() {
    if (typeof state.pausedUntil !== 'number') return;
    const remaining = state.pausedUntil - Date.now();
    if (remaining <= 0) {
      refreshPause();
      return;
    }
    setTimeout(() => {
      refreshPause();
    }, remaining + 50);
  }

  function showBanner() {
    if (state.trusted) return;
    if (state.paused) return;
    if (!bannerHost || !bannerHost.isConnected) {
      if (!buildBanner()) return;
    }
    state.bannerVisible = true;
    bannerHost.style.setProperty('display', 'block', 'important');
  }

  function hideBanner() {
    if (bannerHost) {
      bannerHost.style.setProperty('display', 'none', 'important');
    }
    state.bannerVisible = false;
  }

  function dismissBanner() {
    state.dismissed = true;
    hideBanner();
  }

  function setHostStyles(host) {
    const styles = {
      position: 'fixed',
      top: '12px',
      left: '50%',
      transform: 'translateX(-50%)',
      'z-index': '2147483647',
      width: 'min(760px, calc(100vw - 24px))',
      'max-width': 'calc(100vw - 24px)',
      display: 'none',
      margin: '0',
      padding: '0',
      border: '0',
      background: 'transparent',
      'pointer-events': 'none',
      'box-sizing': 'border-box',
      opacity: '1',
      visibility: 'visible',
      filter: 'none',
      'clip-path': 'none',
      'line-height': 'normal',
      'text-align': 'left',
    };
    for (const [property, value] of Object.entries(styles)) {
      host.style.setProperty(property, value, 'important');
    }
  }

  function buildBanner() {
    const parent = document.documentElement;
    if (!parent) return false;

    const host = document.createElement(HOST_TAG);
    setHostStyles(host);

    let shadow;
    try {
      // Closed mode keeps the banner internals out of page-accessible JS.
      shadow = host.attachShadow({ mode: 'closed' });
    } catch (_) {
      return false;
    }

    const styleText = `
      .card {
        all: initial;
        box-sizing: border-box;
        display: flex;
        align-items: flex-start;
        gap: 12px;
        padding: 14px 16px;
        border-radius: 14px;
        border: 1px solid rgba(255, 255, 255, 0.28);
        background: linear-gradient(135deg, #b91c1c 0%, #7f1d1d 100%);
        color: #ffffff;
        box-shadow: 0 18px 40px -12px rgba(0, 0, 0, 0.55), 0 4px 12px rgba(0, 0, 0, 0.25);
        font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        font-size: 15px;
        font-weight: 400;
        line-height: 1.45;
        text-align: left;
        letter-spacing: normal;
        text-transform: none;
        white-space: normal;
        word-spacing: normal;
        direction: ltr;
        pointer-events: auto;
        animation: antifish-slide-in 220ms ease-out;
        -webkit-font-smoothing: antialiased;
      }
      .icon {
        flex: 0 0 auto;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        margin-top: 1px;
        color: #fde68a;
      }
      .icon svg {
        display: block;
        width: 26px;
        height: 26px;
      }
      .content {
        flex: 1 1 auto;
        min-width: 0;
      }
      .message {
        margin: 0;
        color: #ffffff;
        font-size: 15px;
        font-weight: 600;
        line-height: 1.45;
        overflow-wrap: anywhere;
      }
      .host {
        margin: 5px 0 0;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        color: #fee2e2;
        font-size: 13px;
        font-weight: 400;
        line-height: 1.35;
      }
      .host-label {
        font-weight: 500;
      }
      .host-code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
        font-size: 12.5px;
        line-height: 1.35;
        background: rgba(0, 0, 0, 0.28);
        color: #ffffff;
        padding: 1px 6px;
        border-radius: 5px;
        overflow-wrap: anywhere;
        word-break: break-all;
      }
      .dismiss {
        all: initial;
        box-sizing: border-box;
        flex: 0 0 auto;
        align-self: center;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        appearance: none;
        -webkit-appearance: none;
        border: 0;
        border-radius: 9px;
        padding: 8px 14px;
        background: #ffffff;
        color: #7f1d1d;
        font-family: inherit;
        font-size: 14px;
        font-weight: 700;
        line-height: 1.2;
        letter-spacing: normal;
        text-transform: none;
        white-space: nowrap;
        text-align: center;
        user-select: none;
        -webkit-user-select: none;
        transition: background-color 120ms ease, transform 80ms ease;
      }
      .dismiss:hover {
        background: #fee2e2;
      }
      .dismiss:active {
        transform: translateY(1px);
      }
      .dismiss:focus-visible {
        outline: 3px solid #fde68a;
        outline-offset: 2px;
      }
      @media (max-width: 560px) {
        .card {
          flex-wrap: wrap;
          padding: 12px 13px;
          gap: 10px;
        }
        .dismiss {
          flex: 1 1 100%;
          width: 100%;
          padding: 9px 12px;
        }
      }
      @keyframes antifish-slide-in {
        from {
          opacity: 0;
          transform: translateY(-10px) scale(0.98);
        }
        to {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .card {
          animation: none;
        }
        .dismiss {
          transition: none;
        }
      }
    `;

    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(styleText);
      shadow.adoptedStyleSheets = [sheet];
    } catch (_) {
      try {
        const styleEl = document.createElement('style');
        styleEl.textContent = styleText;
        shadow.appendChild(styleEl);
      } catch (_) {
        // Styling failed; the banner remains readable with default styles.
      }
    }

    const card = document.createElement('div');
    card.className = 'card';
    card.setAttribute('role', 'alert');
    card.setAttribute('lang', uiLocale());

    const icon = document.createElement('div');
    icon.className = 'icon';

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '26');
    svg.setAttribute('height', '26');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');

    const triangle = document.createElementNS(SVG_NS, 'path');
    triangle.setAttribute(
      'd',
      'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z'
    );
    const exclamationLine = document.createElementNS(SVG_NS, 'line');
    exclamationLine.setAttribute('x1', '12');
    exclamationLine.setAttribute('y1', '9');
    exclamationLine.setAttribute('x2', '12');
    exclamationLine.setAttribute('y2', '13');
    const exclamationDot = document.createElementNS(SVG_NS, 'line');
    exclamationDot.setAttribute('x1', '12');
    exclamationDot.setAttribute('y1', '17');
    exclamationDot.setAttribute('x2', '12.01');
    exclamationDot.setAttribute('y2', '17');
    svg.append(triangle, exclamationLine, exclamationDot);
    icon.appendChild(svg);

    const content = document.createElement('div');
    content.className = 'content';

    const message = document.createElement('p');
    message.className = 'message';
    message.textContent = I18n.t('contentWarning');

    const hostLine = document.createElement('p');
    hostLine.className = 'host';
    const hostLabel = document.createElement('span');
    hostLabel.className = 'host-label';
    hostLabel.textContent = I18n.t('contentDomainLabel');
    const hostCode = document.createElement('code');
    hostCode.className = 'host-code';
    hostCode.textContent = location.hostname;
    hostLine.append(hostLabel, hostCode);

    content.append(message, hostLine);

    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'dismiss';
    dismiss.textContent = I18n.t('contentGotIt');
    dismiss.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      dismissBanner();
    });

    card.append(icon, content, dismiss);
    shadow.appendChild(card);

    shadow.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.bannerVisible) {
        event.preventDefault();
        event.stopPropagation();
        dismissBanner();
      }
    });

    parent.appendChild(host);
    bannerHost = host;
    return true;
  }

  function applyDomains(raw) {
    const wasLoaded = state.loaded;
    const wasTrusted = wasLoaded ? state.trusted : null;
    state.trustedDomains = Domains.resolveEffectiveDomains(raw);
    state.trusted = Domains.isTrustedHost(location.hostname, state.trustedDomains);
    state.loaded = true;

    if (state.trusted) {
      state.dismissed = false;
      hideBanner();
    } else if (wasTrusted === true) {
      // Domain was removed from the trusted list: arm the warning again.
      state.dismissed = false;
    }

    if (!wasLoaded || wasTrusted !== state.trusted) notifyIcon();
  }

  function ensureLoaded() {
    if (state.loaded) return Promise.resolve();
    if (!loadPromise) {
      loadPromise = new Promise((resolve) => {
        let finished = false;
        const finish = (raw) => {
          if (finished) return;
          finished = true;
          applyDomains(raw);
          resolve();
        };
        try {
          chrome.storage.sync.get({ trustedDomains: [] }, (items) => {
            if (chrome.runtime.lastError) {
              finish([]);
              return;
            }
            finish(items && items.trustedDomains);
          });
        } catch (_) {
          finish([]);
        }
      });
    }
    return loadPromise;
  }

  function classifyField(input) {
    if (!input || input.tagName !== 'INPUT') return null;

    const type = (input.type || 'text').toLowerCase();
    if (type === 'hidden') return null;

    const autocomplete = (input.getAttribute('autocomplete') || '').toLowerCase();
    const tokens = autocomplete.split(/\s+/).filter(Boolean);
    const strongAutocomplete = tokens.some((token) => STRONG_AUTOCOMPLETE.has(token));

    if (type === 'password' || strongAutocomplete) {
      return { kind: 'strong', isPassword: type === 'password' };
    }

    if (!WEAK_TYPES.has(type)) return null;

    const marker = [input.name || '', input.id || '', autocomplete].join(' ').toLowerCase();
    if (WEAK_KEYWORDS.some((keyword) => marker.includes(keyword))) {
      return { kind: 'weak', isPassword: false };
    }
    return null;
  }

  function hasPasswordContext(input) {
    const form = input.form || null;
    if (form && form.querySelector('input[type="password"]')) return true;

    const root = typeof input.getRootNode === 'function' ? input.getRootNode() : null;
    if (root && root !== document && typeof root.querySelector === 'function') {
      if (root.querySelector('input[type="password"]')) return true;
    }

    return !!document.querySelector('input[type="password"]');
  }

  function getDeepActiveElement() {
    let active = document.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active;
  }

  function evaluateField(input, trigger) {
    if (!input || input.tagName !== 'INPUT') return;

    const info = classifyField(input);
    if (!info) return;

    if (!state.loaded) {
      ensureLoaded().then(() => evaluateField(input, trigger));
      return;
    }
    if (state.trusted) return;
    if (state.paused) return;

    if (info.isPassword) {
      if (trigger === 'focusin') {
        state.dismissed = false;
      } else if (trigger === 'mutation' && input === getDeepActiveElement()) {
        state.dismissed = false;
      }
    }

    if (state.dismissed) return;

    if (info.kind === 'strong' || hasPasswordContext(input)) {
      showBanner();
    }
  }

  function findInputFromEvent(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
    for (const node of path) {
      if (node && node.nodeType === 1 && node.tagName === 'INPUT') return node;
    }
    return null;
  }

  function onFocusIn(event) {
    const input = findInputFromEvent(event);
    if (input) evaluateField(input, 'focusin');
  }

  function onInput(event) {
    const input = findInputFromEvent(event);
    if (input) evaluateField(input, 'input');
  }

  function scheduleActiveCheck() {
    if (mutationCheckScheduled) return;
    mutationCheckScheduled = true;
    Promise.resolve().then(() => {
      mutationCheckScheduled = false;
      if (!state.loaded || state.trusted) return;
      const active = getDeepActiveElement();
      if (active && active.tagName === 'INPUT') {
        evaluateField(active, 'mutation');
      }
    });
  }

  function startObserver() {
    const target = document.documentElement;
    if (!target || typeof MutationObserver !== 'function') return;

    const observer = new MutationObserver((mutations) => {
      if (!state.loaded || state.trusted) return;
      for (const mutation of mutations) {
        if (mutation.type === 'attributes') {
          scheduleActiveCheck();
          return;
        }
        if (mutation.addedNodes && mutation.addedNodes.length > 0) {
          scheduleActiveCheck();
          return;
        }
      }
    });

    observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['type', 'autocomplete', 'name', 'id'],
    });
  }

  function buildStatus() {
    return {
      ok: true,
      hostname: location.hostname,
      trusted: !!state.trusted,
      warningVisible: !!state.bannerVisible,
      paused: !!state.paused,
      pausedUntil: typeof state.pausedUntil === 'number' ? state.pausedUntil : null,
    };
  }

  function init() {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    if (!location.hostname) return;

    loadPause().then(() => {
      refreshPause();
      schedulePauseTimer();
    });

    ensureLoaded();
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('input', onInput, true);
    startObserver();

    try {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'sync') return;
        if (!Object.prototype.hasOwnProperty.call(changes, 'trustedDomains')) return;
        const change = changes.trustedDomains;
        applyDomains(change ? change.newValue : []);
      });
    } catch (_) {
      // Storage events unavailable; the initial list still works.
    }

    try {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if (!Object.prototype.hasOwnProperty.call(changes, 'protectionPausedUntil')) return;
        const change = changes.protectionPausedUntil;
        if (change && typeof change.newValue === 'number') {
          state.pausedUntil = change.newValue;
        } else {
          state.pausedUntil = null;
        }
        refreshPause();
        schedulePauseTimer();
      });
    } catch (_) {
      // Storage events unavailable; the initial pause still works.
    }

    try {
      chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
        if (!message || message.type !== 'antifish:status') return undefined;
        if (state.loaded) {
          sendResponse(buildStatus());
          return undefined;
        }
        ensureLoaded().then(() => sendResponse(buildStatus()));
        return true;
      });
    } catch (_) {
      // Messaging unavailable; detection still works.
    }
  }

  init();
})();
