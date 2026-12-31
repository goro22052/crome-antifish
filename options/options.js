'use strict';

(function () {
  const Domains = globalThis.AntifishDomains;
  if (!Domains) return;

  const { normalizeDomain, normalizeDomains } = Domains;

  const form = document.getElementById('add-form');
  const input = document.getElementById('domain-input');
  const messageEl = document.getElementById('form-message');
  const listEl = document.getElementById('domain-list');
  const emptyStateEl = document.getElementById('empty-state');
  const countEl = document.getElementById('count-label');

  let domains = [];
  let messageTimer = null;

  function clearMessage() {
    if (messageTimer) {
      clearTimeout(messageTimer);
      messageTimer = null;
    }
    messageEl.hidden = true;
    messageEl.textContent = '';
    delete messageEl.dataset.kind;
  }

  function showMessage(text, kind) {
    clearMessage();
    messageEl.textContent = text;
    messageEl.dataset.kind = kind;
    messageEl.hidden = false;
    if (kind === 'success') {
      messageTimer = setTimeout(() => {
        clearMessage();
      }, 4000);
    }
  }

  function render() {
    listEl.textContent = '';
    countEl.textContent = `У списку: ${domains.length}`;
    emptyStateEl.hidden = domains.length > 0;

    for (const domain of domains) {
      const item = document.createElement('li');
      item.className = 'domain-item';

      const name = document.createElement('span');
      name.className = 'domain-name';
      name.textContent = domain;

      const removeButton = document.createElement('button');
      removeButton.type = 'button';
      removeButton.className = 'btn btn-remove';
      removeButton.textContent = 'Видалити';
      removeButton.setAttribute('aria-label', `Видалити домен ${domain}`);
      removeButton.addEventListener('click', () => removeDomain(domain));

      item.append(name, removeButton);
      listEl.appendChild(item);
    }
  }

  function persist(nextDomains, options) {
    const { successMessage, onSuccess } = options || {};
    try {
      chrome.storage.sync.set({ trustedDomains: nextDomains }, () => {
        if (chrome.runtime.lastError) {
          showMessage(
            `Не вдалося зберегти зміни: ${chrome.runtime.lastError.message}`,
            'error'
          );
          return;
        }
        domains = nextDomains.slice();
        render();
        if (typeof onSuccess === 'function') onSuccess();
        if (successMessage) showMessage(successMessage, 'success');
      });
    } catch (error) {
      showMessage(`Не вдалося зберегти зміни: ${error.message}`, 'error');
    }
  }

  function addDomain(rawValue) {
    const value = rawValue.trim();
    if (!value) {
      showMessage('Введіть домен, наприклад example.com.', 'error');
      input.focus();
      return;
    }

    const normalized = normalizeDomain(value);
    if (!normalized) {
      showMessage(
        'Некоректний домен. Вкажіть доменне ім’я на зразок example.com. IP-адреси та однослівні імена не підтримуються.',
        'error'
      );
      input.focus();
      input.select();
      return;
    }

    if (domains.includes(normalized)) {
      showMessage(`Домен ${normalized} уже є у списку.`, 'info');
      input.focus();
      input.select();
      return;
    }

    const nextDomains = [...domains, normalized];
    persist(nextDomains, {
      successMessage: `Домен ${normalized} додано. Його піддомени також вважаються довіреними.`,
      onSuccess: () => {
        input.value = '';
        input.focus();
      },
    });
  }

  function removeDomain(domain) {
    const nextDomains = domains.filter((item) => item !== domain);
    persist(nextDomains, {
      successMessage: `Домен ${domain} видалено. Попередження на ньому знову ввімкнено.`,
      onSuccess: () => {
        input.focus();
      },
    });
  }

  function loadDomains() {
    try {
      chrome.storage.sync.get({ trustedDomains: [] }, (items) => {
        if (chrome.runtime.lastError) {
          domains = [];
          render();
          showMessage(
            `Не вдалося завантажити список доменів: ${chrome.runtime.lastError.message}`,
            'error'
          );
          return;
        }
        domains = normalizeDomains(items && items.trustedDomains);
        render();
      });
    } catch (error) {
      domains = [];
      render();
      showMessage(`Не вдалося завантажити список доменів: ${error.message}`, 'error');
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    addDomain(input.value);
  });

  input.addEventListener('input', () => {
    if (messageEl.dataset.kind === 'error') clearMessage();
  });

  try {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync') return;
      if (!Object.prototype.hasOwnProperty.call(changes, 'trustedDomains')) return;
      const change = changes.trustedDomains;
      domains = normalizeDomains(change ? change.newValue : []);
      render();
    });
  } catch (_) {
    // Storage events unavailable; the page still loads the current list.
  }

  loadDomains();
})();
