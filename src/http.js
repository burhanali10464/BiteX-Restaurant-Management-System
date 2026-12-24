'use strict';

const httpError = (status, message) => Object.assign(new Error(message), { status });
const bad = (message) => httpError(400, message);
const notFound = (message) => httpError(404, message);
const isId = (n) => Number.isInteger(n) && n > 0 && n <= 2147483647;
function readId(value) {
  if (!/^\d+$/.test(String(value)) || !isId(Number(value))) throw bad('Invalid ID.');
  return Number(value);
}
// Express 5 forwards rejected async route handlers automatically.
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const duplicate =
    err.name === 'SequelizeUniqueConstraintError' || [2601, 2627].includes(err.original?.number);
  if (duplicate) return res.status(409).json({ message: 'Record already exists.' });
  if (err.name === 'SequelizeValidationError')
    return res.status(400).json({ message: 'Invalid data.' });
  const status =
    Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error('Request failed:', err.name || 'Error');
  return res
    .status(status)
    .json({ message: status === 500 ? 'Database operation failed.' : err.message });
}
module.exports = { bad, notFound, isId, readId, errorHandler };
