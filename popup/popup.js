'use strict';

(function () {
  const cardEl = document.getElementById('status-card');
  const hostnameEl = document.getElementById('hostname');
  const statusTextEl = document.getElementById('status-text');
  const detailEl = document.getElementById('detail');
  const openOptionsButton = document.getElementById('open-options');

  function render(state, hostname, warningVisible) {
    cardEl.dataset.state = state;
    detailEl.hidden = true;
    detailEl.textContent = '';

    if (state === 'trusted') {
      hostnameEl.textContent = hostname || '—';
      statusTextEl.textContent = 'Довірений домен';
      detailEl.textContent =
        'Цей сайт входить до списку корпоративних доменів. Попередження під час введення облікових даних не показується.';
      detailEl.hidden = false;
      return;
    }

    if (state === 'untrusted') {
      hostnameEl.textContent = hostname || '—';
      statusTextEl.textContent = 'Недовірений домен';
      detailEl.textContent = warningVisible
        ? 'Банер попередження зараз показано на сторінці.'
        : 'Під час введення логіна або пароля на цьому сайті з’явиться попередження про можливий фішинг.';
      detailEl.hidden = false;
      return;
    }

    if (state === 'not-inspectable') {
      hostnameEl.textContent = '—';
      statusTextEl.textContent = 'Сторінка не перевіряється';
      detailEl.textContent =
        'Розширення перевіряє лише звичайні веб-сторінки (http/https). Службові сторінки браузера та сторінки інших розширень не аналізуються.';
      detailEl.hidden = false;
      return;
    }

    hostnameEl.textContent = hostname || '…';
    statusTextEl.textContent = 'Перевірка…';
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
                !!response.warningVisible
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

  render('loading');
  queryStatus();
})();
