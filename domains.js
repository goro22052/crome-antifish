(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.AntifishDomains = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * Normalize user input or a stored value to a bare lowercase ASCII hostname.
   * Accepts things like " Example.com ", "https://example.com/login",
   * "*.example.com", "example.com:8443" -> "example.com".
   * Returns null for anything that is not a usable domain name (IP addresses,
   * single-label hosts, URLs with credentials, garbage, etc.).
   */
  function normalizeDomain(value) {
    if (typeof value !== 'string') return null;

    let raw = value.trim().toLowerCase();
    if (!raw) return null;

    // Tolerate wildcard notation users often copy from DNS/UIs.
    raw = raw.replace(/:\/\/\*\./g, '://');
    raw = raw.replace(/^\*\./, '');
    raw = raw.replace(/^\.+/, '');
    if (!raw) return null;

    let url;
    try {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
        url = new URL(raw);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      } else if (raw.startsWith('//')) {
        url = new URL('http:' + raw);
      } else {
        url = new URL('http://' + raw);
      }
    } catch (_) {
      return null;
    }

    // Reject "user@example.com" and other URLs with credentials.
    if (url.username || url.password) return null;

    let host = url.hostname;
    if (!host) return null;

    // URL keeps IPv6 brackets; ports are already stripped by hostname.
    if (host.startsWith('[') || host.includes(':')) return null;

    if (host.endsWith('.')) host = host.slice(0, -1);
    if (!host || host.length > 253 || host.includes('..')) return null;
    if (!host.includes('.')) return null;

    const labels = host.split('.');
    if (labels.length < 2) return null;

    for (const label of labels) {
      if (!label || label.length > 63) return null;
      if (!/^[a-z0-9-]+$/.test(label)) return null;
      if (label.startsWith('-') || label.endsWith('-')) return null;
    }

    const tld = labels[labels.length - 1];
    // Requires a real TLD: at least two characters and not purely numeric
    // (the numeric case also rejects IPv4 literals such as 127.0.0.1).
    if (tld.length < 2 || /^[0-9]+$/.test(tld)) return null;

    return host;
  }

  /**
   * Sanitize an arbitrary stored value into a deduplicated array of domains.
   */
  function normalizeDomains(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const result = [];
    for (const item of list) {
      const normalized = normalizeDomain(item);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
      }
    }
    return result;
  }

  /**
   * Corporate domains trusted by default when the user has not added any
   * domains of their own (empty or missing stored list).
   */
  const DEFAULT_TRUSTED_DOMAINS = Object.freeze(['eridon.ua', 'eridon.com.ua']);

  /**
   * Effective trusted list: normalized user entries when present, otherwise
   * the built-in corporate defaults.
   */
  function resolveEffectiveDomains(list) {
    const normalized = normalizeDomains(list);
    if (normalized.length > 0) return normalized;
    return DEFAULT_TRUSTED_DOMAINS.slice();
  }

  /**
   * Add a hostname to the stored list, preserving defaults when the list
   * is empty. The hostname is normalized; invalid values leave the list
   * unchanged.
   */
  function addTrustedDomain(list, hostname) {
    const normalizedHost = normalizeDomain(typeof hostname === 'string' ? hostname : '');
    if (!normalizedHost) return normalizeDomains(list);

    const base = normalizeDomains(list);
    const current = base.length > 0 ? base : DEFAULT_TRUSTED_DOMAINS.slice();
    if (current.includes(normalizedHost)) return current;
    return [...current, normalizedHost];
  }

  /**
   * A trusted entry covers itself and all of its subdomains.
   * "example.com" trusts "example.com" and "login.example.com",
   * but not "notexample.com" or "example.com.evil.test".
   */
  function isTrustedHost(hostname, trustedDomains) {
    const host = normalizeDomain(typeof hostname === 'string' ? hostname : '');
    if (!host) return false;
    if (!Array.isArray(trustedDomains)) return false;

    for (const raw of trustedDomains) {
      const entry = normalizeDomain(raw);
      if (!entry) continue;
      if (host === entry || host.endsWith('.' + entry)) return true;
    }
    return false;
  }

  return {
    DEFAULT_TRUSTED_DOMAINS,
    normalizeDomain,
    normalizeDomains,
    resolveEffectiveDomains,
    isTrustedHost,
    addTrustedDomain,
  };
});
