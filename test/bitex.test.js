'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { createApp } = require('../server');
const { createDatabase } = require('../src/db');

test('Sequelize maps the existing SQL Server schema without synchronizing it', async () => {
  const db = createDatabase({ DB_PASSWORD: 'not-a-real-password', DB_HOST: 'localhost' });
  try {
    assert.equal(db.sequelize.getDialect(), 'mssql');
    assert.equal(db.models.Food.getTableName().tableName, 'food_items');
    assert.equal(db.models.Order.getTableName().schema, 'dbo');
    assert.equal(db.models.Food.associations.category.target, db.models.Category);
    assert.equal(db.models.User.primaryKeyAttribute, 'user_id');
    assert.equal(db.models.Order.primaryKeyAttribute, 'order_id');
    const sql = db.sequelize.dialect.queryGenerator.selectQuery(
      db.models.Food.getTableName(),
      {
        where: { availability_status: 'Available' },
        attributes: ['food_id', 'food_name'],
      },
      db.models.Food,
    );
    assert.match(sql, /\[dbo\]\.\[food_items\]/);
    assert.match(sql, /Available/);
  } finally {
    await db.sequelize.close();
  }
});

test('HTTP API, role protection and order/menu/admin behavior with simulated database', async (t) => {
  const secret = 'test-only-secret-with-at-least-32-characters';
  const hash = await bcrypt.hash('test-password-123', 4);
  const accounts = [
    {
      user_id: 1,
      full_name: 'Admin',
      email: 'admin@example.invalid',
      role: 'admin',
      customer_id: null,
      is_active: true,
      password_hash: hash,
    },
    {
      user_id: 2,
      full_name: 'Customer',
      email: 'customer@example.invalid',
      role: 'customer',
      customer_id: 12,
      is_active: true,
      password_hash: hash,
    },
  ];
  const food = {
    food_id: 1,
    food_name: 'Burger',
    price: 300,
    category_id: 1,
    category: { category_name: 'Fast Food' },
    availability_status: 'Available',
  };
  const combo = {
    deal_id: 1,
    deal_name: 'Burger Combo',
    deal_price: 500,
    availability_status: 'Available',
  };
  const commits = [],
    calls = [],
    orders = [],
    payments = [],
    created = [];
  let customerSeq = 20,
    userSeq = 10,
    orderSeq = 100;
  const db = {
    sequelize: {
      authenticate: async () => {},
      transaction: async (fn) => {
        const tx = {};
        try {
          const r = await fn(tx);
          commits.push(true);
          return r;
        } catch (err) {
          commits.push(false);
          throw err;
        }
      },
    },
    models: {
      User: {
        findOne: async ({ where }) =>
          accounts.find((x) => Object.entries(where).every(([k, v]) => x[k] === v)) || null,
        create: async (x) => {
          const o = { ...x, user_id: userSeq++ };
          accounts.push(o);
          return o;
        },
      },
      Customer: { create: async (x) => ({ ...x, customer_id: customerSeq++ }) },
      Contact: {
        create: async (x) => x,
        update: async (x, opt) => {
          calls.push(['contact', x, opt]);
          return [1];
        },
      },
      Food: {
        findAll: async () => [food],
        findByPk: async () => food,
        findOne: async ({ where }) => (where.food_id === 1 ? food : null),
        create: async (x) => {
          created.push(x);
          return x;
        },
        update: async (x, opt) => {
          calls.push(['food', x, opt]);
          return [1];
        },
      },
      Combo: {
        findAll: async () => [combo],
        findOne: async ({ where }) => (where.deal_id === 1 ? combo : null),
        create: async (x) => {
          created.push(x);
          return x;
        },
        update: async (x, opt) => {
          calls.push(['combo', x, opt]);
          return [1];
        },
      },
      Category: {
        findAll: async () => [{ category_id: 1, category_name: 'Fast Food' }],
        findOne: async () => null,
        findByPk: async () => ({ category_id: 1 }),
        create: async (x) => {
          created.push(x);
          return x;
        },
        update: async () => [1],
      },
      Order: {
        create: async (x, opt) => {
          assert.ok(opt.transaction);
          const o = { ...x, order_id: orderSeq++ };
          orders.push(o);
          return o;
        },
        update: async (x, opt) => {
          calls.push(['order', x, opt]);
          return [1];
        },
      },
      OrderItem: {
        create: async (x, opt) => {
          assert.ok(opt.transaction);
          created.push(x);
          return x;
        },
      },
      OrderCombo: {
        create: async (x, opt) => {
          assert.ok(opt.transaction);
          created.push(x);
          return x;
        },
      },
      Payment: {
        create: async (x, opt) => {
          assert.ok(opt.transaction);
          payments.push(x);
          return x;
        },
        findOne: async () => ({ update: async (x) => calls.push(['payment', x]) }),
      },
      Feedback: {
        create: async (x) => {
          created.push(x);
          return x;
        },
      },
    },
    select: async (q, replacements = {}) => {
      calls.push(['select', q, replacements]);
      if (q.includes('AS today')) return [{ today: '2026-12-24' }];
      if (q.includes('AS customers'))
        return [{ customers: 1, orders: 4, paid_value: 100, order_value: 900 }];
      if (q.includes('AS period'))
        return [{ period: '2026-12-24', orders: 4, paid_value: 100, order_value: 900 }];
      return [];
    },
  };
  const dir = await fs.mkdtemp(path.join(__dirname, 'assets-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const server = createApp(db, secret, dir).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const token = (id) =>
    jwt.sign({}, secret, {
      algorithm: 'HS256',
      subject: String(id),
      issuer: 'quickbite',
      audience: 'quickbite-web',
      expiresIn: '1h',
    });
  const customer = token(2),
    admin = token(1);
  async function request(url, method = 'GET', body, auth, raw = false) {
    const headers = {
      ...(auth ? { Authorization: 'Bearer ' + auth } : {}),
      ...(body == null ? {} : { 'Content-Type': raw ? 'image/jpeg' : 'application/json' }),
    };
    const res = await fetch(base + url, {
      method,
      headers,
      ...(body == null ? {} : { body: raw ? body : JSON.stringify(body) }),
    });
    return { status: res.status, data: await res.json() };
  }
  const A = '/api/bitex/admin',
    C = '/api/bitex/customer';
  assert.equal((await request(A + '/overview')).status, 401);
  assert.equal((await request(A + '/overview', 'GET', null, customer)).status, 403);
  assert.equal((await request(C + '/menu', 'GET', null, admin)).status, 403);
  assert.equal((await request('/menu', 'GET', null, admin)).status, 404);
  assert.equal((await request('/health')).status, 200);
  // Swagger serves local UI assets and a complete, role-protected OpenAPI contract.
  const docPage = await fetch(base + '/api-docs/');
  assert.equal(docPage.status, 200);
  assert.match(await docPage.text(), /BiteX API Documentation/);
  const swaggerBundle = await fetch(base + '/api-docs/swagger-ui-bundle.js');
  assert.equal(swaggerBundle.status, 200);
  await swaggerBundle.arrayBuffer();
  const swaggerInit = await fetch(base + '/api-docs/swagger-ui-init.js');
  assert.equal(swaggerInit.status, 200);
  assert.match(await swaggerInit.text(), /\/api-docs\.json/);
  const docs = await request('/api-docs.json');
  assert.equal(docs.status, 200);
  assert.equal(docs.data.openapi, '3.0.3');
  assert.equal(Object.values(docs.data.paths).reduce((n, path) => n + Object.keys(path).length, 0), 26);
  assert.deepEqual(docs.data.security, [{ bearerAuth: [] }]);
  assert.deepEqual(docs.data.paths['/api/auth/login'].post.security, []);
  assert.deepEqual(docs.data.paths['/health'].get.security, []);
  assert.equal(docs.data.paths[A + '/overview'].get.security, undefined);
  assert.equal(docs.data.components.securitySchemes.bearerAuth.scheme, 'bearer');

  const login = await request('/api/auth/login', 'POST', {
    email: accounts[1].email,
    password: 'test-password-123',
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.role, 'customer');
  assert.equal(login.data.user.password_hash, undefined);
  const signup = await request('/api/auth/signup', 'POST', {
    full_name: 'New customer',
    email: 'new@example.invalid',
    password: 'new-password-123',
  });
  assert.equal(signup.status, 201);
  assert.equal(signup.data.user.role, 'customer');
  assert.equal((await request('/api/auth/me', 'GET', null, signup.data.token)).status, 200);
  const menu = await request(C + '/menu', 'GET', null, customer);
  assert.equal(menu.status, 200);
  assert.equal(menu.data.foods[0].category_name, 'Fast Food');
  for (const order_type of ['Delivery', 'Takeaway'])
    for (const payment_method of ['Cash', 'Card']) {
      const body = {
        items: [
          { type: 'food', id: 1, quantity: 2 },
          { type: 'deal', id: 1, quantity: 1 },
        ],
        phone: '03001234567',
        payment_method,
        order_type,
        delivery_address: 'Sample street number 12',
        discount_id: null,
      };
      const r = await request(C + '/orders', 'POST', body, customer);
      assert.equal(r.status, 201);
      assert.equal(r.data.total, 1100);
      assert.equal(r.data.payment_status, 'Pending');
      assert.equal(
        orders.at(-1).delivery_address,
        order_type === 'Takeaway' ? null : body.delivery_address,
      );
      assert.equal(orders.at(-1).customer_id, 12);
    }
  assert.equal(payments.length, 4);
  assert.equal(commits.filter(Boolean).length, 5);
  const invalid = {
    items: [{ type: 'food', id: 1, quantity: 1 }],
    phone: '03001234567',
    payment_method: 'Cash',
    order_type: 'Delivery',
  };
  assert.equal((await request(C + '/orders', 'POST', invalid, customer)).status, 400);
  assert.equal(
    (
      await request(
        C + '/orders',
        'POST',
        { ...invalid, order_type: 'Takeaway', discount_id: 1 },
        customer,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await request(
        C + '/orders',
        'POST',
        { ...invalid, order_type: 'Takeaway', items: [{ type: 'food', id: 999, quantity: 1 }] },
        customer,
      )
    ).status,
    400,
  );
  assert.equal(commits.at(-1), false);
  assert.equal((await request(C + '/orders', 'GET', null, customer)).status, 200);
  assert.equal(calls.at(-1)[2].cid, 12);
  assert.equal(
    (await request(C + '/feedback', 'POST', { rating: 5, comments: 'Great' }, customer)).status,
    201,
  );

  assert.equal((await request(A + '/overview', 'GET', null, admin)).status, 200);
  for (const period of ['daily', 'monthly'])
    assert.equal((await request(A + '/reports?period=' + period, 'GET', null, admin)).status, 200);
  assert.equal((await request(A + '/reports?period=invalid', 'GET', null, admin)).status, 400);
  assert.equal((await request(A + '/orders', 'GET', null, admin)).status, 200);
  assert.equal(
    (await request(A + '/orders/104/status', 'PUT', { status_id: 3 }, admin)).status,
    200,
  );
  assert.equal(
    (await request(A + '/orders/104/status', 'PUT', { status_id: 9 }, admin)).status,
    400,
  );
  assert.equal(
    (await request(A + '/orders/104/payment', 'PUT', { payment_status: 'Paid' }, admin)).status,
    200,
  );
  assert.equal(
    (await request(A + '/orders/104/payment', 'PUT', { payment_status: 'Invalid' }, admin)).status,
    400,
  );
  assert.equal((await request(A + '/catalog', 'GET', null, admin)).status, 200);
  const item = {
    name: 'Test Food',
    price: 350,
    description: 'Test item',
    category_id: 1,
    availability_status: 'Available',
    image_url: null,
  };
  for (const type of ['food', 'deal']) {
    assert.equal((await request(A + '/' + type, 'POST', item, admin)).status, 201);
    assert.equal((await request(A + '/' + type + '/4', 'PUT', item, admin)).status, 200);
    assert.equal((await request(A + '/' + type + '/4', 'DELETE', null, admin)).status, 200);
    assert.equal(calls.at(-1)[1].availability_status, 'Unavailable');
  }
  assert.equal((await request(A + '/food', 'POST', { ...item, price: -1 }, admin)).status, 400);
  assert.equal(
    (
      await request(
        A + '/food',
        'POST',
        { ...item, image_url: 'https://example.invalid/photo.svg' },
        admin,
      )
    ).status,
    400,
  );
  assert.equal(
    (await request(A + '/categories', 'POST', { category_name: 'Test category' }, admin)).status,
    201,
  );
  assert.equal(
    (await request(A + '/categories/4', 'PUT', { category_name: 'Edited category' }, admin)).status,
    200,
  );
  const invalidPhoto = Buffer.from('not a jpeg');
  assert.equal((await request(A + '/photo', 'POST', invalidPhoto, admin, true)).status, 400);
  // A synthetic JPEG marker fixture exercises the upload path; not a visual quality test.
  const jpeg = Buffer.alloc(30);
  jpeg[0] = 255;
  jpeg[1] = 216;
  jpeg[2] = 255;
  jpeg[28] = 255;
  jpeg[29] = 217;
  const upload = await request(A + '/photo', 'POST', jpeg, admin, true);
  assert.equal(upload.status, 201);
  assert.match(upload.data.image_url, /^\/bitex-assets\/uploads\/[a-f0-9-]+\.jpg$/);
  assert.equal((await fetch(base + upload.data.image_url)).status, 200);
  for (const route of ['/customers', '/customers/12/orders', '/feedback'])
    assert.equal((await request(A + route, 'GET', null, admin)).status, 200);
});
