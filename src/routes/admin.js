'use strict';
const express = require('express');
const { Op } = require('sequelize');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { bad, notFound, isId, readId } = require('../http');
const reports = require('../reports');

module.exports = function adminRoutes(db, assetDir) {
  const router = express.Router();
  const { Food, Category, Combo, Order, Payment } = db.models;

  router.get('/overview', async (req, res) => res.json(await reports.overview(db)));
  router.get('/reports', async (req, res) => {
    const period = req.query.period || 'daily';
    if (!['daily', 'monthly'].includes(period)) throw bad('Invalid report period.');
    res.json(await reports.sales(db, period));
  });
  router.get('/orders', async (req, res) => res.json(await reports.adminOrders(db)));
  router.put('/orders/:id/status', async (req, res) => {
    const order_id = readId(req.params.id),
      status_id = req.body?.status_id;
    if (![1, 2, 3, 4].includes(status_id)) throw bad('Invalid order status.');
    const [changed] = await Order.update({ status_id }, { where: { order_id } });
    if (!changed) throw notFound('Order not found.');
    res.json({ message: 'Order status updated.' });
  });
  router.put('/orders/:id/payment', async (req, res) => {
    const order_id = readId(req.params.id),
      payment_status = req.body?.payment_status;
    if (!['Paid', 'Pending'].includes(payment_status)) throw bad('Select Paid or Pending.');
    const latest = await Payment.findOne({ where: { order_id }, order: [['payment_id', 'DESC']] });
    if (!latest) throw notFound('No payment record exists for this order.');
    await latest.update({ payment_status });
    res.json({ message: 'Payment record updated.' });
  });

  router.get('/catalog', async (req, res) => {
    const [foodRows, categories, deals] = await Promise.all([
      Food.findAll({
        include: [
          { model: Category, as: 'category', attributes: ['category_name'], required: true },
        ],
        order: [['food_id', 'ASC']],
        raw: true,
        nest: true,
      }),
      Category.findAll({ order: [['category_name', 'ASC']], raw: true }),
      Combo.findAll({ order: [['deal_id', 'ASC']], raw: true }),
    ]);
    res.json({
      food: foodRows.map(({ category, ...food }) => ({
        ...food,
        category_name: category.category_name,
      })),
      categories,
      deals,
    });
  });

  // Uploaded assets are stored under the dedicated image folder, with generated names.
  async function validateImage(url) {
    if (url == null || url === '') return null;
    if (
      typeof url !== 'string' ||
      !/^\/bitex-assets\/(?:food\/[a-z0-9-]+\.webp|uploads\/[0-9a-f-]{36}\.jpg)$/.test(url)
    )
      throw bad('Invalid photo.');
    const local = path.join(assetDir, url.slice('/bitex-assets/'.length));
    try {
      if (!(await fs.stat(local)).isFile()) throw Error();
    } catch {
      throw bad('Photo file not found. Please upload again.');
    }
    return url;
  }
  router.post('/photo', express.raw({ type: 'image/jpeg', limit: '1mb' }), async (req, res) => {
    const bytes = req.body;
    if (
      !Buffer.isBuffer(bytes) ||
      bytes.length < 20 ||
      bytes.length > 1024 * 1024 ||
      bytes[0] !== 255 ||
      bytes[1] !== 216 ||
      bytes[2] !== 255 ||
      bytes.at(-2) !== 255 ||
      bytes.at(-1) !== 217
    )
      throw bad('Upload a valid JPEG photo under 1 MB.');
    const dir = path.join(assetDir, 'uploads');
    await fs.mkdir(dir, { recursive: true });
    const filename = randomUUID() + '.jpg';
    await fs.writeFile(path.join(dir, filename), bytes, { flag: 'wx' });
    res.status(201).json({ image_url: '/bitex-assets/uploads/' + filename });
  });
  async function catalogInput(body, isFood) {
    const { name, price, description, category_id, availability_status, image_url } = body || {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.trim().length > 100 ||
      !Number.isInteger(price) ||
      price < 0 ||
      price > 1000000 ||
      typeof description !== 'string' ||
      description.length > 255 ||
      !['Available', 'Unavailable'].includes(availability_status) ||
      (isFood && !isId(category_id))
    )
      throw bad('Check the item name, price, category and availability.');
    if (isFood && !(await Category.findByPk(category_id))) throw bad('Category not found.');
    return {
      name: name.trim(),
      price,
      description,
      category_id,
      availability_status,
      image_url: await validateImage(image_url),
    };
  }
  // Food items and combos share the same validation and CRUD workflow.
  function registerCatalog(isFood) {
    const Model = isFood ? Food : Combo;
    const pk = isFood ? 'food_id' : 'deal_id';
    const name = isFood ? 'food_name' : 'deal_name';
    const price = isFood ? 'price' : 'deal_price';
    const description = isFood ? 'description' : 'deal_description';
    const route = isFood ? '/food' : '/deal';
    async function save(req, res, edit) {
      const itemId = edit ? readId(req.params.id) : null;
      const data = await catalogInput(req.body, isFood);
      const duplicate = { [name]: data.name };
      if (edit) duplicate[pk] = { [Op.ne]: itemId };
      if (await Model.findOne({ where: duplicate }))
        throw bad('An item with this name already exists.');
      const values = {
        [name]: data.name,
        [price]: data.price,
        [description]: data.description,
        availability_status: data.availability_status,
        image_url: data.image_url,
        ...(isFood ? { category_id: data.category_id } : {}),
      };
      if (edit) {
        const [changed] = await Model.update(values, { where: { [pk]: itemId } });
        if (!changed) throw notFound('Item not found.');
      } else await Model.create(values);
      res.status(edit ? 200 : 201).json({ message: edit ? 'Item updated.' : 'Item added.' });
    }
    router.post(route, (req, res) => save(req, res, false));
    router.put(route + '/:id', (req, res) => save(req, res, true));
    router.delete(route + '/:id', async (req, res) => {
      const itemId = readId(req.params.id);
      // Removal hides the item; historical order rows are not deleted.
      const [changed] = await Model.update(
        { availability_status: 'Unavailable' },
        { where: { [pk]: itemId } },
      );
      if (!changed) throw notFound('Item not found.');
      res.json({ message: 'Item removed from the customer menu. Historical orders preserved.' });
    });
  }
  registerCatalog(true);
  registerCatalog(false);

  async function saveCategory(req, res, edit) {
    const category_id = edit ? readId(req.params.id) : null;
    const name = req.body?.category_name;
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 100)
      throw bad('Enter a category name (1–100 characters).');
    const category_name = name.trim(),
      where = { category_name };
    if (edit) where.category_id = { [Op.ne]: category_id };
    if (await Category.findOne({ where })) throw bad('Category already exists.');
    if (edit) {
      const [changed] = await Category.update({ category_name }, { where: { category_id } });
      if (!changed) throw notFound('Category not found.');
    } else await Category.create({ category_name });
    res.status(edit ? 200 : 201).json({ message: edit ? 'Category updated.' : 'Category added.' });
  }
  router.post('/categories', (req, res) => saveCategory(req, res, false));
  router.put('/categories/:id', (req, res) => saveCategory(req, res, true));
  router.get('/customers', async (req, res) => res.json(await reports.customers(db)));
  router.get('/customers/:id/orders', async (req, res) =>
    res.json(await reports.adminOrders(db, readId(req.params.id))),
  );
  router.get('/feedback', async (req, res) => res.json(await reports.feedback(db)));
  return router;
};
