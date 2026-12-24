'use strict';
const express = require('express');
const path = require('node:path');
const { createDatabase } = require('./src/db');
const createAuth = require('./src/routes/auth');
const customerRoutes = require('./src/routes/customer');
const adminRoutes = require('./src/routes/admin');
const { errorHandler } = require('./src/http');
const swaggerUi = require('swagger-ui-express');
const openApi = require('./src/openapi.json');

function createApp(db, secret, assetDir = path.join(__dirname, 'bitex-ui')) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(
    '/bitex-assets',
    express.static(assetDir, {
      index: false,
      dotfiles: 'deny',
      setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
    }),
  );
  app.get(['/', '/index.html'], (req, res) => res.redirect('/login'));
  app.get(['/login', '/admin', '/customer'], (req, res) =>
    res.sendFile(path.join(assetDir, 'app.html')),
  );

  const auth = createAuth(db, secret);
  app.use('/api/auth', auth.router);
  app.use('/api/bitex/customer', auth.requireAuth, auth.requireCustomer, customerRoutes(db));
  app.use('/api/bitex/admin', auth.requireAuth, auth.requireAdmin, adminRoutes(db, assetDir));
  app.get('/health', async (req, res) => {
    try {
      await db.sequelize.authenticate();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'database unavailable' });
    }
  });
  // Interactive OpenAPI documentation; actual API role checks remain unchanged.
  app.get('/api-docs.json', (req, res) => res.json(openApi));
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(null, {
    customSiteTitle: 'BiteX API Documentation',
    swaggerOptions: {
      url: '/api-docs.json',
      persistAuthorization: false,
      validatorUrl: null,
      displayRequestDuration: true,
      docExpansion: 'list',
      filter: true
    }
  }));
  app.use((req, res) => res.status(404).json({ message: 'Route not found.' }));
  app.use(errorHandler);
  return app;
}

async function start() {
  const db = createDatabase();
  try {
    const app = createApp(db, process.env.JWT_SECRET);
    await db.sequelize.authenticate();
    // Explicitly verify current schema without creating or altering tables.
    await db.select('SELECT TOP (1) order_type,delivery_address,contact_phone FROM dbo.orders');
    console.log('Connected to SQL Server (Sequelize ORM)');
    const port = Number(process.env.PORT || 3000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid PORT');
    const server = app.listen(port, () => console.log('BiteX running on http://localhost:' + port));
    server.once('error', async (err) => {
      console.error('Server could not start:', err.code || err.name);
      await db.sequelize.close();
      process.exitCode = 1;
    });
    const shutdown = () =>
      server.close(async () => {
        await db.sequelize.close();
      });
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch (err) {
    await db.sequelize.close().catch(() => {});
    throw err;
  }
}
if (require.main === module)
  start().catch((err) => {
    console.error('BiteX startup failed:', err.message);
    process.exitCode = 1;
  });
module.exports = { createApp };
