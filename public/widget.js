(function () {
  var scriptEl = document.currentScript;
  if (!scriptEl) return;

  var shopKey = scriptEl.getAttribute('data-shop-key') || 'demo';
  var apiOrigin = scriptEl.getAttribute('data-api-origin') || new URL(scriptEl.src).origin;
  var title = scriptEl.getAttribute('data-title') || 'AI Shopping Assistant';
  var rawColor = scriptEl.getAttribute('data-color') || '#0b57d0';
  var primary = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#0b57d0';
  var position = scriptEl.getAttribute('data-position') === 'bottom-left' ? 'left' : 'right';
  var rawOffset = parseInt(scriptEl.getAttribute('data-offset') || '20', 10);
  var offset = isNaN(rawOffset) ? 20 : Math.max(8, Math.min(120, rawOffset));
  var logoUrl = scriptEl.getAttribute('data-logo') || '';
  var autoContext = scriptEl.getAttribute('data-auto-context') === 'true';
  var promptsAttr = scriptEl.getAttribute('data-prompts') || '';
  var quickPrompts = promptsAttr
    .split(',')
    .map(function (p) { return p.trim(); })
    .filter(Boolean)
    .slice(0, 4);
  var greeting =
    scriptEl.getAttribute('data-greeting') ||
    'হ্যালো! যেকোনো প্রোডাক্টের দাম, সাইজ, স্টক বা অর্ডার সম্পর্কে আমাকে জিজ্ঞাসা করুন।';

  var host = document.createElement('div');
  host.id = 'aipraktor-widget-root';
  document.body.appendChild(host);
  var shadow = host.attachShadow({ mode: 'open' });

  var styles = document.createElement('style');
  styles.textContent =
    ':host{all:initial;font-family:"Plus Jakarta Sans","Noto Sans Bengali",system-ui,sans-serif;}' +
    '.fab{position:fixed;' + position + ':' + offset + 'px;bottom:' + offset + 'px;z-index:2147483000;height:54px;padding:0 20px;border-radius:999px;border:none;cursor:pointer;background:' +
    primary +
    ';color:#fff;font-weight:600;font-size:14px;display:flex;align-items:center;gap:8px;box-shadow:0 8px 24px rgba(15,23,42,.22);transition:transform .15s ease;}' +
    '.fab:hover{transform:translateY(-2px);}' +
    '.fab-logo{width:24px;height:24px;border-radius:999px;object-fit:cover;background:#fff;}' +
    '.panel{position:fixed;' + position + ':' + offset + 'px;bottom:' + (offset + 66) + 'px;z-index:2147483000;width:360px;max-width:calc(100vw - 24px);height:510px;max-height:calc(100vh - 110px);background:#fff;border:1px solid #e0e3e7;border-radius:24px;box-shadow:0 16px 48px rgba(0,0,0,.16);display:none;flex-direction:column;overflow:hidden;}' +
    '.panel.open{display:flex;}' +
    '.hdr{padding:14px 16px;background:' +
    primary +
    ';color:#fff;display:flex;align-items:center;justify-content:space-between;gap:10px;}' +
    '.hdr-left{display:flex;align-items:center;gap:10px;min-width:0;}' +
    '.hdr-logo{width:32px;height:32px;border-radius:999px;object-fit:cover;background:#fff;flex-shrink:0;}' +
    '.hdr-title{font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
    '.hdr-sub{font-size:11px;opacity:.9;margin-top:1px;}' +
    '.close{background:transparent;border:none;color:#fff;font-size:20px;cursor:pointer;padding:4px 8px;line-height:1;}' +
    '.msgs{flex:1;overflow-y:auto;padding:14px;background:#f8f9fa;display:flex;flex-direction:column;gap:10px;}' +
    '.b{max-width:85%;padding:10px 13px;border-radius:16px;font-size:13px;line-height:1.45;white-space:pre-wrap;word-break:break-word;}' +
    '.ai{align-self:flex-start;background:#fff;border:1px solid #e0e3e7;color:#1f1f1f;border-top-left-radius:4px;}' +
    '.me{align-self:flex-end;background:' +
    primary +
    ';color:#fff;border-top-right-radius:4px;}' +
    '.prompts{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;border-top:1px solid #eef0f2;background:#fff;}' +
    '.pbtn{border:1px solid #d3e3fd;background:#f3f6fc;color:#041e49;border-radius:999px;padding:5px 10px;font-size:11px;cursor:pointer;font-family:inherit;}' +
    '.pbtn:hover{background:#e8f0fe;}' +
    '.prod{margin-top:6px;padding:8px;border-radius:12px;background:#f3f6fc;border:1px solid #d3e3fd;display:flex;gap:8px;align-items:center;font-size:12px;color:#1f1f1f;}' +
    '.prod img{width:40px;height:40px;border-radius:8px;object-fit:cover;background:#e0e3e7;}' +
    '.form{padding:10px;border-top:1px solid #e0e3e7;display:flex;gap:8px;background:#fff;}' +
    '.inp{flex:1;border:1px solid #c4c7c5;border-radius:999px;padding:9px 14px;font-size:13px;outline:none;font-family:inherit;}' +
    '.inp:focus{border-color:' +
    primary +
    ';}' +
    '.snd{border:none;border-radius:999px;background:' +
    primary +
    ';color:#fff;padding:0 16px;font-weight:600;font-size:13px;cursor:pointer;}' +
    '.snd:disabled{opacity:.5;cursor:not-allowed;}';
  shadow.appendChild(styles);

  var panel = document.createElement('div');
  panel.className = 'panel';

  var hdr = document.createElement('div');
  hdr.className = 'hdr';
  var hdrLeft = document.createElement('div');
  hdrLeft.className = 'hdr-left';
  if (logoUrl && /^https?:\/\//i.test(logoUrl)) {
    var logoImg = document.createElement('img');
    logoImg.className = 'hdr-logo';
    logoImg.src = logoUrl;
    logoImg.alt = title;
    logoImg.referrerPolicy = 'no-referrer';
    hdrLeft.appendChild(logoImg);
  }
  var hdrText = document.createElement('div');
  var hdrTitle = document.createElement('div');
  hdrTitle.className = 'hdr-title';
  hdrTitle.textContent = title;
  var hdrSub = document.createElement('div');
  hdrSub.className = 'hdr-sub';
  hdrSub.textContent = 'AI Shopping Assistant';
  hdrText.appendChild(hdrTitle);
  hdrText.appendChild(hdrSub);
  hdrLeft.appendChild(hdrText);

  var closeEl = document.createElement('button');
  closeEl.className = 'close';
  closeEl.type = 'button';
  closeEl.setAttribute('aria-label', 'Close chat');
  closeEl.textContent = '×';

  hdr.appendChild(hdrLeft);
  hdr.appendChild(closeEl);

  var msgsEl = document.createElement('div');
  msgsEl.className = 'msgs';

  var promptsWrap = null;
  if (quickPrompts.length > 0) {
    promptsWrap = document.createElement('div');
    promptsWrap.className = 'prompts';
    quickPrompts.forEach(function (promptText) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pbtn';
      btn.textContent = promptText;
      btn.addEventListener('click', function () {
        sendMessage(promptText);
      });
      promptsWrap.appendChild(btn);
    });
  }

  var formEl = document.createElement('form');
  formEl.className = 'form';
  var inpEl = document.createElement('input');
  inpEl.className = 'inp';
  inpEl.placeholder = 'বাংলা বা English-এ লিখুন...';
  var sndEl = document.createElement('button');
  sndEl.className = 'snd';
  sndEl.type = 'submit';
  sndEl.textContent = 'Send';
  formEl.appendChild(inpEl);
  formEl.appendChild(sndEl);

  panel.appendChild(hdr);
  panel.appendChild(msgsEl);
  if (promptsWrap) panel.appendChild(promptsWrap);
  panel.appendChild(formEl);

  var fab = document.createElement('button');
  fab.className = 'fab';
  fab.type = 'button';
  fab.setAttribute('aria-label', 'Open AI chat');
  if (logoUrl && /^https?:\/\//i.test(logoUrl)) {
    var fabLogo = document.createElement('img');
    fabLogo.className = 'fab-logo';
    fabLogo.src = logoUrl;
    fabLogo.alt = '';
    fabLogo.referrerPolicy = 'no-referrer';
    fab.appendChild(fabLogo);
  }
  var fabLabel = document.createElement('span');
  fabLabel.textContent = 'Chat with AI';
  fab.appendChild(fabLabel);

  shadow.appendChild(panel);
  shadow.appendChild(fab);

  var history = [];

  function detectPageContext() {
    if (!autoContext) return undefined;
    var h1 = document.querySelector('h1');
    var productTitle = h1 && h1.textContent ? h1.textContent.trim().slice(0, 120) : '';
    return {
      url: window.location.href.slice(0, 300),
      title: (document.title || '').slice(0, 120),
      productName: productTitle,
    };
  }

  function addBubble(role, text, matchedProduct) {
    var div = document.createElement('div');
    div.className = 'b ' + (role === 'customer' ? 'me' : 'ai');
    div.textContent = text;
    if (matchedProduct && matchedProduct.name) {
      var card = document.createElement('div');
      card.className = 'prod';
      if (matchedProduct.imageUrl) {
        var img = document.createElement('img');
        img.src = matchedProduct.imageUrl;
        img.alt = matchedProduct.name;
        img.referrerPolicy = 'no-referrer';
        card.appendChild(img);
      }
      var info = document.createElement('div');
      var titleEl = document.createElement('div');
      titleEl.style.fontWeight = '600';
      titleEl.textContent = matchedProduct.name;
      var metaEl = document.createElement('div');
      metaEl.style.color = '#444746';
      metaEl.textContent = '৳' + matchedProduct.price + ' · Stock: ' + matchedProduct.stock;
      info.appendChild(titleEl);
      info.appendChild(metaEl);
      card.appendChild(info);
      div.appendChild(card);
    }
    msgsEl.appendChild(div);
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  function sendMessage(rawText) {
    var text = (rawText || '').trim();
    if (!text) return;
    inpEl.value = '';
    addBubble('customer', text);
    history.push({ sender: 'customer', text: text });
    sndEl.disabled = true;

    fetch(apiOrigin + '/api/public/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shopKey: shopKey,
        message: text,
        history: history.slice(-6),
        origin: window.location.origin,
        pageContext: detectPageContext(),
      }),
    })
      .then(function (r) {
        return r.json().then(function (d) {
          return { ok: r.ok, data: d };
        });
      })
      .then(function (res) {
        if (!res.ok) throw new Error(res.data.error || 'Chat failed');
        var replyText = res.data.reply || 'ধন্যবাদ আপনার মেসেজের জন্য!';
        history.push({ sender: 'ai', text: replyText });
        addBubble('ai', replyText, res.data.matchedProduct);
      })
      .catch(function (err) {
        addBubble('ai', 'দুঃখিত, এখন উত্তর দিতে সমস্যা হচ্ছে: ' + (err.message || 'Retry'));
      })
      .finally(function () {
        sndEl.disabled = false;
      });
  }

  addBubble('ai', greeting);

  fab.addEventListener('click', function () {
    panel.classList.toggle('open');
    if (panel.classList.contains('open')) inpEl.focus();
  });

  closeEl.addEventListener('click', function () {
    panel.classList.remove('open');
  });

  formEl.addEventListener('submit', function (e) {
    e.preventDefault();
    sendMessage(inpEl.value);
  });
})();
