'use strict';

/**
 * Colors the toolbar icon for every tab according to the trust state of the
 * top frame's domain: green for a trusted domain (or its subdomain), red for
 * any other web host, and neutral for pages the content script does not check.
 * Purely a visual hint: the tab map lives only in memory and is rebuilt from
 * content-script messages.
 *
 * Icon files are listed relative to the extension root and resolved with
 * chrome.runtime.getURL(): action.setIcon resolves bare relative paths against
 * the service worker's own folder (background/), which fails to load the icon.
 *
 * Translate an i18n key. The service worker is a single file, so it calls
 * chrome.i18n directly instead of loading common/i18n.js.
 */
function t(key) {
  try {
    const message = chrome.i18n.getMessage(key);
    if (typeof message === 'string' && message) return message;
  } catch (_) {
    // ignore
  }
  return key;
}

const ICON_STATES = {
  trusted: {
    title: t('iconTrustedTitle'),
    files: {
      16: 'icons/trusted/icon16.png',
      32: 'icons/trusted/icon32.png',
      48: 'icons/trusted/icon48.png',
    },
  },
  untrusted: {
    title: t('iconUntrustedTitle'),
    files: {
      16: 'icons/untrusted/icon16.png',
      32: 'icons/untrusted/icon32.png',
      48: 'icons/untrusted/icon48.png',
    },
  },
  neutral: {
    title: t('iconNeutralTitle'),
    files: {
      16: 'icons/neutral/icon16.png',
      32: 'icons/neutral/icon32.png',
      48: 'icons/neutral/icon48.png',
    },
  },
  paused: {
    title: t('iconPausedTitle'),
    files: {
      16: 'icons/paused/icon16.png',
      32: 'icons/paused/icon32.png',
      48: 'icons/paused/icon48.png',
    },
  },
};

for (const state of Object.values(ICON_STATES)) {
  state.paths = {};
  for (const [size, file] of Object.entries(state.files)) {
    state.paths[size] = chrome.runtime.getURL(file);
  }
}

const tabStates = new Map();

function reportActionError(action) {
  const error = chrome.runtime.lastError;
  if (error && error.message) {
    console.warn(`[antifish] action.${action} failed: ${error.message}`);
  }
}

function applyIcon(tabId, stateName) {
  if (typeof tabId !== 'number') return;
  const known = Object.prototype.hasOwnProperty.call(ICON_STATES, stateName);
  const name = known ? stateName : 'neutral';
  const state = ICON_STATES[name];

  if (name === 'neutral') tabStates.delete(tabId);
  else tabStates.set(tabId, name);

  try {
    chrome.action.setIcon({ tabId, path: state.paths }, () =>
      reportActionError('setIcon')
    );
    chrome.action.setBadgeText({ tabId, text: '' }, () =>
      reportActionError('setBadgeText')
    );
    chrome.action.setTitle({ tabId, title: state.title }, () =>
      reportActionError('setTitle')
    );
  } catch (_) {
    // Tab may already be gone.
  }
}

function refreshFromTopFrame(tabId) {
  try {
    chrome.tabs.sendMessage(
      tabId,
      { type: 'antifish:status' },
      { frameId: 0 },
      (response) => {
        if (chrome.runtime.lastError || !response || !response.ok) {
          applyIcon(tabId, 'neutral');
          return;
        }
        const paused = !!(response && typeof response.paused === 'boolean' && response.paused);
        const name = paused ? 'paused' : (response.trusted ? 'trusted' : 'untrusted');
        applyIcon(tabId, name);
      }
    );
  } catch (_) {
    applyIcon(tabId, 'neutral');
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'antifish:icon') return undefined;
  if (!sender || !sender.tab || typeof sender.tab.id !== 'number') return undefined;

  const tabId = sender.tab.id;
  const frameId = typeof sender.frameId === 'number' ? sender.frameId : 0;
  if (frameId === 0 && typeof message.trusted === 'boolean') {
    const paused = typeof message.paused === 'boolean' && message.paused;
    applyIcon(tabId, paused ? 'paused' : (message.trusted ? 'trusted' : 'untrusted'));
  }
  sendResponse({ ok: true });
  return undefined;
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    // Never carry a previous page's color over to a page that has not loaded yet.
    applyIcon(tabId, 'neutral');
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  refreshFromTopFrame(tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  tabStates.delete(tabId);
});
