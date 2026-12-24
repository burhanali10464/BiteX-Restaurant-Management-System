'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { bad, isId } = require('../http');

module.exports = function createAuth(db, secret) {
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32)
    throw Error('JWT_SECRET is missing or too short.');
  const { User, Customer, Contact } = db.models;
  const router = express.Router();
  // Preserve existing token issuer/audience and password hashes.
  const tokenOptions = {
    algorithm: 'HS256',
    expiresIn: '1h',
    issuer: 'quickbite',
    audience: 'quickbite-web',
  };
  const fields = ['user_id', 'full_name', 'email', 'role', 'customer_id'];
  const publicUser = (u) => Object.fromEntries(fields.map((field) => [field, u[field]]));
  const issueToken = (u) => jwt.sign({}, secret, { ...tokenOptions, subject: String(u.user_id) });

  const attempts = new Map();
  function throttle(req, res, next) {
    const now = Date.now();
    for (const [ip, record] of attempts) if (record.until <= now) attempts.delete(ip);
    const limit = attempts.get(req.ip) || { count: 0, until: now + 15 * 60 * 1000 };
    if (limit.count >= 30)
      return res.status(429).json({ message: 'Too many attempts. Try again later.' });
    limit.count++;
    attempts.set(req.ip, limit);
    next();
  }
  const dummyHash = bcrypt.hashSync('not-a-real-user-password', 12);

  router.post('/signup', throttle, async (req, res) => {
    const { full_name, email, password } = req.body || {};
    const name = typeof full_name === 'string' ? full_name.trim() : '';
    const mail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (
      !name ||
      name.length > 100 ||
      mail.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ||
      typeof password !== 'string' ||
      password.length < 12 ||
      Buffer.byteLength(password, 'utf8') > 72
    )
      throw bad(
        'Enter a name, valid email and password of at least 12 characters (maximum 72 UTF-8 bytes).',
      );
    const hash = await bcrypt.hash(password, 12);
    const user = await db.sequelize.transaction(async (transaction) => {
      const customer = await Customer.create({ customer_name: name }, { transaction });
      await Contact.create({ customer_id: customer.customer_id, email: mail }, { transaction });
      return User.create(
        {
          full_name: name,
          email: mail,
          password_hash: hash,
          role: 'customer',
          customer_id: customer.customer_id,
          is_active: true,
        },
        {
          transaction,
          fields: ['full_name', 'email', 'password_hash', 'role', 'customer_id', 'is_active'],
        },
      );
    });
    res.status(201).json({ user: publicUser(user), token: issueToken(user) });
  });

  router.post('/login', throttle, async (req, res) => {
    const { email, password } = req.body || {};
    if (
      typeof email !== 'string' ||
      !email.trim() ||
      email.length > 255 ||
      typeof password !== 'string' ||
      !password ||
      Buffer.byteLength(password, 'utf8') > 72
    )
      throw bad('Enter a valid email and password.');
    const user = await User.findOne({ where: { email: email.trim().toLowerCase() } });
    const valid = await bcrypt.compare(password, user ? user.password_hash : dummyHash);
    if (!user || !user.is_active || !valid)
      return res.status(401).json({ message: 'Invalid email or password' });
    res.json({ user: publicUser(user), token: issueToken(user) });
  });

  async function requireAuth(req, res, next) {
    const match = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') || '');
    if (!match) return res.status(401).json({ message: 'Login required' });
    let claims;
    try {
      claims = jwt.verify(match[1], secret, {
        algorithms: ['HS256'],
        issuer: 'quickbite',
        audience: 'quickbite-web',
      });
      if (typeof claims.sub !== 'string' || !/^\d+$/.test(claims.sub) || !isId(Number(claims.sub)))
        throw Error();
    } catch {
      return res.status(401).json({ message: 'Invalid or expired token' });
    }
    const account = await User.findOne({
      where: { user_id: Number(claims.sub), is_active: true },
      attributes: fields,
    });
    if (!account) return res.status(401).json({ message: 'Account unavailable' });
    req.user = publicUser(account);
    next();
  }
  function requireAdmin(req, res, next) {
    if (req.user?.role !== 'admin')
      return res.status(403).json({ message: 'Admin access required' });
    next();
  }
  function requireCustomer(req, res, next) {
    if (req.user?.role !== 'customer' || !isId(req.user.customer_id))
      return res.status(403).json({ message: 'Customer account required' });
    next();
  }
  router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));
  return { router, requireAuth, requireAdmin, requireCustomer };
};
