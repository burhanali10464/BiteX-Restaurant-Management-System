'use strict';
const $ = (id) => document.getElementById(id),
  key = 'bitex_session',
  money = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-PK');
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
let user = null,
  signup = false,
  active = '',
  catalog = [],
  cart = new Map(),
  adminData = null;
function message(id, text, good = false) {
  $(id).textContent = text;
  $(id).classList.toggle('good', good);
}
async function api(url, method = 'GET', body) {
  const token = sessionStorage.getItem(key);
  const r = await fetch(url, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let data;
  try {
    data = await r.json();
  } catch {
    throw new Error('Unexpected server response');
  }
  if (!r.ok) {
    if (r.status === 401 && url !== '/api/auth/login' && url !== '/api/auth/signup') {
      sessionStorage.removeItem(key);
      location.replace('/login');
    }
    throw new Error(data.message || 'Request failed');
  }
  return data;
}
function mode(newMode) {
  signup = newMode;
  $('nameWrap').hidden = !signup;
  $('fullName').required = signup;
  $('passwordHint').hidden = !signup;
  $('password').autocomplete = signup ? 'new-password' : 'current-password';
  $('loginTitle').textContent = signup ? 'Create your account' : 'Welcome back';
  $('loginSubmit').textContent = signup ? 'Create account' : 'Sign in';
  $('signInTab').classList.toggle('active', !signup);
  $('signUpTab').classList.toggle('active', signup);
  message('loginMessage', '');
}
$('signInTab').onclick = () => mode(false);
$('signUpTab').onclick = () => mode(true);
$('loginForm').onsubmit = async (e) => {
  e.preventDefault();
  const password = $('password').value;
  if (new TextEncoder().encode(password).length > 72 || (signup && password.length < 12))
    return message('loginMessage', 'Check the password requirements.');
  $('loginSubmit').disabled = true;
  try {
    const body = { email: $('email').value.trim(), password };
    if (signup) body.full_name = $('fullName').value.trim();
    const r = await api('/api/auth/' + (signup ? 'signup' : 'login'), 'POST', body);
    sessionStorage.setItem(key, r.token);
    location.replace(r.user.role === 'admin' ? '/admin' : '/customer');
  } catch (e) {
    message('loginMessage', e.message);
  } finally {
    $('loginSubmit').disabled = false;
  }
};
$('logout').onclick = () => {
  sessionStorage.removeItem(key);
  location.replace('/login');
};
const navCustomer = [
  ['menu', 'Menu'],
  ['orders', 'My orders'],
  ['feedback', 'Feedback'],
  ['profile', 'Profile'],
];
const navAdmin = [
  ['overview', 'Overview'],
  ['orders', 'Orders'],
  ['payments', 'Payments'],
  ['catalog', 'Menu management'],
  ['customers', 'Customers'],
  ['feedback', 'Feedback'],
  ['reports', 'Reports'],
];
function setup() {
  const isAdmin = user.role === 'admin',
    route = isAdmin ? '/admin' : '/customer';
  if (location.pathname !== route) {
    location.replace(route);
    return;
  }
  document.body.classList.toggle('customer-ui', !isAdmin);
  $('loading').hidden = true;
  $('workspace').hidden = false;
  $('who').textContent = isAdmin ? 'BiteX Admin' : user.full_name;
  $('homeLink').href = route;
  const nav = isAdmin ? navAdmin : navCustomer;
  $('nav').innerHTML = nav
    .map(([id, label]) => `<button data-nav="${id}">${label}</button>`)
    .join('');
  $('nav').onclick = (e) => {
    const b = e.target.closest('[data-nav]');
    if (b) show(b.dataset.nav);
  };
  show(nav[0][0]);
}
async function init() {
  if (!sessionStorage.getItem(key)) {
    if (location.pathname !== '/login') {
      location.replace('/login');
      return;
    }
    $('loading').hidden = true;
    $('login').hidden = false;
    return;
  }
  try {
    user = (await api('/api/auth/me')).user;
    setup();
  } catch (e) {
    sessionStorage.removeItem(key);
    if (location.pathname !== '/login') location.replace('/login');
    else {
      $('loading').hidden = true;
      $('login').hidden = false;
      message('loginMessage', e.message);
    }
  }
}
const view = () => $('view');
function heading(t, s = '') {
  return `<div class="pagehead"><div><h2>${esc(t)}</h2>${s ? `<div class="muted">${esc(s)}</div>` : ''}</div></div>`;
}
function table(headers, rows) {
  return `<div class="tablewrap"><table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map((row) => `<tr>${row.map((v) => `<td>${v}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}" class="empty">No records yet.</td></tr>`}</tbody></table></div>`;
}
const pill = (s) => `<span class="pill ${esc(s)}">${esc(s)}</span>`;
async function show(name) {
  stopMenuEffects();
  view().onclick = null;
  view().onchange = null;
  view().oninput = null;
  active = name;
  message('notice', '');
  document
    .querySelectorAll('[data-nav]')
    .forEach((b) => b.classList.toggle('active', b.dataset.nav === name));
  view().innerHTML = user.role === 'customer' ? loadingView(name) : '<p class="muted">Loading…</p>';
  try {
    if (user.role === 'admin') {
      if (name === 'overview') await overview();
      if (name === 'orders') await adminOrders();
      if (name === 'payments') await adminPayments();
      if (name === 'reports') await reports();
      if (name === 'catalog') await adminCatalog();
      if (name === 'customers') await customers();
      if (name === 'feedback') await adminFeedback();
    } else {
      if (name === 'menu') await menu();
      if (name === 'orders') await myOrders();
      if (name === 'feedback') feedback();
      if (name === 'profile') profile();
    }
  } catch (e) {
    message('notice', e.message);
    view().innerHTML = '<p class="empty">Could not load this section.</p>';
  }
}
const foodPhotos = {
  burger: 'burger',
  pizza: 'pizza',
  shawarma: 'shawarma',
  biryani: 'biryani',
  pulao: 'pulao',
  fries: 'fries',
  nuggets: 'nuggets',
  'cold drink': 'cold-drink',
  juice: 'juice',
  'ice cream': 'ice-cream',
  'burger combo': 'burger-combo',
  'pizza combo': 'pizza-combo',
  'chocolate brownie': 'chocolate-brownie',
  cheesecake: 'cheesecake',
  'gulab jamun': 'gulab-jamun',
  'chicken wrap': 'chicken-wrap',
  'creamy pasta': 'creamy-pasta',
  'loaded fries': 'loaded-fries',
};
function photoPath(name, url) {
  if (
    typeof url === 'string' &&
    /^\/bitex-assets\/(?:food\/[a-z0-9-]+\.webp|uploads\/[0-9a-f-]{36}\.jpg)$/.test(url)
  )
    return url;
  const file = foodPhotos[String(name).trim().toLowerCase()];
  return typeof file === 'string' ? '/bitex-assets/food/' + file + '.webp' : null;
}
function foodPhoto(name, url) {
  const src = photoPath(name, url);
  return src
    ? `<img src="${esc(src)}" alt="${esc(name)}" loading="lazy" decoding="async">`
    : '<span class="photo-placeholder">Photo coming soon</span>';
}
async function menu() {
  const { foods, deals } = await api('/api/bitex/customer/menu');
  if (active !== 'menu') return;
  catalog = [
    ...foods.map((f) => ({
      type: 'food',
      id: f.food_id,
      name: f.food_name,
      price: f.price,
      desc: f.description,
      category: f.category_name,
      image_url: f.image_url,
    })),
    ...deals.map((d) => ({
      type: 'deal',
      id: d.deal_id,
      name: d.deal_name,
      price: d.deal_price,
      desc: d.deal_description,
      category: 'Combos',
      image_url: d.image_url,
    })),
  ];
  view().innerHTML = `<section class="hero" aria-label="Featured food"><div><span class="eyebrow">THE BITEX MENU</span><h1>What's cooking today?</h1><p>Discover favourites, add your perfect bite and order in seconds.</p><button class="hero-cta" id="browseMenu">Explore menu <span aria-hidden="true">↓</span></button></div><div class="hero-art"><div class="hero-slides"><img id="heroPhoto" src="/bitex-assets/food/burger-combo.webp" alt="Burger, fries and cold drink"><span id="heroLabel" class="hero-label">Burger combo</span></div><div class="hero-controls" style="display:flex;justify-content:center"><div id="heroDots" class="hero-dots" aria-label="Choose featured food"></div></div></div></section><div class="layout"><section>${heading('Explore the menu')}<div class="filters"><input id="search" placeholder="Search the menu…" aria-label="Search menu"><select id="category" aria-label="Category"><option value="">All categories</option>${[...new Set(catalog.map((f) => f.category))].map((c) => `<option>${esc(c)}</option>`).join('')}</select></div><div id="foodCards" class="cards"></div></section><aside class="panel cart" id="basketPanel" tabindex="-1"><div class="basket-heading"><h2>Your basket</h2><span id="basketCount" class="basket-count" aria-label="Items in basket">0</span></div><div id="cartLines"></div><label>Contact phone<input id="phone" type="tel" maxlength="20" placeholder="03XXXXXXXXX"></label><label>Order type<select id="orderType" required><option value="">Select order type</option><option value="Delivery">Home Delivery</option><option value="Takeaway">Takeaway (pick up at restaurant)</option></select></label><label id="addressWrap" hidden style="display:none">Delivery address<textarea id="deliveryAddress" maxlength="300" rows="3" disabled placeholder="House, street and area"></textarea></label><label>Payment method<select id="paymentMethod" required disabled><option value="">Select order type first</option></select></label><p id="paymentHint" class="muted small">Choose delivery or takeaway to see payment options.</p><p id="checkoutMessage" class="message" role="status"></p><div class="row"><strong>Estimated total</strong><strong class="price" id="total"></strong></div><button id="checkout" class="primary wide">Place order</button></aside></div><button class="floating-basket" id="floatingBasket" hidden aria-label="Go to your basket"><span aria-hidden="true">🛒</span> <span>Basket</span> <b id="floatingCount">0</b><span id="floatingTotal"></span></button>`;
  $('browseMenu').onclick = () => {
    $('search').scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'center',
    });
    $('search').focus({ preventScroll: true });
  };
  $('search').oninput = renderFood;
  $('category').onchange = renderFood;
  $('orderType').onchange = syncCheckoutType;
  $('checkout').onclick = checkout;
  syncCheckoutType();
  renderFood();
  renderCart();
  startMenuEffects();
}
function renderFood() {
  const q = $('search').value.toLowerCase(),
    c = $('category').value;
  const items = catalog.filter(
    (f) => (!c || c === f.category) && (f.name + ' ' + (f.desc || '')).toLowerCase().includes(q),
  );
  $('foodCards').innerHTML =
    items
      .map(
        (f, i) =>
          `<article class="card" style="--stagger:${Math.min(i, 8) * 45}ms"><div class="food-visual">${foodPhoto(f.name, f.image_url)}</div><div class="food-body"><span class="tag">${esc(f.category)}</span><h3>${esc(f.name)}</h3><p>${esc(f.desc || 'Freshly prepared')}</p><div class="row"><span class="price">${money(f.price)}</span><button class="orange" data-add="${f.type}:${f.id}">+ Add</button></div></div></article>`,
      )
      .join('') || '<p class="empty">No matching items.</p>';
  $('foodCards').onclick = (e) => {
    const b = e.target.closest('[data-add]');
    if (!b || placingOrder) return;
    const f = catalog.find((f) => f.type + ':' + f.id === b.dataset.add);
    if (!f) return;
    const old = cart.get(b.dataset.add);
    if ((old?.quantity || 0) >= 20) {
      cartToast('Maximum 20 per item', false);
      return;
    }
    cart.set(b.dataset.add, { ...f, quantity: (old?.quantity || 0) + 1 });
    renderCart();
    cartToast(f.name + ' added to basket');
    b.classList.remove('added');
    void b.offsetWidth;
    b.classList.add('added');
    b.textContent = '✓ Added';
    clearTimeout(b._labelTimer);
    b._labelTimer = setTimeout(() => {
      b.textContent = '+ Add';
      b.classList.remove('added');
    }, 800);
    pulseBasket();
  };
  observeReveal($('foodCards').querySelectorAll('.card'));
}
let toastTimer;
function cartToast(text, good = true) {
  let toast = $('cartToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'cartToast';
    toast.className = 'cart-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.append(toast);
  }
  toast.textContent = (good ? '✓  ' : '') + text;
  toast.classList.toggle('limit', !good);
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2400);
}
function pulseBasket() {
  const badge = $('basketCount');
  if (!badge) return;
  badge.classList.remove('pulse');
  void badge.offsetWidth;
  badge.classList.add('pulse');
}
function renderCart() {
  const lines = [...cart.entries()];
  $('cartLines').innerHTML =
    lines
      .map(
        ([k, f]) =>
          `<div class="cartline"><strong>${esc(f.name)}</strong><div class="row"><span>${money(f.price * f.quantity)}</span><div class="qty"><button data-minus="${k}" aria-label="Decrease">−</button> ${f.quantity} <button data-plus="${k}" aria-label="Increase">+</button></div></div></div>`,
      )
      .join('') || '<p class="muted">Your basket is empty.</p>';
  $('cartLines').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || placingOrder) return;
    const k = b.dataset.minus || b.dataset.plus,
      f = cart.get(k);
    if (!f) return;
    f.quantity += b.dataset.minus ? -1 : 1;
    f.quantity = Math.min(20, f.quantity);
    if (f.quantity <= 0) cart.delete(k);
    renderCart();
  };
  const sub = lines.reduce((s, [, f]) => s + f.price * f.quantity, 0);
  $('total').textContent = money(sub);
  $('checkout').disabled = !cart.size || placingOrder;
  $('basketCount').textContent = lines.reduce((n, [, f]) => n + f.quantity, 0);
  updateFloatingBasket();
}
function orderTypeLabel(type) {
  return type === 'Delivery' ? 'Home Delivery' : type === 'Takeaway' ? 'Takeaway' : 'Not recorded';
}
function paymentLabel(method, type) {
  if (!method) return '—';
  if (!['Cash', 'Card'].includes(method)) return method;
  return method + (type === 'Delivery' ? ' on delivery' : type === 'Takeaway' ? ' at pickup' : '');
}
function orderStatusLabel(status, type) {
  return type === 'Takeaway' && status === 'Delivered' ? 'Collected' : status;
}
function syncCheckoutType() {
  const type = $('orderType').value,
    delivery = type === 'Delivery',
    selected = delivery || type === 'Takeaway';
  $('addressWrap').hidden = !delivery;
  $('addressWrap').style.display = delivery ? '' : 'none';
  $('deliveryAddress').disabled = !delivery;
  $('deliveryAddress').required = delivery;
  const payment = $('paymentMethod');
  payment.disabled = !selected;
  payment.innerHTML = selected
    ? `<option value="">Select payment method</option><option value="Cash">${paymentLabel('Cash', type)}</option><option value="Card">${paymentLabel('Card', type)}</option>`
    : '<option value="">Select order type first</option>';
  $('paymentHint').textContent = delivery
    ? 'Pay when your order is delivered. No online card payment is collected.'
    : selected
      ? 'Collect your order and pay at the restaurant. No online card payment is collected.'
      : 'Choose delivery or takeaway to see payment options.';
  message('checkoutMessage', '');
}
let placingOrder = false;
async function checkout() {
  if (placingOrder || !cart.size) return;
  const b = $('checkout'),
    phone = $('phone').value.trim(),
    order_type = $('orderType').value,
    payment_method = $('paymentMethod').value;
  const delivery_address = order_type === 'Delivery' ? $('deliveryAddress').value.trim() : null;
  function invalid(text, field) {
    message('checkoutMessage', text);
    $(field).focus();
  }
  message('checkoutMessage', '');
  if (!['Delivery', 'Takeaway'].includes(order_type))
    return invalid('Choose Home Delivery or Takeaway.', 'orderType');
  if (
    order_type === 'Delivery' &&
    (!delivery_address || delivery_address.length < 5 || delivery_address.length > 300)
  )
    return invalid('Enter your full delivery address.', 'deliveryAddress');
  if (!['Cash', 'Card'].includes(payment_method))
    return invalid('Choose Cash or Card as your payment method.', 'paymentMethod');
  if (!/^\+?[0-9 ()-]{7,20}$/.test(phone))
    return invalid('Enter a valid contact phone number.', 'phone');
  placingOrder = true;
  b.disabled = true;
  b.classList.add('busy');
  b.textContent = 'Placing order…';
  const fields = ['orderType', 'deliveryAddress', 'paymentMethod', 'phone'].map($);
  const disabled = fields.map((el) => el.disabled);
  fields.forEach((el) => (el.disabled = true));
  try {
    const r = await api('/api/bitex/customer/orders', 'POST', {
      items: [...cart.values()].map(({ type, id, quantity }) => ({ type, id, quantity })),
      phone,
      order_type,
      delivery_address,
      payment_method,
      discount_id: null,
    });
    cart.clear();
    await show('orders');
    message('notice', `Order #${r.orderId} placed successfully. Total ${money(r.total)}.`, true);
    orderCelebration(r);
  } catch (e) {
    if (b.isConnected) {
      message('checkoutMessage', e.message);
      b.disabled = false;
      b.textContent = 'Place order';
      b.classList.remove('busy');
    } else message('notice', e.message);
  } finally {
    placingOrder = false;
    fields.forEach((el, i) => (el.disabled = disabled[i]));
    if (active === 'menu' && $('checkout')) renderCart();
  }
}
async function myOrders() {
  const rows = await api('/api/bitex/customer/orders');
  view().innerHTML =
    heading('My orders', 'Track your own orders and their progress.') +
    table(
      [
        'Order',
        'Date',
        'Order type',
        'Delivery address',
        'Total',
        'Payment method',
        'Payment status',
        'Order status',
      ],
      rows.map((r) => [
        '#' + r.order_id,
        esc(r.order_date ? String(r.order_date).slice(0, 16) : '—'),
        esc(orderTypeLabel(r.order_type)),
        esc(r.delivery_address || (r.order_type === 'Takeaway' ? 'Pickup at restaurant' : '—')),
        money(r.final_amount),
        esc(paymentLabel(r.payment_method, r.order_type)),
        pill(r.payment_status || 'Unknown'),
        pill(orderStatusLabel(r.status_name, r.order_type)),
      ]),
    );
}
function feedback() {
  view().innerHTML =
    heading('Share your experience') +
    `<form class="panel" id="feedbackForm"><label>Rating<select id="rating">${[5, 4, 3, 2, 1].map((n) => `<option>${n}</option>`).join('')}</select></label><label>Comments<textarea id="comments" maxlength="255" placeholder="Tell us about your experience"></textarea></label><button class="primary">Submit feedback</button></form>`;
  $('feedbackForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/bitex/customer/feedback', 'POST', {
        rating: Number($('rating').value),
        comments: $('comments').value,
      });
      message('notice', r.message, true);
      $('feedbackForm').reset();
    } catch (e) {
      message('notice', e.message);
    }
  };
}
function profile() {
  view().innerHTML =
    heading('Your profile') +
    `<div class="panel"><h3>${esc(user.full_name)}</h3><p>${esc(user.email)}</p><span class="pill">Customer</span></div>`;
}
// Customer-only menu animation and basket behavior.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let slideTimer = null,
  slideIndex = 0,
  heroHover = false,
  heroFocus = false,
  revealObserver = null,
  basketObserver = null,
  basketInView = false;
const featured = [
  { file: 'burger-combo', label: 'Burger combo', alt: 'Crispy burger with fries and cold drink' },
  { file: 'pizza', label: 'Freshly baked pizza', alt: 'Pizza with chicken, cheese and vegetables' },
  { file: 'biryani', label: 'Fragrant chicken biryani', alt: 'Chicken biryani with aromatic rice' },
  { file: 'cheesecake', label: 'Berry cheesecake', alt: 'Creamy cheesecake with berry topping' },
];
function loadingView(name) {
  return `<div class="customer-loading" role="status" aria-label="Loading ${esc(name)}"><span class="muted">Loading ${esc(name)}…</span>${name === 'menu' ? '<div class="skeleton sk-hero"></div><div class="cards">' + Array.from({ length: 6 }, () => '<div class="card sk-card"><div class="skeleton sk-photo"></div><div class="sk-body"><div class="skeleton sk-line"></div><div class="skeleton sk-line short"></div></div></div>').join('') + '</div>' : '<div class="skeleton sk-line"></div><div class="skeleton sk-line"></div><div class="skeleton sk-line short"></div>'}</div>`;
}
function scrollTo(el) {
  el?.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
}
function stopMenuEffects() {
  clearInterval(slideTimer);
  slideTimer = null;
  revealObserver?.disconnect();
  revealObserver = null;
  basketObserver?.disconnect();
  basketObserver = null;
  basketInView = false;
  heroHover = false;
  heroFocus = false;
}
function scheduleSlides() {
  clearInterval(slideTimer);
  slideTimer = null;
  if (
    !heroHover &&
    !heroFocus &&
    !document.hidden &&
    !reducedMotion.matches &&
    active === 'menu' &&
    $('heroPhoto')
  )
    slideTimer = setInterval(() => setSlide(slideIndex + 1), 5000);
}
function setSlide(n) {
  if (!$('heroPhoto')) return;
  slideIndex = (n + featured.length) % featured.length;
  const f = featured[slideIndex],
    img = $('heroPhoto');
  img.src = '/bitex-assets/food/' + f.file + '.webp';
  img.alt = f.alt;
  $('heroLabel').textContent = f.label;
  img.classList.remove('slide-in');
  void img.offsetWidth;
  img.classList.add('slide-in');
  $('heroDots')
    .querySelectorAll('button')
    .forEach((b, i) => {
      b.classList.toggle('current', i === slideIndex);
      b.setAttribute('aria-current', i === slideIndex ? 'true' : 'false');
    });
}
function observeReveal(nodes) {
  if (reducedMotion.matches || !('IntersectionObserver' in window)) return;
  if (!revealObserver)
    revealObserver = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.classList.remove('reveal-pending');
            e.target.classList.add('reveal-in');
            revealObserver.unobserve(e.target);
          }
      },
      { threshold: 0.08 },
    );
  for (const el of nodes) {
    if (el.getBoundingClientRect().top < innerHeight) continue;
    el.classList.add('reveal-pending');
    el.addEventListener(
      'focusin',
      () => {
        el.classList.remove('reveal-pending');
        revealObserver?.unobserve(el);
      },
      { once: true },
    );
    revealObserver.observe(el);
  }
}
function updateFloatingBasket() {
  const b = $('floatingBasket');
  if (!b) return;
  const count = [...cart.values()].reduce((n, f) => n + f.quantity, 0);
  $('floatingCount').textContent = count;
  $('floatingTotal').textContent = $('total').textContent;
  b.hidden = !count || basketInView;
}
function startMenuEffects() {
  slideIndex = 0;
  $('heroDots').innerHTML = featured
    .map((f, i) => `<button aria-label="Show ${esc(f.label)}" data-slide="${i}"></button>`)
    .join('');
  $('heroDots').onclick = (e) => {
    const b = e.target.closest('[data-slide]');
    if (b) {
      setSlide(Number(b.dataset.slide));
      scheduleSlides();
    }
  };
  const hero = view().querySelector('.hero');
  hero.onmouseenter = () => {
    heroHover = true;
    scheduleSlides();
  };
  hero.onmouseleave = () => {
    heroHover = false;
    scheduleSlides();
  };
  hero.onfocusin = () => {
    heroFocus = true;
    scheduleSlides();
  };
  hero.onfocusout = (e) => {
    if (!hero.contains(e.relatedTarget)) {
      heroFocus = false;
      scheduleSlides();
    }
  };
  setSlide(0);
  scheduleSlides();
  $('floatingBasket').onclick = () => {
    scrollTo($('basketPanel'));
    $('basketPanel').focus({ preventScroll: true });
  };
  if ('IntersectionObserver' in window) {
    basketObserver = new IntersectionObserver(
      ([entry]) => {
        basketInView = entry.isIntersecting;
        updateFloatingBasket();
      },
      { threshold: 0.15 },
    );
    basketObserver.observe($('basketPanel'));
  }
  updateFloatingBasket();
}
document.addEventListener('visibilitychange', () => {
  if (active === 'menu') scheduleSlides();
});
function orderCelebration(r) {
  let dialog = $('orderSuccess');
  if (dialog) dialog.remove();
  dialog = document.createElement('dialog');
  dialog.id = 'orderSuccess';
  dialog.className = 'order-success';
  dialog.setAttribute('aria-labelledby', 'successTitle');
  dialog.innerHTML = `<div class="success-content"><div class="success-mark" aria-hidden="true"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><path d="M18 32l10 10 19-20"/></svg></div><span class="success-kicker">THANK YOU FOR ORDERING</span><h2 id="successTitle">Order placed!</h2><p>Order <strong>#${esc(r.orderId)}</strong> is now in your order history.</p><div class="success-total"><span>Order total</span><strong>${money(r.total)}</strong></div><p>${esc(orderTypeLabel(r.order_type))} · ${esc(paymentLabel(r.payment_method, r.order_type))} · ${esc(r.payment_status)}</p><button class="primary wide" id="closeSuccess">View my orders</button></div>`;
  document.body.append(dialog);
  $('closeSuccess').onclick = () => dialog.close();
  dialog.addEventListener(
    'close',
    () => {
      dialog.remove();
      document.querySelector('[data-nav="orders"]')?.focus();
    },
    { once: true },
  );
  dialog.showModal();
}
init();
