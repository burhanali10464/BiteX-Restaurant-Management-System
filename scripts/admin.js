'use strict';

// Local administration command, not an HTTP endpoint. No default password.
const bcrypt = require('bcryptjs');
const { createDatabase } = require('../src/db');

async function main() {
  const email = (process.env.BITEX_ADMIN_EMAIL || 'admin@quickbite.local').trim().toLowerCase();
  const name = (process.env.BITEX_ADMIN_NAME || 'BiteX Admin').trim();
  const password = process.env.BITEX_ADMIN_PASSWORD;
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 255 ||
    !name ||
    name.length > 100 ||
    !password ||
    password.length < 12 ||
    Buffer.byteLength(password, 'utf8') > 72
  )
    throw Error(
      'Provide a valid admin email/name and a password of at least 12 characters (max 72 bytes).',
    );
  const db = createDatabase();
  try {
    await db.sequelize.authenticate();
    const { User } = db.models;
    const existing = await User.findOne({ where: { email } });
    if (existing && existing.role !== 'admin')
      throw Error('That email belongs to a non-admin account.');
    if (existing && !process.argv.includes('--reset'))
      throw Error('Admin already exists. Use --reset only if you intend to change its password.');
    const password_hash = await bcrypt.hash(password, 12);
    if (existing) await existing.update({ password_hash });
    else
      await User.create(
        {
          email,
          full_name: name,
          password_hash,
          role: 'admin',
          customer_id: null,
          is_active: true,
        },
        { fields: ['email', 'full_name', 'password_hash', 'role', 'customer_id', 'is_active'] },
      );
    console.log(existing ? 'Admin password reset.' : 'Admin account created.');
  } finally {
    await db.sequelize.close();
  }
}
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
