/* FOREVYE ID — app-specific Plus/Premium panel. Existing free tools are never disabled by this panel. */
(function () {
  'use strict';
  function start() {
    var ID = window.FOREVYE_ID;
    if (!ID || document.getElementById('forevye-subscriptions')) return;
    var host = document.createElement('div');
    host.id = 'forevye-subscriptions';
    host.innerHTML = `
      <style>
        #forevye-subscriptions{position:fixed;right:max(14px,env(safe-area-inset-right));bottom:calc(14px + env(safe-area-inset-bottom));z-index:2147482990;font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f4f5f7}
        #forevye-subscriptions *{box-sizing:border-box}
        #forevye-subscriptions .launch{border:1px solid #ffffff2b;border-radius:999px;background:#171b26;color:#fff;padding:11px 15px;font-weight:800;box-shadow:0 8px 28px #0004;cursor:pointer}
        #forevye-subscriptions .panel{position:absolute;right:0;bottom:54px;width:min(360px,calc(100vw - 28px));max-height:min(72vh,620px);overflow:auto;padding:15px;border:1px solid #ffffff25;border-radius:17px;background:#151a24;color:#f4f5f7;box-shadow:0 18px 55px #0008}
        #forevye-subscriptions [hidden]{display:none!important}
        #forevye-subscriptions .head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px}
        #forevye-subscriptions h3{font-size:15px;margin:0}#forevye-subscriptions p{margin:6px 0;color:#bac2cf;font-size:12px}
        #forevye-subscriptions .close{background:#ffffff15;color:#fff;border:0;border-radius:8px;padding:5px 10px;font-size:18px}
        #forevye-subscriptions .item{border:1px solid #ffffff1b;border-radius:12px;padding:11px;margin-top:9px}
        #forevye-subscriptions .item b{display:block;font-size:13px}
        #forevye-subscriptions .price{color:#e7c98d;font-weight:800;margin-top:5px}
        #forevye-subscriptions button.buy,#forevye-subscriptions button.login{border:0;border-radius:9px;background:#d9bb83;color:#1c1a16;padding:8px 11px;font-weight:800;margin-top:9px;width:100%}
        #forevye-subscriptions .muted{color:#aeb7c5;font-size:11px}
        #forevye-subscriptions .status{padding:9px;border-radius:10px;background:#ffffff0d;margin:8px 0}
        #forevye-subscriptions .err{color:#ffb5aa}
      </style>
      <button class="launch" type="button">✦ Plus / Premium</button>
      <section class="panel" hidden>
        <div class="head"><h3>Uygulama üyeliği</h3><button class="close" type="button" aria-label="Kapat">×</button></div>
        <div class="content"><p>Üyelik bilgisi yükleniyor…</p></div>
      </section>`;
    document.body.appendChild(host);
    var panel = host.querySelector('.panel'), content = host.querySelector('.content');
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]; }); }
    function money(n) { return Number(n || 0).toLocaleString('tr-TR') + ' 💎'; }
    function remaining(ts) {
      var ms = Math.max(0, Number(ts || 0) * 1000 - Date.now());
      var days = Math.floor(ms / 86400000), hours = Math.floor(ms % 86400000 / 3600000);
      return days ? days + ' gün ' + hours + ' saat' : Math.ceil(ms / 3600000) + ' saat';
    }
    async function syncAppEntitlement() {
      if (ID.appId !== 'cevaplar-kitabi') return;
      window.CEVAPLAR_KITABI_CHECKED = false;
      try {
        var rows = await ID.subscriptionState(true);
        var nowSec = Math.floor(Date.now() / 1000);
        window.CEVAPLAR_KITABI_PLUS = rows.some(function (r) {
          return r.active === true && Number(r.expires_at) > nowSec && ['plus','premium','pro','unlimited'].indexOf(String(r.tier).toLowerCase()) >= 0;
        });
        window.CEVAPLAR_KITABI_CHECKED = true;
        window.dispatchEvent(new CustomEvent('cevaplar-kitabi:entitlement', { detail: { plus: window.CEVAPLAR_KITABI_PLUS } }));
      } catch (_) { window.CEVAPLAR_KITABI_PLUS = false; window.CEVAPLAR_KITABI_CHECKED = true; }
    }
    async function render() {
      content.innerHTML = '<p>FOREVYE ID ve abonelikler kontrol ediliyor…</p>';
      try {
        await ID.ready;
        if (ID.isAuthenticated()) await syncAppEntitlement();
        else if (ID.appId === 'cevaplar-kitabi') { window.CEVAPLAR_KITABI_PLUS = false; window.CEVAPLAR_KITABI_CHECKED = true; }
        if (!ID.isAuthenticated()) {
          content.innerHTML = '<p>Plus ve Premium üyelikleri FOREVYE ID hesabına bağlanır. Mevcut ücretsiz araçların tamamı kullanılmaya devam eder.</p><button class="login" type="button">FOREVYE ID ile giriş yap</button>';
          content.querySelector('.login').onclick = function () { ID.connect().catch(function (e) { content.insertAdjacentHTML('beforeend','<p class="err">'+esc(e.message)+'</p>'); }); };
          return;
        }
        var results = await Promise.all([ID.subscriptionCatalog(true), ID.subscriptionState(true)]);
        var products = results[0], rows = results[1].filter(function (x) { return x.active; });
        var active = rows.sort(function (a,b) { return Number(b.expires_at)-Number(a.expires_at); })[0];
        var html = active
          ? '<div class="status">Aktif: <b>'+esc(active.tier.toUpperCase())+'</b> · '+esc(remaining(active.expires_at))+' kaldı</div>'
          : '<div class="status">Bu uygulamada aktif bir ücretli üyelik yok. Ücretsiz özelliklerin kilidi değişmedi.</div>';
        if (!products.length) html += '<p>Bu uygulama için satışta bir paket tanımlanmamış.</p>';
        products.forEach(function (p) {
          var own = rows.some(function (x) { return x.product_id === p.id; });
          html += '<div class="item"><b>'+esc(p.name)+'</b><p>'+esc(p.description || '')+'</p><div class="price">'+money(p.price)+' · '+esc(p.durationLabel)+'</div><button class="buy" data-product="'+esc(p.id)+'" type="button">'+(own?'Süreyi uzat':'Kristalle satın al')+'</button></div>';
        });
        html += '<p class="muted">Ödeme ve süre sunucuda doğrulanır. İnternet kesilirse satın alma tamamlanmış sayılmaz.</p>';
        content.innerHTML = html;
        content.querySelectorAll('[data-product]').forEach(function (button) {
          button.onclick = async function () {
            var product = products.find(function (p) { return p.id === button.dataset.product; });
            if (!product || !window.confirm(product.name+' için '+money(product.price)+' harcansın mı?')) return;
            var idem = 'appui_' + ID.appId.replace(/[^a-z0-9]/g, '') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
            button.disabled = true; button.textContent = 'İşleniyor…';
            try { await ID.purchaseSubscription(product.id, 1, idem); await render(); }
            catch (e) { button.disabled = false; button.textContent = 'Tekrar dene'; content.insertAdjacentHTML('afterbegin','<p class="err">'+esc(e.message)+'</p>'); }
          };
        });
      } catch (e) { content.innerHTML = '<p class="err">'+esc(e.message)+'</p><button class="login" type="button">Yeniden dene</button>'; content.querySelector('.login').onclick = render; }
    }
    ID.ready.then(function () { if (ID.isAuthenticated()) syncAppEntitlement(); });
    host.querySelector('.launch').onclick = function () { panel.hidden = !panel.hidden; if (!panel.hidden) render(); };
    host.querySelector('.close').onclick = function () { panel.hidden = true; };
    window.addEventListener('forevye-id:change', function () { syncAppEntitlement(); if (!panel.hidden) render(); });
    window.addEventListener('forevye-subscriptions:open', function () { panel.hidden = false; render(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();