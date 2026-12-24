'use strict';
const express = require('express');
const { bad, isId } = require('../http');
const { customerOrders } = require('../reports');

module.exports = function customerRoutes(db) {
  const router = express.Router();
  const { Food, Combo, Category, Contact, Order, OrderItem, OrderCombo, Payment, Feedback } =
    db.models;

  router.get('/menu', async (req, res) => {
    const [foodRows, deals] = await Promise.all([
      Food.findAll({
        where: { availability_status: 'Available' },
        include: [
          { model: Category, as: 'category', attributes: ['category_name'], required: true },
        ],
        order: [['food_id', 'ASC']],
        raw: true,
        nest: true,
      }),
      Combo.findAll({
        where: { availability_status: 'Available' },
        order: [['deal_id', 'ASC']],
        raw: true,
      }),
    ]);
    res.json({
      foods: foodRows.map(({ category, ...food }) => ({
        ...food,
        category_name: category.category_name,
      })),
      deals,
    });
  });

  router.get('/orders', async (req, res) =>
    res.json(await customerOrders(db, req.user.customer_id)),
  );
  router.post('/orders', async (req, res) => {
    const { items, discount_id, phone, payment_method, order_type, delivery_address } =
      req.body || {};
    if (!['Delivery', 'Takeaway'].includes(order_type))
      throw bad('Choose Home Delivery or Takeaway.');
    const address =
      order_type === 'Delivery' && typeof delivery_address === 'string'
        ? delivery_address.trim()
        : null;
    if (order_type === 'Delivery' && (!address || address.length < 5 || address.length > 300))
      throw bad('Enter a delivery address of 5 to 300 characters.');
    if (!['Cash', 'Card'].includes(payment_method))
      throw bad('Choose Cash or Card as your payment method.');
    if (
      !Array.isArray(items) ||
      !items.length ||
      items.length > 50 ||
      typeof phone !== 'string' ||
      !/^\+?[0-9 ()-]{7,20}$/.test(phone)
    )
      throw bad('Add items and enter a valid phone number.');
    const unique = new Set();
    let count = 0;
    for (const i of items) {
      const key = i && i.type + ':' + i.id;
      if (
        !i ||
        !['food', 'deal'].includes(i.type) ||
        !isId(i.id) ||
        !Number.isInteger(i.quantity) ||
        i.quantity < 1 ||
        i.quantity > 20 ||
        unique.has(key)
      )
        throw bad('Invalid cart item.');
      unique.add(key);
      count += i.quantity;
    }
    if (count > 100) throw bad('Invalid order.');
    if (discount_id != null) throw bad('Discounts are not available.');
    const customer_id = req.user.customer_id;

    // All writes are atomic; a failed item/payment rolls back the whole order.
    const result = await db.sequelize.transaction(async (transaction) => {
      const lines = [];
      let total = 0;
      for (const i of items) {
        const food = i.type === 'food';
        const record = await (food ? Food : Combo).findOne({
          where: { [food ? 'food_id' : 'deal_id']: i.id, availability_status: 'Available' },
          transaction,
        });
        if (!record) throw bad('An item is no longer available.');
        const price = food ? record.price : record.deal_price;
        if (!Number.isSafeInteger(price) || price < 0) throw bad('Invalid menu price.');
        const subtotal = price * i.quantity;
        total += subtotal;
        lines.push({ ...i, subtotal });
      }
      if (total > 2147483647) throw bad('Order total is too high.');
      await Contact.update({ phone }, { where: { customer_id }, transaction });
      const data = {
        customer_id,
        status_id: 1,
        discount_name: 'No Discount',
        discount_amount: 0,
        final_amount: total,
        order_type,
        delivery_address: address,
        contact_phone: phone,
      };
      const order = await Order.create(data, { transaction, fields: Object.keys(data) });
      for (const line of lines) {
        const fields = {
          order_id: order.order_id,
          quantity: line.quantity,
          total_price: line.subtotal,
        };
        if (line.type === 'food')
          await OrderItem.create({ ...fields, food_id: line.id }, { transaction });
        else await OrderCombo.create({ ...fields, deal_id: line.id }, { transaction });
      }
      await Payment.create(
        { order_id: order.order_id, payment_method, payment_status: 'Pending' },
        { transaction },
      );
      return {
        orderId: order.order_id,
        total,
        discountAmount: 0,
        order_type,
        payment_method,
        payment_status: 'Pending',
      };
    });
    res.status(201).json(result);
  });

  router.post('/feedback', async (req, res) => {
    const { rating, comments } = req.body || {};
    if (
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 5 ||
      typeof comments !== 'string' ||
      comments.length > 255
    )
      throw bad('Enter a rating from 1 to 5 and up to 255 characters.');
    const data = { customer_id: req.user.customer_id, rating, comments };
    await Feedback.create(data, { fields: Object.keys(data) });
    res.status(201).json({ message: 'Thank you for your feedback' });
  });
  return router;
};
