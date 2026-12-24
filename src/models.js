'use strict';
const { DataTypes: T } = require('sequelize');

// Models map to the already-existing dbo tables. No tables are created here.
module.exports = function defineModels(sequelize) {
  const define = (name, tableName, attrs) =>
    sequelize.define(name, attrs, { tableName, schema: 'dbo', timestamps: false });
  const autoId = () => ({ type: T.INTEGER, primaryKey: true, autoIncrement: true });
  const text = (length, allowNull = false) => ({ type: T.STRING(length), allowNull });
  const integer = (allowNull = false) => ({ type: T.INTEGER, allowNull });
  const date = () => ({ type: T.DATE, allowNull: true });

  const Customer = define('Customer', 'customers', {
    customer_id: autoId(),
    customer_name: text(100),
  });
  const Contact = define('Contact', 'customer_contacts', {
    contact_id: autoId(),
    customer_id: integer(),
    phone: text(20, true),
    email: text(100, true),
  });
  const User = define('User', 'app_users', {
    user_id: autoId(),
    full_name: text(100),
    email: text(255),
    password_hash: text(255),
    role: text(20),
    customer_id: integer(true),
    is_active: { type: T.BOOLEAN, allowNull: false },
    created_at: date(),
  });
  const Category = define('Category', 'food_categories', {
    category_id: autoId(),
    category_name: text(100),
  });
  const Food = define('Food', 'food_items', {
    food_id: autoId(),
    category_id: integer(),
    food_name: text(100),
    price: integer(),
    description: text(255, true),
    image_url: text(500, true),
    availability_status: text(20),
  });
  const Combo = define('Combo', 'deals', {
    deal_id: autoId(),
    deal_name: text(100),
    deal_price: integer(),
    deal_description: text(255, true),
    image_url: text(500, true),
    availability_status: text(20),
  });
  const Status = define('Status', 'order_status', {
    status_id: { type: T.INTEGER, primaryKey: true },
    status_name: text(30),
  });
  const Order = define('Order', 'orders', {
    order_id: autoId(),
    customer_id: integer(),
    order_date: date(),
    status_id: integer(),
    discount_name: text(100),
    discount_amount: integer(),
    final_amount: integer(),
    order_type: text(20, true),
    delivery_address: text(300, true),
    contact_phone: text(20, true),
  });
  const OrderItem = define('OrderItem', 'order_details', {
    detail_id: autoId(),
    order_id: integer(),
    food_id: integer(),
    quantity: integer(),
    total_price: integer(),
  });
  const OrderCombo = define('OrderCombo', 'order_deals', {
    order_deal_id: autoId(),
    order_id: integer(),
    deal_id: integer(),
    quantity: integer(),
    total_price: integer(),
  });
  const Payment = define('Payment', 'payments', {
    payment_id: autoId(),
    order_id: integer(),
    payment_method: text(50, true),
    payment_status: text(50, true),
  });
  const Feedback = define('Feedback', 'feedback', {
    feedback_id: autoId(),
    customer_id: integer(),
    rating: integer(),
    comments: text(255, true),
    feedback_date: date(),
  });

  // Explicit relationships reflect the foreign keys already present in SQL Server.
  Food.belongsTo(Category, { as: 'category', foreignKey: 'category_id' });
  Category.hasMany(Food, { as: 'foodItems', foreignKey: 'category_id' });
  Customer.hasMany(Contact, { as: 'contacts', foreignKey: 'customer_id' });
  User.belongsTo(Customer, { as: 'customer', foreignKey: 'customer_id' });
  Customer.hasMany(Order, { as: 'orders', foreignKey: 'customer_id' });
  Order.belongsTo(Customer, { as: 'customer', foreignKey: 'customer_id' });
  Order.belongsTo(Status, { as: 'status', foreignKey: 'status_id' });
  Order.hasMany(OrderItem, { as: 'foodItems', foreignKey: 'order_id' });
  OrderItem.belongsTo(Food, { as: 'food', foreignKey: 'food_id' });
  Order.hasMany(OrderCombo, { as: 'combos', foreignKey: 'order_id' });
  OrderCombo.belongsTo(Combo, { as: 'combo', foreignKey: 'deal_id' });
  Order.hasMany(Payment, { as: 'payments', foreignKey: 'order_id' });
  Customer.hasMany(Feedback, { as: 'feedback', foreignKey: 'customer_id' });

  return {
    Customer,
    Contact,
    User,
    Category,
    Food,
    Combo,
    Status,
    Order,
    OrderItem,
    OrderCombo,
    Payment,
    Feedback,
  };
};
