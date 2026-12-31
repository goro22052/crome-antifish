(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.AntifishI18n = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * Translate a message key using the browser's extension i18n support.
   * chrome.i18n.getMessage performs $1/$2 placeholder substitution when
   * given an array of replacement values.
   * Falls back to the key itself when i18n is unavailable (e.g. Node).
   */
  function t(key, substitutions) {
    try {
      const message = chrome.i18n.getMessage(key, substitutions);
      if (typeof message === 'string' && message) return message;
    } catch (_) {
      // chrome.i18n unavailable (Node, tests).
    }
    return key;
  }

  /**
   * Current UI locale code (e.g. "uk", "en"), for lang attributes etc.
   */
  function locale() {
    try {
      if (chrome.i18n && typeof chrome.i18n.getUILanguage === 'function') {
        const value = chrome.i18n.getUILanguage();
        if (typeof value === 'string' && value) return value;
      }
    } catch (_) {
      // ignore
    }
    return 'uk';
  }

  /**
   * Replace text nodes that consist solely of a __MSG_key__ token with the
   * translated message. Used for HTML files, where Chrome does not perform
   * __MSG substitution.
   */
  function localize(root) {
    if (typeof document === 'undefined' || !document.createTreeWalker) return;
    const walker = document.createTreeWalker(root || document, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const match = /^\s*__MSG_([A-Za-z0-9_]+)__\s*$/.exec(node.nodeValue || '');
      if (match) {
        const message = t(match[1]);
        if (typeof message === 'string' && message) {
          node.nodeValue = message;
        }
      }
    }
  }

  return {
    t: t,
    locale: locale,
    localize: localize,
  };
});
