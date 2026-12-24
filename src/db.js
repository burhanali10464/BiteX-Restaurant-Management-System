'use strict';
const { Sequelize, QueryTypes } = require('sequelize');
const defineModels = require('./models');

function createDatabase(env = process.env) {
  if (!env.DB_PASSWORD) throw new Error('DB_PASSWORD is missing from .env');
  const host = env.DB_HOST || 'localhost';
  const port = Number(env.DB_PORT || 1433);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid DB_PORT');
  const trustCertificate =
    env.DB_TRUST_CERT == null
      ? ['localhost', '127.0.0.1', '::1'].includes(host)
      : env.DB_TRUST_CERT === 'true';

  const sequelize = new Sequelize(
    env.DB_NAME || 'food_order_db',
    env.DB_USER || 'quickbite_user',
    env.DB_PASSWORD,
    {
      dialect: 'mssql',
      host,
      port,
      logging: false,
      pool: { max: 8, min: 0, acquire: 30000, idle: 10000 },
      dialectOptions: {
        options: { encrypt: true, trustServerCertificate: trustCertificate },
      },
    },
  );
  const models = defineModels(sequelize);
  // Read-only SQL for reports and historical joins that are clearer than ORM aggregates.
  const select = (statement, replacements = {}) =>
    sequelize.query(statement, { type: QueryTypes.SELECT, replacements });

  // Do not call sync(), alter(), or force: the application uses the existing database.
  return { sequelize, models, select };
}

module.exports = { createDatabase };
