'use strict';
// Admin screens share the existing API, authentication and UI helpers in app.js.
const adminApi = '/api/bitex/admin';
const statusNames = ['Pending', 'Preparing', 'Delivered', 'Cancelled'];
const statsCard = (label, value) =>
  `<div class="stat"><span class="muted">${esc(label)}</span><strong>${esc(value)}</strong></div>`;
const adminField = (id, label, options) =>
  `<label>${esc(label)}<select id="${id}">${options.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select></label>`;
const adminSearch = (id, placeholder) =>
  `<label>Search<input id="${id}" type="search" placeholder="${esc(placeholder)}"></label>`;
const adminMatches = (r, q, fields) =>
  !q ||
  fields.some((k) =>
    String(r[k] ?? '')
      .toLowerCase()
      .includes(q),
  );
const adminDate = (v) => (v ? esc(String(v).slice(0, 16)) : '—');
const adminTotal = (rows) =>
  rows.reduce(
    (a, r) => ({
      orders: a.orders + Number(r.orders || 0),
      order_value: a.order_value + Number(r.order_value || 0),
      paid_value: a.paid_value + Number(r.paid_value || 0),
    }),
    { orders: 0, order_value: 0, paid_value: 0 },
  );
function dateSeries(rows, today, monthly = false, count = monthly ? 12 : 30) {
  const anchor = new Date(today + 'T00:00:00Z'),
    lookup = new Map(rows.map((r) => [r.period, r]));
  if (!Number.isFinite(anchor.getTime())) return rows;
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(anchor);
    if (monthly) {
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() - (count - 1 - i));
    } else d.setUTCDate(d.getUTCDate() - (count - 1 - i));
    const period = d.toISOString().slice(0, monthly ? 7 : 10);
    return lookup.get(period) || { period, orders: 0, order_value: 0, paid_value: 0 };
  });
}
function bars(rows, key, labelKey, format = String, colour = 'green') {
  if (!rows.length) return '<p class="muted">No records yet.</p>';
  const max = Math.max(1, ...rows.map((r) => Number(r[key]) || 0));
  return `<div class="admin-chart">${rows
    .map((r) => {
      const n = Math.max(0, Number(r[key]) || 0),
        percent = Math.min(100, (n / max) * 100);
      return `<div class="admin-bar-row"><span class="admin-bar-label">${esc(r[labelKey])}</span><div class="admin-bar-track"><div class="admin-bar-fill ${colour === 'orange' ? 'orange-bar' : ''}" style="width:${percent}%"></div></div><strong>${esc(format(n))}</strong></div>`;
    })
    .join('')}</div>`;
}
function paged(target, rows, headers, rowMap, page, size, onPage) {
  const last = Math.max(1, Math.ceil(rows.length / size));
  page = Math.min(last, Math.max(1, page));
  const start = (page - 1) * size;
  $(target).innerHTML =
    table(headers, rows.slice(start, start + size).map(rowMap)) +
    `<div class="admin-pagination"><span class="muted">${rows.length ? start + 1 : 0}–${Math.min(start + size, rows.length)} of ${rows.length}</span><div><button class="outline" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Previous</button> <span>Page ${page} / ${last}</span> <button class="outline" data-page="${page + 1}" ${page >= last ? 'disabled' : ''}>Next</button></div></div>`;
  $(target)
    .querySelectorAll('[data-page]')
    .forEach((b) => (b.onclick = () => onPage(Number(b.dataset.page))));
}
async function overview() {
  const d = await api(adminApi + '/overview');
  if (active !== 'overview') return;
  const s = d.stats || {};
  view().innerHTML =
    heading('Restaurant overview', 'Sales and operational performance') +
    `<div class="stats admin-stats">${statsCard('Customers', s.customers || 0)}${statsCard('Total orders', s.orders || 0)}${statsCard('Paid revenue', money(s.paid_value))}${statsCard('Pending orders', s.pending || 0)}</div>
    <div class="admin-summary"><span>Non-cancelled order value <strong>${money(s.order_value)}</strong></span><span>Preparing <strong>${Number(s.preparing || 0)}</strong></span><button class="outline" id="openReports">View sales reports</button></div>
    <div class="admin-grid"><section class="panel admin-chart-panel"><h3>Paid revenue · last 7 days</h3>${bars(dateSeries(d.daily, d.today, false, 7), 'paid_value', 'period', money)}</section>
    <section class="panel admin-chart-panel"><h3>Order status</h3>${bars(
      d.statuses.map((r) => ({
        ...r,
        status_name: r.status_name === 'Delivered' ? 'Completed' : r.status_name,
      })),
      'count',
      'status_name',
      String,
      'orange',
    )}</section></div>
    <div class="admin-grid"><section class="panel"><h3>Popular food & combos</h3>${table(
      ['Item', 'Quantity', 'Item value'],
      d.top.map((r) => [esc(r.item_name), esc(r.quantity), money(r.item_value)]),
    )}</section>
    <section class="panel"><h3>Payment methods</h3>${bars(d.payments, 'count', 'method', String, 'orange')}<p class="muted small">Paid revenue includes non-cancelled orders marked Paid.</p></section></div>`;
  $('openReports').onclick = () => show('reports');
}

function orderDetails(r) {
  let dialog = document.createElement('dialog');
  dialog.className = 'admin-dialog';
  dialog.setAttribute('aria-label', 'Order details');
  dialog.innerHTML = `<div class="admin-dialog-head"><h2>Order #${r.order_id}</h2><button class="outline" id="closeAdminDialog">Close</button></div>
  <dl class="admin-details">${[
    ['Customer', r.name],
    ['Date', r.order_date],
    ['Order type', orderTypeLabel(r.order_type)],
    ['Contact', r.contact_phone || 'Not recorded'],
    [
      'Address',
      r.delivery_address || (r.order_type === 'Takeaway' ? 'Pickup at restaurant' : 'Not recorded'),
    ],
    ['Items', r.items || '—'],
    ['Amount', money(r.final_amount)],
    ['Payment', paymentLabel(r.payment_method, r.order_type)],
    ['Payment status', r.payment_status || 'Not recorded'],
    ['Order status', orderStatusLabel(r.status_name, r.order_type)],
  ]
    .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
    .join('')}</dl>`;
  document.body.append(dialog);
  dialog.querySelector('#closeAdminDialog').onclick = () => dialog.close();
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
}
async function adminOrders() {
  return orderManagement(false);
}
async function adminPayments() {
  return orderManagement(true);
}
async function orderManagement(paymentsOnly) {
  const section = paymentsOnly ? 'payments' : 'orders',
    rows = await api(adminApi + '/orders');
  if (active !== section) return;
  let page = 1;
  view().innerHTML =
    heading(
      paymentsOnly ? 'Payments' : 'Manage orders',
      paymentsOnly
        ? 'Confirm cash or card payments after they are received.'
        : 'Review delivery and takeaway orders, then update their progress.',
    ) +
    `<div class="admin-toolbar">${adminSearch('orderSearch', 'Order #, customer or item')}
      ${adminField('orderTypeFilter', 'Order type', [
        ['', 'All types'],
        ['Delivery', 'Delivery'],
        ['Takeaway', 'Takeaway'],
        ['unknown', 'Not recorded'],
      ])}
      ${
        paymentsOnly
          ? adminField('methodFilter', 'Method', [
              ['', 'All methods'],
              ['Cash', 'Cash'],
              ['Card', 'Card'],
              ['unknown', 'Not recorded'],
            ])
          : adminField('statusFilter', 'Order status', [
              ['', 'All statuses'],
              ...statusNames.map((s, i) => [String(i + 1), i === 2 ? 'Delivered / Collected' : s]),
            ])
      }
      ${adminField('paymentFilter', 'Payment status', [
        ['', 'All payments'],
        ['Paid', 'Paid'],
        ['Pending', 'Pending'],
        ['unknown', 'Other / not recorded'],
      ])}</div><div id="adminOrderResults"></div>`;
  function render() {
    const q = $('orderSearch').value.trim().toLowerCase().replace(/^#/, ''),
      type = $('orderTypeFilter').value,
      status = $('statusFilter')?.value || '',
      method = $('methodFilter')?.value || '',
      payment = $('paymentFilter').value;
    const filtered = rows.filter(
      (r) =>
        adminMatches(r, q, ['order_id', 'name', 'items', 'contact_phone', 'delivery_address']) &&
        (!type || (type === 'unknown' ? !r.order_type : r.order_type === type)) &&
        (!status || Number(r.status_id) === Number(status)) &&
        (!method || (method === 'unknown' ? !r.payment_method : r.payment_method === method)) &&
        (!payment ||
          (payment === 'unknown'
            ? !['Paid', 'Pending'].includes(r.payment_status)
            : r.payment_status === payment)),
    );
    const headers = paymentsOnly
      ? ['Order', 'Customer', 'Order type', 'Amount', 'Payment method', 'Payment status', 'Details']
      : ['Order', 'Customer', 'Date', 'Order type', 'Amount', 'Payment', 'Order status', 'Details'];
    const selectStatus = (r) =>
      `<select data-order-status="${r.order_id}" aria-label="Status for order ${r.order_id}">${statusNames.map((s, i) => `<option value="${i + 1}" ${Number(r.status_id) === i + 1 ? 'selected' : ''}>${orderStatusLabel(s, r.order_type)}</option>`).join('')}</select>`;
    const selectPayment = (r) =>
      r.payment_id
        ? `<select data-payment-status="${r.order_id}" aria-label="Payment for order ${r.order_id}">${!['Paid', 'Pending'].includes(r.payment_status) ? '<option value="" selected disabled>Unknown</option>' : ''}${['Pending', 'Paid'].map((s) => `<option ${r.payment_status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>`
        : '<span class="muted">No record</span>';
    paged(
      'adminOrderResults',
      filtered,
      headers,
      (r) => [
        '#' + r.order_id,
        esc(r.name),
        ...(paymentsOnly ? [] : [adminDate(r.order_date)]),
        esc(orderTypeLabel(r.order_type)),
        money(r.final_amount),
        ...(paymentsOnly
          ? [esc(paymentLabel(r.payment_method, r.order_type)), selectPayment(r)]
          : [pill(r.payment_status || 'Unknown'), selectStatus(r)]),
        `<button class="outline" data-order-detail="${r.order_id}">View</button>`,
      ],
      page,
      12,
      (n) => {
        page = n;
        render();
      },
    );
  }
  view().oninput = (e) => {
    if (e.target.id === 'orderSearch') {
      page = 1;
      render();
    }
  };
  view().onchange = async (e) => {
    const t = e.target,
      oid = Number(t.dataset.orderStatus || t.dataset.paymentStatus);
    if (!oid) {
      page = 1;
      render();
      return;
    }
    const row = rows.find((r) => Number(r.order_id) === oid);
    if (!row) return;
    const isPayment = !!t.dataset.paymentStatus,
      previous = isPayment ? row.payment_status : row.status_id,
      value = isPayment ? t.value : Number(t.value);
    if (
      isPayment &&
      value === 'Paid' &&
      !confirm('Confirm payment was actually received for order #' + oid + '?')
    ) {
      render();
      return;
    }
    t.disabled = true;
    try {
      const result = await api(
        adminApi + '/orders/' + oid + '/' + (isPayment ? 'payment' : 'status'),
        'PUT',
        isPayment ? { payment_status: value } : { status_id: value },
      );
      if (isPayment) row.payment_status = value;
      else {
        row.status_id = value;
        row.status_name = statusNames[value - 1];
      }
      if (active === section) {
        render();
        message('notice', result.message, true);
      }
    } catch (err) {
      if (active === section) {
        t.value = previous ?? '';
        t.disabled = false;
        message('notice', err.message);
      }
    }
  };
  view().onclick = (e) => {
    const b = e.target.closest('[data-order-detail]');
    if (b) {
      const r = rows.find((r) => String(r.order_id) === b.dataset.orderDetail);
      if (r) orderDetails(r);
    }
  };
  render();
}

let catalogSection = 'food';
async function adminCatalog(section = 'food') {
  catalogSection = section;
  adminData = await api(adminApi + '/catalog');
  if (active !== 'catalog') return;
  view().innerHTML =
    heading('Menu management', 'Manage food, combos, categories and availability.') +
    `<div class="admin-actionbar"><div class="admin-segments">${[
      ['food', 'Food items'],
      ['deal', 'Combos'],
      ['category', 'Categories'],
    ]
      .map(
        ([k, v]) =>
          `<button class="outline ${catalogSection === k ? 'selected-segment' : ''}" data-catalog-tab="${k}">${v}</button>`,
      )
      .join(
        '',
      )}</div><button class="primary" id="addCatalog">+ Add ${catalogSection === 'category' ? 'category' : catalogSection === 'deal' ? 'combo' : 'food'}</button></div>
    <div id="catalogEditor"></div><div class="admin-toolbar">${adminSearch('catalogSearch', 'Search by name')}</div><div id="catalogResults"></div>`;
  const isCategory = catalogSection === 'category',
    isFood = catalogSection === 'food';
  let page = 1;
  function render() {
    const q = $('catalogSearch').value.trim().toLowerCase();
    if (isCategory) {
      const filtered = adminData.categories.filter((c) => adminMatches(c, q, ['category_name']));
      paged(
        'catalogResults',
        filtered,
        ['Category', 'Food items', 'Action'],
        (c) => [
          esc(c.category_name),
          adminData.food.filter((f) => f.category_id === c.category_id).length,
          `<button class="outline" data-edit-category="${c.category_id}">Edit</button>`,
        ],
        page,
        15,
        (n) => {
          page = n;
          render();
        },
      );
    } else {
      const key = isFood ? 'food' : 'deals',
        pk = isFood ? 'food_id' : 'deal_id',
        name = isFood ? 'food_name' : 'deal_name';
      const filtered = adminData[key].filter((f) => adminMatches(f, q, [name, 'category_name']));
      paged(
        'catalogResults',
        filtered,
        ['Item', ...(isFood ? ['Category'] : []), 'Price', 'Availability', 'Actions'],
        (f) => [
          esc(f[name]),
          ...(isFood ? [esc(f.category_name)] : []),
          money(isFood ? f.price : f.deal_price),
          pill(f.availability_status),
          `<div class="admin-inline"><button class="outline" data-edit-item="${f[pk]}">Edit</button> ${f.availability_status === 'Available' ? `<button class="outline danger" data-remove-item="${f[pk]}">Remove</button>` : '<span class="muted small">Edit to restore</span>'}</div>`,
        ],
        page,
        15,
        (n) => {
          page = n;
          render();
        },
      );
    }
  }
  $('addCatalog').onclick = () => (isCategory ? editCategory(null) : editCatalog(null));
  view().oninput = (e) => {
    if (e.target.id === 'catalogSearch') {
      page = 1;
      render();
    }
  };
  view().onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.catalogTab) {
      try {
        await adminCatalog(b.dataset.catalogTab);
      } catch (err) {
        message('notice', err.message);
      }
      return;
    }
    if (b.dataset.editCategory) {
      editCategory(Number(b.dataset.editCategory));
      return;
    }
    if (b.dataset.editItem) {
      editCatalog(Number(b.dataset.editItem));
      return;
    }
    if (b.dataset.removeItem) {
      if (!confirm('Remove this item from the customer menu? Existing orders will be kept.'))
        return;
      b.disabled = true;
      try {
        const r = await api(adminApi + '/' + catalogSection + '/' + b.dataset.removeItem, 'DELETE');
        if (active === 'catalog') {
          await adminCatalog(catalogSection);
          message('notice', r.message, true);
        }
      } catch (err) {
        b.disabled = false;
        message('notice', err.message);
      }
    }
  };
  render();
}
function openEditor(markup) {
  $('catalogEditor').innerHTML = markup;
  $('catalogEditor').scrollIntoView({ behavior: 'auto', block: 'nearest' });
  $('cancelCatalog').onclick = () => {
    $('catalogEditor').innerHTML = '';
  };
}
function editCategory(id) {
  const c = adminData.categories.find((c) => c.category_id === id);
  openEditor(
    `<form class="panel admin-editor" id="categoryForm"><h3>${c ? 'Edit category' : 'Add category'}</h3><label>Category name<input required maxlength="100" id="categoryName" value="${esc(c?.category_name || '')}"></label><div class="admin-inline"><button class="primary" type="submit">Save category</button><button class="outline" id="cancelCatalog" type="button">Cancel</button></div><p class="message" role="status" id="editorMessage"></p></form>`,
  );
  $('categoryForm').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.submitter;
    if (b) b.disabled = true;
    try {
      const r = await api(adminApi + '/categories' + (c ? '/' + id : ''), c ? 'PUT' : 'POST', {
        category_name: $('categoryName').value,
      });
      if (active === 'catalog') {
        await adminCatalog('category');
        message('notice', r.message, true);
      }
    } catch (err) {
      if ($('editorMessage')) message('editorMessage', err.message);
    } finally {
      if (b) b.disabled = false;
    }
  };
}
async function preparePhoto(file) {
  if (
    !file ||
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error('Select a JPG, PNG or WebP photo under 10 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob || blob.size > 1024 * 1024) throw Error('Photo is too large after compression.');
    return blob;
  } finally {
    bitmap.close();
  }
}
async function uploadPhoto(file) {
  const blob = await preparePhoto(file);
  const r = await fetch(adminApi + '/photo', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + sessionStorage.getItem(key),
      'Content-Type': 'image/jpeg',
    },
    body: blob,
  });
  let data;
  try {
    data = await r.json();
  } catch {
    throw Error('Photo upload failed.');
  }
  if (!r.ok) throw Error(data.message || 'Photo upload failed.');
  return data.image_url;
}
function editCatalog(id) {
  const section = catalogSection,
    isFood = section === 'food',
    list = isFood ? adminData.food : adminData.deals;
  const f = list.find((x) => x[isFood ? 'food_id' : 'deal_id'] === id),
    name = f?.[isFood ? 'food_name' : 'deal_name'] || '';
  const photo = photoPath(name, f?.image_url);
  openEditor(`<form class="panel admin-editor" id="itemForm"><h3>${f ? 'Edit' : 'Add'} ${isFood ? 'food item' : 'combo'}</h3>
    <div class="formgrid"><label>Name<input required maxlength="100" id="itemName" value="${esc(name)}"></label><label>Price (Rs)<input type="number" min="0" max="1000000" step="1" required id="itemPrice" value="${esc(f?.[isFood ? 'price' : 'deal_price'] ?? '')}"></label>
    ${isFood ? `<label>Category<select id="itemCategory" required><option value="">Select category</option>${adminData.categories.map((c) => `<option value="${c.category_id}" ${f?.category_id === c.category_id ? 'selected' : ''}>${esc(c.category_name)}</option>`).join('')}</select></label>` : ''}
    <label>Availability<select id="itemAvailability">${['Available', 'Unavailable'].map((s) => `<option ${f?.availability_status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div>
    <label>Description<textarea id="itemDesc" maxlength="255">${esc(f?.[isFood ? 'description' : 'deal_description'] || '')}</textarea></label>
    <div class="admin-photo-field">${photo ? `<img id="photoPreview" src="${esc(photo)}" alt="Current menu photo">` : ''}<label>Food photo<input type="file" accept="image/jpeg,image/png,image/webp" id="itemPhoto"><small class="muted">JPG, PNG or WebP. Choose a new photo only if needed.</small></label></div>
    <div class="admin-inline"><button class="primary" type="submit">Save item</button><button class="outline" type="button" id="cancelCatalog">Cancel</button></div><p class="message" role="status" id="editorMessage"></p></form>`);
  let savedPhoto = photo || null;
  $('itemForm').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.submitter;
    if (b) b.disabled = true;
    try {
      const body = {
        name: $('itemName').value,
        price: Number($('itemPrice').value),
        description: $('itemDesc').value,
        availability_status: $('itemAvailability').value,
      };
      if (isFood) body.category_id = Number($('itemCategory').value);
      const fileInput = $('itemPhoto'),
        file = fileInput.files[0];
      if (file) {
        message('editorMessage', 'Uploading photo…');
        savedPhoto = await uploadPhoto(file);
        fileInput.value = '';
      }
      body.image_url = savedPhoto;
      const r = await api(adminApi + '/' + section + (f ? '/' + id : ''), f ? 'PUT' : 'POST', body);
      if (active === 'catalog') {
        await adminCatalog(section);
        message('notice', r.message, true);
      }
    } catch (err) {
      if ($('editorMessage')) message('editorMessage', err.message);
    } finally {
      if (b) b.disabled = false;
    }
  };
}

async function customers() {
  const rows = await api(adminApi + '/customers');
  if (active !== 'customers') return;
  let page = 1;
  view().innerHTML =
    heading('Customers', 'Review customer accounts and order histories.') +
    `<div class="admin-toolbar">${adminSearch('customerSearch', 'Name, email or phone')}${adminField(
      'accountFilter',
      'Account',
      [
        ['', 'All customers'],
        ['Active', 'Active'],
        ['Disabled', 'Disabled'],
        ['No login', 'No login'],
      ],
    )}</div><div id="customerResults"></div><div id="customerHistory"></div>`;
  function render() {
    const q = $('customerSearch').value.trim().toLowerCase(),
      filter = $('accountFilter').value;
    const filtered = rows.filter(
      (r) =>
        (!filter || r.account === filter) &&
        adminMatches(r, q, ['customer_id', 'customer_name', 'email', 'phone']),
    );
    paged(
      'customerResults',
      filtered,
      ['ID', 'Name', 'Email', 'Contact', 'Account', 'Orders', 'History'],
      (r) => [
        r.customer_id,
        esc(r.customer_name),
        esc(r.email || '—'),
        esc(r.phone || '—'),
        esc(r.account),
        r.orders,
        `<button class="outline" data-customer-history="${r.customer_id}">View</button>`,
      ],
      page,
      12,
      (n) => {
        page = n;
        render();
      },
    );
  }
  view().oninput = (e) => {
    if (e.target.id === 'customerSearch') {
      page = 1;
      render();
    }
  };
  view().onchange = () => {
    page = 1;
    render();
  };
  view().onclick = async (e) => {
    const b = e.target.closest('[data-customer-history]');
    if (!b) return;
    const cid = Number(b.dataset.customerHistory);
    const customer = rows.find((r) => Number(r.customer_id) === cid);
    if (!customer) return;
    b.disabled = true;
    try {
      const history = await api(adminApi + '/customers/' + cid + '/orders');
      if (active !== 'customers') return;
      $('customerHistory').innerHTML =
        `<section class="panel admin-editor"><div class="admin-actionbar"><h3>Orders · ${esc(customer.customer_name)}</h3><button class="outline" id="closeHistory">Close</button></div>${table(
          ['Order', 'Date', 'Type', 'Items', 'Amount', 'Payment', 'Status'],
          history.map((r) => [
            '#' + r.order_id,
            adminDate(r.order_date),
            esc(orderTypeLabel(r.order_type)),
            esc(r.items || '—'),
            money(r.final_amount),
            pill(r.payment_status || 'Unknown'),
            pill(orderStatusLabel(r.status_name, r.order_type)),
          ]),
        )}</section>`;
      $('closeHistory').onclick = () => {
        $('customerHistory').innerHTML = '';
      };
      $('customerHistory').scrollIntoView({ block: 'nearest' });
    } catch (err) {
      message('notice', err.message);
    } finally {
      b.disabled = false;
    }
  };
  render();
}
async function adminFeedback() {
  const rows = await api(adminApi + '/feedback');
  if (active !== 'feedback') return;
  const average = rows.length
    ? (rows.reduce((s, r) => s + Number(r.rating), 0) / rows.length).toFixed(1)
    : '—';
  let page = 1;
  view().innerHTML =
    heading('Customer feedback', 'Read ratings and reviews.') +
    `<div class="stats admin-stats">${statsCard('Average rating', average === '—' ? average : average + '/5')}${statsCard('Total reviews', rows.length)}</div><div class="admin-toolbar">${adminSearch('feedbackSearch', 'Customer or comment')}${adminField('ratingFilter', 'Rating', [['', 'All ratings'], ...[5, 4, 3, 2, 1].map((n) => [String(n), n + ' / 5'])])}</div><div id="feedbackResults"></div>`;
  function render() {
    const q = $('feedbackSearch').value.trim().toLowerCase(),
      rating = $('ratingFilter').value;
    const filtered = rows.filter(
      (r) =>
        (!rating || Number(r.rating) === Number(rating)) &&
        adminMatches(r, q, ['customer_name', 'comments']),
    );
    paged(
      'feedbackResults',
      filtered,
      ['Customer', 'Date', 'Rating', 'Comments'],
      (r) => [
        esc(r.customer_name),
        adminDate(r.feedback_date),
        esc(r.rating) + '/5',
        esc(r.comments),
      ],
      page,
      15,
      (n) => {
        page = n;
        render();
      },
    );
  }
  view().oninput = (e) => {
    if (e.target.id === 'feedbackSearch') {
      page = 1;
      render();
    }
  };
  view().onchange = () => {
    page = 1;
    render();
  };
  render();
}
async function reports() {
  view().innerHTML =
    heading('Sales reports', 'Daily and monthly order value and recorded paid revenue.') +
    `<div class="admin-toolbar">${adminField('reportPeriod', 'Period', [
      ['daily', 'Last 30 days'],
      ['monthly', 'Last 12 months'],
    ])}<button class="outline" id="downloadReport" disabled>Download CSV</button></div><div id="reportResults"></div>`;
  let current = [];
  async function load() {
    const period = $('reportPeriod').value;
    $('downloadReport').disabled = true;
    $('reportResults').innerHTML = '<p class="muted">Loading report…</p>';
    try {
      const data = await api(adminApi + '/reports?period=' + period);
      if (active !== 'reports' || $('reportPeriod').value !== period) return;
      current = dateSeries(data.rows, data.today, period === 'monthly');
      const total = adminTotal(current);
      $('reportResults').innerHTML =
        `<div class="stats admin-stats">${statsCard('Orders', total.orders)}${statsCard('Non-cancelled order value', money(total.order_value))}${statsCard('Paid revenue', money(total.paid_value))}</div>
        <section class="panel admin-editor"><h3>Recorded paid revenue · ${period === 'daily' ? 'last 12 days' : 'last 12 months'}</h3>${bars(current.slice(-12), 'paid_value', 'period', money)}</section>
        ${table(
          ['Period', 'Orders', 'Order value', 'Paid revenue'],
          current
            .slice()
            .reverse()
            .map((r) => [esc(r.period), esc(r.orders), money(r.order_value), money(r.paid_value)]),
        )}
        <p class="muted small">Order value and paid revenue exclude cancelled orders. Payments are recorded manually, not collected online.</p>`;
      $('downloadReport').disabled = false;
    } catch (err) {
      if (active === 'reports') {
        $('reportResults').innerHTML = '';
        message('notice', err.message);
      }
    }
  }
  $('reportPeriod').onchange = load;
  $('downloadReport').onclick = () => {
    const csv = [
      'Period,Orders,Order value (PKR),Paid revenue (PKR)',
      ...current.map((r) =>
        [
          r.period,
          Number(r.orders || 0),
          Number(r.order_value || 0),
          Number(r.paid_value || 0),
        ].join(','),
      ),
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })),
      a = document.createElement('a');
    a.href = url;
    a.download = 'BiteX-' + $('reportPeriod').value + '-sales.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  await load();
}
