// ESMI store: product list (store.html), cart panel and checkout (checkout.html).
// Items and prices come from store-catalog.json. The cart stays in this browser; an order is only sent on "Place order".
(async () => {
  const CART = 'esmi-cart-v1', FORM = 'esmi-checkout-v1';
  const METHODS = { gcash: 'GCash', paymaya: 'Maya', card: 'Card' };
  const $id = id => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) k in n ? n[k] = v : n.setAttribute(k, v);
    n.append(...kids.filter(k => k != null));
    return n;
  };
  const read = (box, key) => { try { return JSON.parse(box.getItem(key)) || {}; } catch { return {}; } };
  const write = (box, key, v) => { try { box.setItem(key, JSON.stringify(v)); } catch {} };
  const isPrice = v => typeof v === 'number' && v > 0;
  const peso = v => '₱' + v.toLocaleString('en-PH', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const redoScroll = () => window.ScrollTrigger && ScrollTrigger.refresh();

  let catalog;
  try {
    const r = await fetch('/Fichiers/store-catalog.json');
    if (!r.ok) throw new Error(r.status);
    catalog = await r.json();
  } catch {
    document.querySelectorAll('[data-store-fail]').forEach(n => { n.hidden = false; });
    return;
  }
  const byId = new Map(catalog.items.map(i => [i.id, i]));

  // ---- cart
  const saved = read(localStorage, CART);
  let cart = new Map();
  const load = from => { cart = new Map(Object.entries(from).filter(([id, q]) => byId.has(id) && Number.isInteger(q) && q > 0 && q < 100)); };
  load(saved);
  const lines = () => [...cart].map(([id, qty]) => ({ item: byId.get(id), qty }));
  const count = () => [...cart.values()].reduce((a, b) => a + b, 0);
  function setQty(id, qty) {
    if (qty < 1) cart.delete(id); else cart.set(id, Math.min(99, qty));
    write(localStorage, CART, Object.fromEntries(cart));
    render();
  }
  function totals() {
    const l = lines(), parts = l.some(x => x.item.group === 'parts');
    const subtotal = l.every(x => isPrice(x.item.price)) ? l.reduce((s, x) => s + x.item.price * x.qty, 0) : null;
    const delivery = !parts ? 0 : typeof catalog.deliveryFee === 'number' ? catalog.deliveryFee : null;
    return { parts, subtotal, delivery, total: subtotal != null && delivery != null ? subtotal + delivery : null };
  }

  function lineRow({ item, qty }) {
    const step = (d, label, sign) => el('button', { type: 'button', className: 'stStep', ariaLabel: `${label} ${item.name}`, textContent: sign, onclick: () => {
      setQty(item.id, qty + d);
      const again = document.querySelector(`[data-line="${item.id}"] [data-step="${d}"]`);
      (again && again.closest('dialog[open], #stCheckout') ? again : $id('stCartClose') || document.body).focus();
    } });
    const minus = step(-1, qty === 1 ? 'Remove' : 'One less', '−'), plus = step(1, 'One more', '+');
    minus.dataset.step = '-1'; plus.dataset.step = '1'; plus.disabled = qty >= 99;
    const row = el('li', { className: 'stLine' },
      el('img', { src: item.image, alt: '', width: 96, height: 64 }),
      el('div', {}, el('strong', { textContent: item.name }), el('span', { className: 'stLinePrice', textContent: isPrice(item.price) ? peso(item.price * qty) : 'Price on request' })),
      el('div', { className: 'stQty' }, minus, el('b', { textContent: qty }), plus));
    row.dataset.line = item.id;
    return row;
  }
  function totalRows() {
    const t = totals(), row = (k, v, c) => el('div', { className: c || '' }, el('dt', { textContent: k }), el('dd', { textContent: v }));
    return [
      row('Subtotal', t.subtotal == null ? 'We confirm by email' : peso(t.subtotal)),
      t.parts ? row('Delivery', t.delivery == null ? 'We confirm by email' : t.delivery ? peso(t.delivery) : 'Free') : null,
      row('Total', t.total == null ? 'We confirm by email' : peso(t.total), 'stTotal'),
    ].filter(Boolean);
  }

  function render() {
    const n = count(), empty = !n;
    const btn = $id('stCartBtn');
    if (btn) { btn.querySelector('b').textContent = n; btn.ariaLabel = `Open cart, ${n} ${n === 1 ? 'item' : 'items'}`; }
    document.querySelectorAll('[data-cart-lines]').forEach(ul => ul.replaceChildren(...lines().map(lineRow)));
    document.querySelectorAll('[data-cart-totals]').forEach(dl => dl.replaceChildren(...totalRows()));
    document.querySelectorAll('[data-when-empty]').forEach(x => { x.hidden = !empty; });
    document.querySelectorAll('[data-when-full]').forEach(x => { x.hidden = empty; });
    document.querySelectorAll('[data-add]').forEach(b => {
      const q = cart.get(b.dataset.add) || 0;
      b.textContent = q ? `Add another (${q} in cart)` : 'Add to cart';
    });
    const note = $id('stPayNote');
    if (note) note.textContent = totals().total == null
      ? 'You pay nothing now. We email you the price, the delivery cost and how to pay.'
      : 'Next, you go to a secure payment page. If it does not open, we email you the payment link.';
  }
  window.addEventListener('storage', e => { if (e.key === CART) { load(read(localStorage, CART)); render(); } });

  // ---- store page
  document.querySelectorAll('[data-group]').forEach(grid => {
    grid.replaceChildren(...catalog.items.filter(i => i.group === grid.dataset.group).map(i => {
      const add = el('button', { type: 'button', className: 'stBtn', onclick: () => {
        setQty(i.id, (cart.get(i.id) || 0) + 1);
        $id('stSay').textContent = `${i.name} added to cart.`;
      } });
      add.dataset.add = i.id;
      return el('li', { className: 'stCard' },
        el('img', { src: i.image, alt: i.alt, width: 960, height: 640, loading: 'lazy' }),
        el('h3', { textContent: i.name }), el('p', { textContent: i.text }),
        el('div', { className: 'stBuy' }, el('span', { className: 'stPrice', textContent: isPrice(i.price) ? peso(i.price) : 'Price on request' }), add));
    }));
  });
  const panel = $id('stCart');
  if (panel) {
    $id('stCartBtn').hidden = false;
    $id('stCartBtn').onclick = () => panel.showModal();
    $id('stCartClose').onclick = () => panel.close();
    panel.addEventListener('click', e => { if (e.target === panel) panel.close(); });
  }

  // ---- checkout page
  const form = $id('stForm');
  if (form) {
    const query = new URLSearchParams(location.search), okRef = r => /^ESMI-\d{6}-[0-9A-F]{6}$/.test(r || '');
    const show = (title, text) => {
      $id('stCheckout').hidden = true; $id('stDone').hidden = false;
      $id('stDoneTitle').textContent = title; $id('stDoneText').textContent = text;
      $id('stDoneTitle').focus(); scrollTo(0, 0); redoScroll();
    };
    const fields = () => Object.fromEntries(['name', 'email', 'phone', 'address', 'city', 'boat', 'notes', 'method'].map(k => [k, form.elements[k].value]));
    for (const [k, v] of Object.entries(read(sessionStorage, FORM))) if (form.elements[k] && v) form.elements[k].value = v;
    form.addEventListener('input', () => write(sessionStorage, FORM, fields()));

    function orderText() {
      const f = fields(), t = totals();
      return ['Order for the ESMI store', '', ...lines().map(l => `${l.qty} x ${l.item.name}: ${isPrice(l.item.price) ? peso(l.item.price * l.qty) : 'price on request'}`),
        `Total: ${t.total == null ? 'please confirm' : peso(t.total)}`, `Payment: ${METHODS[f.method] || ''}`, '',
        `Name: ${f.name}`, `Email: ${f.email}`, `Mobile: ${f.phone}`, `Address: ${f.address}, ${f.city}`, `Boat: ${f.boat || 'not given'}`, `Notes: ${f.notes || 'none'}`].join('\n');
    }
    function fallback() {
      const text = orderText();
      $id('stMail').href = `mailto:info@eboatsystem.com?subject=${encodeURIComponent('Store order from ' + form.elements.name.value)}&body=${encodeURIComponent(text.replace(/\n/g, '\r\n'))}`;
      $id('stOrderText').value = text;
      $id('stFallback').hidden = false; $id('stFallback').focus(); redoScroll();
    }
    $id('stCopy').onclick = async () => {
      try { await navigator.clipboard.writeText($id('stOrderText').value); $id('stCopy').textContent = 'Copied'; }
      catch { $id('stOrderText').focus(); $id('stOrderText').select(); }
    };

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const button = $id('stPlace'), error = $id('stError');
      if (button.disabled || !count()) return;
      error.textContent = ''; $id('stFallback').hidden = true;
      button.disabled = true; button.textContent = 'Sending your order…';
      const { method, ...customer } = fields();
      let status = 0, answer = {};
      try {
        const r = await fetch('/api/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000),
          body: JSON.stringify({ items: lines().map(l => ({ id: l.item.id, qty: l.qty })), customer, method, consent: form.elements.consent.checked, website: form.elements.website.value }) });
        status = r.status; answer = await r.json();
      } catch {}
      button.disabled = false; button.textContent = 'Place order';
      if (status === 200 && answer.ref) {
        cart.clear(); write(localStorage, CART, {}); try { sessionStorage.removeItem(FORM); } catch {}
        if (answer.payUrl) { location.href = answer.payUrl; return; }
        render();
        show('Order received', `Your order number is ${answer.ref}. We will email ${customer.email} with the price, the delivery cost and how to pay. You have not paid anything yet.`);
      } else if (answer.error === 'missing_fields') {
        error.textContent = 'Please check these: ' + answer.fields.map(f => ({ name: 'name', email: 'email', phone: 'mobile number', address: 'address', city: 'town and province', method: 'payment method', consent: 'the agreement box' })[f] || f).join(', ') + '.';
      } else if (answer.error === 'bad_items') {
        error.textContent = 'The store has changed since you filled your cart. Reload this page and check your items.';
      } else fallback();
    });

    if (okRef(query.get('paid'))) show('Thank you', `Order ${query.get('paid')} is with us. Once PayMongo confirms your payment, you get a receipt by email and we prepare your order.`);
    else if (okRef(query.get('unpaid'))) show('Payment not finished', `We have your order ${query.get('unpaid')}, but it is not paid. We will email you so you can pay another way, or write to info@eboatsystem.com.`);
  }

  render();
  redoScroll();
  window.addEventListener('load', redoScroll);
})();
