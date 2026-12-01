/* FOREVYE ID bridge — app-scoped PKCE login.
 * Uses the existing Identity Worker only; never intercepts or rewrites application requests.
 * The token returned to each app is isolated to that app and is not an ID master-session token.
 */
(function (window, document) {
  'use strict';
  if (window.FOREVYE_ID) return;

  var script = document.currentScript;
  var appId = (script && script.getAttribute('data-app-id') || '').trim();
  var productApp = (script && script.getAttribute('data-product-app') || appId).trim();
  if (!/^[a-z0-9-]{2,40}$/.test(appId) || !/^[a-z0-9-]{2,40}$/.test(productApp)) return;

  var API_BASE = 'https://mikroklimakontrolmerkezi.forevye.workers.dev';
  var ID_SITE_URL = 'https://mhaforevye.github.io/forevye-id/';
  var TOKEN_KEY = 'forevye.id.' + appId + '.tokens';
  var USER_KEY = 'forevye.id.' + appId + '.user';
  var PENDING_KEY = 'forevye.id.' + appId + '.pkce';
  var EVENT_NAME = 'forevye-id:change';
  var ACCESS_REFRESH_AFTER = 24 * 60 * 1000; // Worker access token lifetime: 30 minutes.
  var state = { status: 'loading', user: null, error: '' };
  var listeners = [];
  var readyResolve;
  var ready = new Promise(function (resolve) { readyResolve = resolve; });

  function safeRead(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; }
  }
  function safeWrite(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { return false; }
  }
  function safeRemove(key) { try { localStorage.removeItem(key); } catch (_) {} }
  function tokens() { return safeRead(TOKEN_KEY) || null; }
  function storedUser() { return safeRead(USER_KEY) || null; }
  function publish(status, user, error) {
    state.status = status;
    state.user = user || null;
    state.error = error || '';
    var detail = { status: state.status, user: state.user, error: state.error, app: appId };
    try { window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: detail })); } catch (_) {}
    listeners.slice().forEach(function (fn) { try { fn(detail); } catch (_) {} });
    render();
  }
  function base64url(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function randomString(size) {
    var data = new Uint8Array(size);
    crypto.getRandomValues(data);
    return base64url(data);
  }
  async function pkceChallenge(verifier) {
    var digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return base64url(new Uint8Array(digest));
  }
  function callbackUrl() {
    // Use the bridge script's deployed directory, not the current route. This
    // also handles GitHub Pages opened without a trailing slash or from index.html.
    var base = new URL('.', script && script.src ? script.src : window.location.href);
    var suffix = (script && script.getAttribute('data-callback-suffix') || '').replace(/^\/+|\/+$/g, '');
    if (suffix) base.pathname = base.pathname.replace(/\/+$/, '') + '/' + suffix + '/';
    base.search = '';
    base.hash = '';
    return base.origin + base.pathname;
  }
  async function post(path, body) {
    var response;
    try {
      response = await fetch(API_BASE + path, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        cache: 'no-store',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
      });
    } catch (error) {
      var networkError = new Error('FOREVYE ID sunucusuna ulaşılamadı. İnternet ve CORS bağlantısını kontrol edip yeniden deneyin.');
      networkError.cause = error;
      throw networkError;
    }
    var data = null;
    try { data = await response.json(); } catch (_) {}
    if (!response.ok) {
      var message = data && (data.message || data.error) || ('Kimlik sunucusu HTTP ' + response.status);
      var apiError = new Error(message);
      apiError.status = response.status;
      apiError.code = data && data.code || 'HTTP_' + response.status;
      throw apiError;
    }
    return data || {};
  }
  function cleanCallbackUrl() {
    try {
      var url = new URL(window.location.href);
      url.searchParams.delete('code');
      url.searchParams.delete('state');
      window.history.replaceState({}, document.title, url.pathname + (url.searchParams.toString() ? '?' + url.searchParams.toString() : '') + url.hash);
    } catch (_) {}
  }
  async function exchangeCallback() {
    var url = new URL(window.location.href);
    var code = url.searchParams.get('code');
    if (!code) return false;
    var returnedState = url.searchParams.get('state') || '';
    var pending = null;
    try { pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) || 'null'); } catch (_) {}
    if (!pending || !pending.verifier || !pending.state || returnedState !== pending.state) {
      cleanCallbackUrl();
      safeRemove(PENDING_KEY);
      throw new Error('FOREVYE ID dönüş doğrulaması başarısız. Güvenlik nedeniyle bağlantı tamamlanmadı; yeniden bağlanın.');
    }
    var data = await post('/identity/token/exchange', {
      code: code,
      verifier: pending.verifier,
      app: appId,
      redirect: pending.redirect
    });
    if (!data.user || !data.user.userId || !data.accessToken || !data.refreshToken) {
      throw new Error('Kimlik sunucusu eksik oturum bilgisi döndürdü.');
    }
    cleanCallbackUrl();
    if (!safeWrite(TOKEN_KEY, { accessToken: data.accessToken, refreshToken: data.refreshToken, savedAt: Date.now() }) || !safeWrite(USER_KEY, data.user)) {
      safeRemove(TOKEN_KEY); safeRemove(USER_KEY);
      throw new Error('Kimlik oturumu bu tarayıcıda güvenli biçimde saklanamadı. Depolama iznini kontrol edip yeniden deneyin.');
    }
    try { sessionStorage.removeItem(PENDING_KEY); } catch (_) {}
    publish('connected', data.user, '');
    return true;
  }
  async function connect() {
    if (!window.isSecureContext || !window.crypto || !window.crypto.subtle) {
      throw new Error('Güvenli HTTPS bağlantısı ve Web Crypto desteği gerekiyor.');
    }
    var verifier = randomString(32);
    var challenge = await pkceChallenge(verifier);
    var stateValue = randomString(18);
    var redirect = callbackUrl();
    try {
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({ verifier: verifier, state: stateValue, redirect: redirect, createdAt: Date.now() }));
    } catch (_) {
      throw new Error('Güvenli giriş bilgisi bu sekmede saklanamadı. Tarayıcı gizlilik ayarlarını kontrol edin.');
    }
    var query = new URLSearchParams({ app: appId, redirect: redirect, state: stateValue, challenge: challenge });
    window.location.assign(ID_SITE_URL + '#/baglan?' + query.toString());
  }
  async function refresh(force) {
    var current = tokens();
    if (!current || !current.refreshToken) return null;
    if (!force && current.savedAt && Date.now() - current.savedAt < ACCESS_REFRESH_AFTER) return current.accessToken;
    try {
      var next = await post('/identity/app/refresh', { refreshToken: current.refreshToken });
      if (!next.accessToken || !next.refreshToken) throw new Error('Oturum yenileme yanıtı eksik.');
      safeWrite(TOKEN_KEY, { accessToken: next.accessToken, refreshToken: next.refreshToken, savedAt: Date.now() });
      return next.accessToken;
    } catch (error) {
      if (error.status === 400 || error.status === 401 || error.status === 403) {
        safeRemove(TOKEN_KEY); safeRemove(USER_KEY); publish('disconnected', null, '');
        return null;
      }
      throw error;
    }
  }
  async function getAccessToken(forceRefresh) {
    var current = tokens();
    if (!current || !current.accessToken) return null;
    var access = await refresh(!!forceRefresh);
    return access || null;
  }
  async function disconnect() {
    var current = tokens();
    try { if (current && current.refreshToken) await post('/identity/app/revoke', { refreshToken: current.refreshToken }); }
    finally {
      safeRemove(TOKEN_KEY); safeRemove(USER_KEY); safeRemove(PENDING_KEY);
      publish('disconnected', null, '');
    }
  }
  async function authorizedFetch(url, options) {
    var accessToken = await getAccessToken(false);
    if (!accessToken) throw new Error('Bu işlem için önce FOREVYE ID hesabını bağlayın.');
    var init = Object.assign({}, options || {});
    var headers = new Headers(init.headers || {});
    headers.set('Authorization', 'Bearer ' + accessToken);
    init.headers = headers;
    return fetch(url, init);
  }
  async function appPost(path, body, retry) {
    var accessToken = await getAccessToken(false);
    if (!accessToken) throw new Error('Bu işlem için önce FOREVYE ID hesabını bağlayın.');
    var response = await fetch(API_BASE + path, {
      method: 'POST', mode: 'cors', credentials: 'omit', cache: 'no-store',
      headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + accessToken },
      body: JSON.stringify(body || {})
    });
    var data = await response.json().catch(function () { return {}; });
    if (response.status === 401 && retry !== false) {
      await refresh(true);
      return appPost(path, body, false);
    }
    if (!response.ok) {
      var error = new Error(data.message || data.err || data.error && data.error.message || ('Abonelik sunucusu HTTP ' + response.status));
      error.status = response.status; error.code = data.code || '';
      throw error;
    }
    return data;
  }
  var subscriptionCache = { at: 0, rows: [], products: [] };
  function appSubscriptionPath(action) {
    return '/api/app/id/subscriptions/' + encodeURIComponent(appId) + '/' + action;
  }
  async function subscriptionCatalog(force) {
    if (!force && subscriptionCache.at && Date.now() - subscriptionCache.at < 60000 && subscriptionCache.products.length) {
      return subscriptionCache.products.slice();
    }
    var data = await appPost(appSubscriptionPath('catalog'), {});
    subscriptionCache.products = (data.products || []).filter(function (p) { return p.app === productApp; });
    subscriptionCache.at = Date.now();
    return subscriptionCache.products.slice();
  }
  async function subscriptionState(force) {
    if (!force && subscriptionCache.at && Date.now() - subscriptionCache.at < 30000) return subscriptionCache.rows.slice();
    var data = await appPost(appSubscriptionPath('state'), {});
    subscriptionCache.rows = (data.subscriptions || []).filter(function (row) { return row.app === productApp; });
    subscriptionCache.at = Date.now();
    try { window.dispatchEvent(new CustomEvent('forevye-subscriptions:change', { detail: { app: appId, rows: subscriptionCache.rows.slice() } })); } catch (_) {}
    return subscriptionCache.rows.slice();
  }
  function has(tier) {
    var rank = { free: 0, plus: 1, pro: 1, premium: 2, unl: 3, unlimited: 3 };
    var wanted = rank[String(tier || 'free').toLowerCase()] || 0;
    if (!wanted) return true;
    var nowSec = Math.floor(Date.now() / 1000);
    return subscriptionCache.rows.some(function (row) {
      var current = rank[String(row.tier || '').toLowerCase()] || 0;
      return row.active === true && Number(row.expires_at) > nowSec && current >= wanted;
    });
  }
  async function purchaseSubscription(productId, periods, idem) {
    idem = idem || ('app_' + appId.replace(/[^a-z0-9]/g, '') + '_' + randomString(18));
    var result = await appPost(appSubscriptionPath('purchase'), { product_id: productId, periods: periods || 1, idem: idem });
    subscriptionCache.at = 0;
    await subscriptionState(true);
    return result;
  }
  function subscribe(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function () { listeners = listeners.filter(function (x) { return x !== fn; }); };
  }

  var host = null, shadow = null, panelOpen = false, placementObserver = null;
  var triggerSelector = (script && script.getAttribute('data-trigger-selector') || '').trim();
  function visible(el) {
    if (!el || !el.getClientRects || !el.getClientRects().length) return false;
    var cs = window.getComputedStyle ? window.getComputedStyle(el) : null;
    return !cs || (cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0');
  }
  function findTrigger() {
    if (!triggerSelector) return null;
    var selectors = triggerSelector.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    for (var i = 0; i < selectors.length; i++) {
      try {
        var nodes = document.querySelectorAll(selectors[i]);
        for (var j = 0; j < nodes.length; j++) if (visible(nodes[j])) return nodes[j];
      } catch (_) {}
    }
    return null;
  }
  function placeLauncher() {
    if (!host || window.top !== window) return false;
    var target = findTrigger();
    if (!target) return false;
    if (host.parentNode !== target.parentNode || host.previousElementSibling !== target) target.insertAdjacentElement('afterend', host);
    host.classList.remove('floating');
    host.style.display = '';
    if (placementObserver) { placementObserver.disconnect(); placementObserver = null; }
    return true;
  }
  function fallbackPlacement() {
    if (!host || placeLauncher()) return;
    host.classList.add('floating');
    host.style.display = '';
  }
  function setPanelOpen(next) {
    panelOpen = !!next;
    render();
    try { window.dispatchEvent(new CustomEvent(panelOpen ? 'forevye-id:panel-open' : 'forevye-id:panel-close', { detail: { app: appId } })); } catch (_) {}
    if (panelOpen) window.requestAnimationFrame(positionPanel);
  }
  function positionPanel() {
    if (!shadow || !panelOpen) return;
    var launcher = shadow.querySelector('.launcher');
    var panel = shadow.querySelector('.panel');
    if (!launcher || !panel) return;
    var rect = launcher.getBoundingClientRect();
    var width = Math.max(260, Math.min(410, window.innerWidth - 24));
    var maxHeight = Math.min(Math.round(window.innerHeight * 0.78), 720);
    var left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    var top = rect.bottom + 8;
    if (top + maxHeight > window.innerHeight - 12) top = Math.max(12, rect.top - maxHeight - 8);
    panel.style.width = width + 'px';
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel.style.maxHeight = maxHeight + 'px';
  }
  function mount() {
    // The QR placer is embedded by MikroQR; keep its ID client/API available but
    // render only one launcher in the top-level app.
    if (host || !document.body || window.top !== window) return;
    host = document.createElement('span');
    host.id = 'forevye-id-bridge';
    host.setAttribute('aria-live', 'polite');
    host.style.display = 'none';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host{all:initial;position:relative;display:inline-flex;vertical-align:middle;z-index:2147483000;margin-inline-start:10px;color:#f5f7fb;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;font-size:13px;line-height:1.4}
        :host(.floating){position:fixed;top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));margin:0}
        *{box-sizing:border-box}button{font:inherit;cursor:pointer;border:0}
        .launcher{height:32px;min-width:64px;display:inline-flex;align-items:center;justify-content:center;gap:9px;padding:0 11px;border:1px solid rgba(160,170,185,.28);border-radius:999px;background:rgba(22,27,37,.94);color:#f5f7fb;box-shadow:0 3px 14px rgba(0,0,0,.16);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);font-weight:800;letter-spacing:.025em;font-size:12px;white-space:nowrap}
        .launcher:hover{border-color:rgba(220,190,135,.72);background:rgba(32,37,48,.98)}
        .dot{width:8px;height:8px;flex:0 0 8px;border-radius:50%;background:#f4c44e;box-shadow:0 0 0 3px rgba(244,196,78,.15),0 0 10px rgba(244,196,78,.5)}
        .dot.on{background:#43d18b;box-shadow:0 0 0 3px rgba(67,209,139,.16),0 0 12px rgba(67,209,139,.78)}
        .panel{position:fixed;z-index:2147483001;width:min(410px,calc(100vw - 24px));max-height:78vh;overflow:auto;overscroll-behavior:contain;padding:15px;border:1px solid rgba(255,255,255,.15);border-radius:17px;background:rgba(17,21,30,.985);color:#f5f7fb;box-shadow:0 18px 55px rgba(0,0,0,.4);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}
        .panel[hidden]{display:none!important}.panel-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}.panel-title{font-weight:850;font-size:14px;letter-spacing:.025em}.close{width:28px;height:28px;border-radius:8px;background:rgba(255,255,255,.09);color:#e9edf5;font-size:19px;line-height:1}
        .section-kicker{color:#d9bf8d;font-size:10px;font-weight:850;letter-spacing:.12em;text-transform:uppercase;margin:0 0 8px}
        .muted{color:#aab4c4;font-size:12px}.user{font-weight:750;color:#fff;font-size:14px;overflow-wrap:anywhere}.id{display:block;margin-top:4px;color:#d6c39d;font:11px ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}
        .error{margin:8px 0;color:#ffb6ad;font-size:12px}.actions{display:grid;gap:7px;margin-top:12px}
        .action{width:100%;min-height:35px;padding:8px 11px;border-radius:9px;background:#d4b37d;color:#171717;font-weight:800;text-align:center}
        .action.secondary{background:rgba(255,255,255,.09);color:#edf1f7;font-weight:650}.action.danger{color:#ffb9b4;background:rgba(255,105,97,.12)}
        .pass-divider{height:1px;background:rgba(255,255,255,.12);margin:15px 0 13px}.pass-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px}.pass-heading strong{font-size:12px;letter-spacing:.08em}.pass-heading span{color:#aab4c4;font-size:10px}
        @media(prefers-reduced-motion:no-preference){.panel{animation:pop .14s ease-out}@keyframes pop{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}}
      </style>
      <button class="launcher" type="button" aria-expanded="false" aria-label="F-ID: FOREVYE ID ve PASS"><span>F-ID</span><span class="dot"></span></button>
      <section class="panel" hidden>
        <div class="panel-top"><div class="panel-title">FOREVYE · F-ID</div><button class="close" type="button" aria-label="Kapat">×</button></div>
        <div class="section-kicker">Hesap bağlantısı</div>
        <div class="body"></div><div class="error" role="status"></div><div class="actions"></div>
        <div class="pass-divider"></div>
        <div class="pass-heading"><strong>PASS HİZMETLERİ</strong><span>ID hesabına bağlı</span></div>
        <div class="pass-slot"><div class="muted">PASS bilgileri yükleniyor…</div></div>
      </section>`;
    document.body.appendChild(host);
    shadow.querySelector('.launcher').addEventListener('click', function () { setPanelOpen(!panelOpen); });
    shadow.querySelector('.close').addEventListener('click', function () { setPanelOpen(false); });
    shadow.addEventListener('click', function (event) {
      var action = event.target && event.target.getAttribute && event.target.getAttribute('data-action');
      if (!action) return;
      if (action === 'connect') connect().catch(function (e) { publish('error', state.user, e.message); panelOpen = true; render(); });
      if (action === 'disconnect') disconnect().catch(function (e) { publish('error', state.user, e.message); });
      if (action === 'profile') window.open(ID_SITE_URL + '#/profil', '_blank', 'noopener');
      if (action === 'apps') window.open(ID_SITE_URL + '#/uygulamalar', '_blank', 'noopener');
      if (action === 'copy') {
        var user = state.user || storedUser();
        if (user && user.userId && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(user.userId).then(function () { publish(state.status, user, 'User ID kopyalandı.'); }).catch(function () { publish(state.status, user, 'Kopyalama izni verilemedi.'); });
        }
      }
    });
    placeLauncher();
    if (!placeLauncher() && window.MutationObserver) {
      placementObserver = new MutationObserver(function () { if (placeLauncher()) return; });
      placementObserver.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
      window.setTimeout(fallbackPlacement, 2600);
    } else if (host.style.display === 'none') fallbackPlacement();
    render();
    document.addEventListener('pointerdown', function (event) {
      if (!panelOpen || !host) return;
      var path = event.composedPath ? event.composedPath() : [];
      if (path.indexOf(host) === -1) setPanelOpen(false);
    });
  }
  function render() {
    if (!shadow) return;
    var user = state.user || storedUser();
    var currentTokens = tokens();
    var connected = !!(user && user.userId && currentTokens && currentTokens.accessToken);
    var launcher = shadow.querySelector('.launcher');
    var dot = shadow.querySelector('.dot');
    var panel = shadow.querySelector('.panel');
    launcher.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');
    dot.classList.toggle('on', connected);
    panel.hidden = !panelOpen;
    var body = shadow.querySelector('.body');
    var actions = shadow.querySelector('.actions');
    var error = shadow.querySelector('.error');
    if (state.status === 'loading') {
      body.innerHTML = '<div class="muted">Kimlik bağlantısı kontrol ediliyor…</div>';
      actions.innerHTML = '';
    } else if (connected) {
      body.innerHTML = '<div class="muted">Bağlı FOREVYE hesabı</div><div class="user"></div><code class="id"></code>';
      body.querySelector('.user').textContent = user.username || user.email || 'FOREVYE kullanıcısı';
      body.querySelector('.id').textContent = user.userId;
      actions.innerHTML = '<button class="action" type="button" data-action="apps">Bağlı uygulama izinlerini yönet</button><button class="action secondary" type="button" data-action="copy">Ortak User ID’yi kopyala</button><button class="action danger" type="button" data-action="disconnect">Bu cihazdaki uygulama oturumunu kapat</button>';
    } else {
      body.innerHTML = '<div class="muted">Bu uygulama henüz FOREVYE ID hesabına bağlanmadı. Tek hesabınla güvenli şekilde giriş yap; parolan uygulamaya aktarılmaz.</div>';
      actions.innerHTML = '<button class="action" type="button" data-action="connect">FOREVYE ID ile bağlan</button><button class="action secondary" type="button" data-action="profile">FOREVYE ID hesabını aç</button>';
    }
    error.textContent = state.error || '';
    if (panelOpen) positionPanel();
  }
  var api = {
    appId: appId,
    ready: ready,
    connect: connect,
    disconnect: disconnect,
    refresh: function () { return refresh(true); },
    getUser: function () { return state.user || storedUser(); },
    getUserId: function () { var u = state.user || storedUser(); return u && u.userId || null; },
    isAuthenticated: function () { var t = tokens(), u = state.user || storedUser(); return !!(t && t.accessToken && u && u.userId); },
    getAccessToken: getAccessToken,
    authorizedFetch: authorizedFetch,
    subscribe: subscribe,
    getStatus: function () { return { status: state.status, user: state.user || storedUser(), error: state.error, app: appId }; },
    config: { apiBase: API_BASE, idSiteUrl: ID_SITE_URL, productApp: productApp },
    subscriptionCatalog: subscriptionCatalog,
    subscriptionState: subscriptionState,
    purchaseSubscription: purchaseSubscription,
    has: has,
    getPassSlot: function () { return shadow && shadow.querySelector('.pass-slot'); },
    isPanelOpen: function () { return panelOpen; },
    openPanel: function () { setPanelOpen(true); },
    closePanel: function () { setPanelOpen(false); }
  };
  window.FOREVYE_ID = api;

  async function init() {
    try {
      mount();
      if (await exchangeCallback()) { readyResolve(api); return; }
      var user = storedUser(), current = tokens();
      if (user && current && current.accessToken && current.refreshToken) {
        publish('connected', user, '');
        try {
          await refresh(false);
          if (!tokens()) publish('disconnected', null, '');
        } catch (refreshError) {
          publish('connected', user, 'Kimlik sunucusu şu an yanıt vermiyor; mevcut bağlantı bilgisi korundu.');
        }
      } else {
        safeRemove(USER_KEY);
        publish('disconnected', null, '');
      }
    } catch (error) {
      publish('error', storedUser(), error && error.message || 'FOREVYE ID bağlantısı tamamlanamadı.');
    } finally {
      if (!host && document.body) mount();
      readyResolve(api);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
  window.addEventListener('storage', function (event) {
    if (event.key === TOKEN_KEY || event.key === USER_KEY) {
      var u = storedUser(), t = tokens();
      publish(u && t && t.accessToken ? 'connected' : 'disconnected', u, '');
    }
  });
})(window, document);
