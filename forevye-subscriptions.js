/* FOREVYE ID — PASS/Plus/Premium controls embedded in the F-ID panel. */
(function () {
  'use strict';
  function start() {
    var ID = window.FOREVYE_ID;
    if (!ID || window.__FOREVYE_PASS_PANEL_STARTED) return;
    var slot = ID.getPassSlot && ID.getPassSlot();
    if (!slot) {
      ID.ready.then(function () { start(); });
      return;
    }
    window.__FOREVYE_PASS_PANEL_STARTED = true;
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
    function legacyActionHtml() {
      if (ID.appId === 'mantar-pano') return '<div class="item legacy-pass"><b>Mantar Pano Pro / Sınırsız</b><p>Mevcut kristal üyeliği ve kod işlemleri.</p><button type="button" data-legacy-action="mantar">Üyelikleri yönet</button></div>';
      if (ID.appId === 'zamanlayici') return '<div class="item legacy-pass"><b>Zamanlayıcı Plus / Premium</b><p>Mevcut PASS kodunu gir veya üyelik durumunu görüntüle.</p><button type="button" data-legacy-action="zamanlayici">Üyelik ekranını aç</button></div>';
      if (ID.appId === 'retro-camera') return '<div class="item legacy-pass"><b>Retro Camera Premium</b><p>Mevcut kristal kodunu gir veya Premium durumunu görüntüle.</p><button type="button" data-legacy-action="retro">Premium ekranını aç</button></div>';
      if (ID.appId === 'mikro-element') return '<div class="item legacy-pass"><b>Plan önizlemesi</b><p>Bu ekran yerel test seçimi içindir; ödeme veya sunucu üyeliği oluşturmaz.</p><button type="button" data-legacy-action="element">Plan önizlemesini aç</button></div>';
      return '';
    }
    function bindLegacyAction(root) {
      var button = root.querySelector('[data-legacy-action]');
      if (!button) return;
      button.onclick = function () {
        ID.closePanel && ID.closePanel();
        if (ID.appId === 'mantar-pano') {
          var old = document.getElementById('premBtn');
          if (old) old.click();
        } else if (ID.appId === 'zamanlayici') {
          var panel = document.getElementById('panel'), gear = document.getElementById('gear');
          if (panel && panel.hidden && gear) gear.click();
          window.setTimeout(function () {
            var pass = document.getElementById('passbox');
            if (pass) pass.scrollIntoView({ block: 'nearest' });
            var code = document.getElementById('pcode');
            if (code) code.focus({ preventScroll: true });
          }, 100);
        } else if (ID.appId === 'retro-camera') {
          window.location.hash = '#/premium';
        } else if (ID.appId === 'mikro-element') {
          window.dispatchEvent(new Event('forevye-id:open-local-plans'));
        }
      };
    }
    function shell(content) {
      slot.innerHTML = '<style>' +
        '.pass-content{font:12px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f4f5f7}' +
        '.pass-content p{margin:6px 0;color:#b9c2cf;font-size:11px}' +
        '.pass-content .status{padding:9px 10px;border-radius:10px;background:#ffffff0d;margin:8px 0}' +
        '.pass-content .item{border:1px solid #ffffff1b;border-radius:11px;padding:10px;margin-top:8px}' +
        '.pass-content .item b{display:block;font-size:12px}' +
        '.pass-content .price{color:#e7c98d;font-weight:800;margin-top:5px}' +
        '.pass-content button{width:100%;min-height:34px;padding:7px 10px;border:0;border-radius:9px;background:#d9bb83;color:#1c1a16;font-weight:800;margin-top:8px;cursor:pointer;font:inherit}' +
        '.pass-content button.secondary{background:#ffffff13;color:#f3f5f8;font-weight:650}' +
        '.pass-content button:disabled{opacity:.55;cursor:wait}' +
        '.pass-content .legacy-pass{border-style:dashed;background:#ffffff05}' +
        '.pass-content .muted{color:#aeb7c5;font-size:10px}.pass-content .err{color:#ffb5aa}' +
        '</style><div class="pass-content">' + content + '</div>';
    }
    async function render() {
      if (!ID.isPanelOpen || !ID.isPanelOpen()) return;
      shell('<p>FOREVYE ID ve PASS hizmetleri kontrol ediliyor…</p>');
      var content = slot.querySelector('.pass-content');
      try {
        await ID.ready;
        if (ID.isAuthenticated()) {
          await syncAppEntitlement();
          if (ID.appId === 'zamanlayici' && window.ZP && window.ZP.syncAccountSubscription) await window.ZP.syncAccountSubscription();
          if (ID.appId === 'retro-camera' && window.RP && window.RP.syncAccountSubscription) await window.RP.syncAccountSubscription();
        } else if (ID.appId === 'cevaplar-kitabi') { window.CEVAPLAR_KITABI_PLUS = false; window.CEVAPLAR_KITABI_CHECKED = true; }
        if (!ID.isAuthenticated()) {
          content.innerHTML = '<p>Plus ve Premium üyelikleri aynı F-ID hesabına bağlanır. Önce F-ID hesabını bağlayarak bu uygulamanın üyeliklerini yönetebilirsin. Ücretsiz özellikler açık kalır.</p><button class="login" type="button">Önce F-ID hesabını bağla</button>' + legacyActionHtml();
          content.querySelector('.login').onclick = function () { ID.connect().catch(function (e) { content.insertAdjacentHTML('beforeend','<p class="err">'+esc(e.message)+'</p>'); }); };
          bindLegacyAction(content);
          return;
        }
        var results = await Promise.all([ID.subscriptionCatalog(true), ID.subscriptionState(true)]);
        var products = results[0], rows = results[1].filter(function (x) { return x.active; });
        var active = rows.slice().sort(function (a,b) { return Number(b.expires_at)-Number(a.expires_at); })[0];
        var html = active
          ? '<div class="status">Aktif üyelik: <b>'+esc(String(active.tier || '').toUpperCase())+'</b> · '+esc(remaining(active.expires_at))+' kaldı</div>'
          : '<div class="status">Bu uygulamada aktif ücretli üyelik yok. Ücretsiz özellikler açık.</div>';
        if (!products.length) html += '<p>Bu uygulama için satışta bir paket tanımlanmamış.</p>';
        products.forEach(function (p) {
          var own = rows.some(function (x) { return x.product_id === p.id; });
          html += '<div class="item"><b>'+esc(p.name)+'</b><p>'+esc(p.description || '')+'</p><div class="price">'+money(p.price)+' · '+esc(p.durationLabel)+'</div><button data-product="'+esc(p.id)+'" type="button">'+(own?'Süreyi uzat':'Kristalle satın al')+'</button></div>';
        });
        html += '<p class="muted">Ödeme ve süre sunucuda doğrulanır. İnternet kesilirse satın alma tamamlanmış sayılmaz.</p>';
        html += legacyActionHtml();
        content.innerHTML = html;
        bindLegacyAction(content);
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
      } catch (e) {
        content.innerHTML = '<p class="err">'+esc(e.message)+'</p><button class="login" type="button">Yeniden dene</button>' + legacyActionHtml();
        content.querySelector('.login').onclick = render;
        bindLegacyAction(content);
      }
    }
    ID.ready.then(function () {
      if (!ID.isAuthenticated()) return;
      syncAppEntitlement();
      if (ID.appId === 'zamanlayici' && window.ZP && window.ZP.syncAccountSubscription) window.ZP.syncAccountSubscription();
      if (ID.appId === 'retro-camera' && window.RP && window.RP.syncAccountSubscription) window.RP.syncAccountSubscription();
    });
    window.addEventListener('forevye-id:panel-open', render);
    window.addEventListener('forevye-id:change', function () {
      syncAppEntitlement();
      if (ID.isPanelOpen && ID.isPanelOpen()) render();
    });
    window.addEventListener('forevye-subscriptions:open', function () { ID.openPanel(); });
    shell('<p>F-ID hesabını bağladığında bu uygulamanın Plus/Premium seçenekleri burada görünür.</p>');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
