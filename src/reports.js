'use strict';

// Complex read-only joins and aggregates use SQL through Sequelize.query.
// Ordinary reads, inserts, updates and transactional writes use ORM models.
const latestPayment = `OUTER APPLY (SELECT TOP (1) payment_id,payment_method,payment_status
  FROM dbo.payments WHERE order_id=o.order_id ORDER BY payment_id DESC) p`;

async function customerOrders(db, cid) {
  return db.select(
    `SELECT o.order_id,CONVERT(varchar(19),o.order_date,120) AS order_date,
    o.final_amount,s.status_name,o.discount_amount,o.order_type,o.delivery_address,o.contact_phone,
    p.payment_method,p.payment_status
    FROM dbo.orders o JOIN dbo.order_status s ON s.status_id=o.status_id
    ${latestPayment} WHERE o.customer_id=:cid ORDER BY o.order_id DESC`,
    { cid },
  );
}

const orderSelect = `
  WITH order_lines AS (
    SELECT d.order_id,f.food_name AS item_name,d.quantity
    FROM dbo.order_details d JOIN dbo.food_items f ON f.food_id=d.food_id
    UNION ALL
    SELECT d.order_id,f.deal_name,d.quantity
    FROM dbo.order_deals d JOIN dbo.deals f ON f.deal_id=d.deal_id
  ), item_totals AS (
    SELECT order_id,STRING_AGG(CONVERT(nvarchar(max),CONCAT(item_name,N' × ',quantity)),N', ') AS items
    FROM order_lines GROUP BY order_id
  )
  SELECT o.order_id,o.customer_id,c.customer_name AS name,
         CONVERT(varchar(19),o.order_date,120) AS order_date,
         t.items,o.final_amount,o.order_type,o.delivery_address,o.contact_phone,
         o.status_id,s.status_name,p.payment_id,p.payment_method,p.payment_status
  FROM dbo.orders o
  JOIN dbo.customers c ON c.customer_id=o.customer_id
  JOIN dbo.order_status s ON s.status_id=o.status_id
  LEFT JOIN item_totals t ON t.order_id=o.order_id
  ${latestPayment}`;

const adminOrders = (db, cid = null) =>
  db.select(
    orderSelect + (cid == null ? '' : ' WHERE o.customer_id=:cid') + ' ORDER BY o.order_id DESC',
    cid == null ? {} : { cid },
  );

const measures = `COUNT(*) AS orders,
  SUM(CASE WHEN o.status_id<>4 THEN CAST(o.final_amount AS bigint) ELSE 0 END) AS order_value,
  SUM(CASE WHEN o.status_id<>4 AND p.payment_status='Paid' THEN CAST(o.final_amount AS bigint) ELSE 0 END) AS paid_value`;
function periodQuery(period) {
  const monthly = period === 'monthly';
  const key = monthly ? 'CONVERT(char(7),o.order_date,120)' : 'CONVERT(char(10),o.order_date,23)';
  const from = monthly
    ? 'DATEADD(month,-11,DATEFROMPARTS(YEAR(GETDATE()),MONTH(GETDATE()),1))'
    : 'DATEADD(day,-29,CAST(GETDATE() AS date))';
  return `SELECT ${key} AS period,${measures}
    FROM dbo.orders o ${latestPayment}
    WHERE o.order_date >= ${from} AND o.order_date<DATEADD(day,1,CAST(GETDATE() AS date))
    GROUP BY ${key} ORDER BY period`;
}
async function overview(db) {
  const [stats, daily, statuses, payments, top, today] = await Promise.all([
    db.select(`SELECT (SELECT COUNT(*) FROM dbo.customers) AS customers,${measures},
      COALESCE(SUM(CASE WHEN o.status_id=1 THEN 1 ELSE 0 END),0) AS pending,
      COALESCE(SUM(CASE WHEN o.status_id=2 THEN 1 ELSE 0 END),0) AS preparing
      FROM dbo.orders o ${latestPayment}`),
    db.select(periodQuery('daily')),
    db.select(`SELECT s.status_name,COUNT(o.order_id) AS count
      FROM dbo.order_status s LEFT JOIN dbo.orders o ON o.status_id=s.status_id
      GROUP BY s.status_id,s.status_name ORDER BY s.status_id`),
    db.select(`SELECT COALESCE(p.payment_method,'Not recorded') AS method,COUNT(*) AS count
      FROM dbo.orders o ${latestPayment} GROUP BY p.payment_method`),
    db.select(`WITH sold AS (
      SELECT f.food_name AS item_name,d.quantity,d.total_price
      FROM dbo.order_details d JOIN dbo.food_items f ON f.food_id=d.food_id
      JOIN dbo.orders o ON o.order_id=d.order_id WHERE o.status_id<>4
      UNION ALL
      SELECT f.deal_name,d.quantity,d.total_price
      FROM dbo.order_deals d JOIN dbo.deals f ON f.deal_id=d.deal_id
      JOIN dbo.orders o ON o.order_id=d.order_id WHERE o.status_id<>4
    ) SELECT TOP (8) item_name,SUM(CAST(quantity AS bigint)) AS quantity,
        SUM(CAST(total_price AS bigint)) AS item_value
      FROM sold GROUP BY item_name ORDER BY quantity DESC,item_name`),
    db.select('SELECT CONVERT(char(10),GETDATE(),23) AS today'),
  ]);
  return { stats: stats[0], daily, statuses, payments, top, today: today[0].today };
}
async function sales(db, period) {
  const [rows, today] = await Promise.all([
    db.select(periodQuery(period)),
    db.select('SELECT CONVERT(char(10),GETDATE(),23) AS today'),
  ]);
  return { period, rows, today: today[0].today };
}
const customers = (db) =>
  db.select(`SELECT c.customer_id,c.customer_name,
    COALESCE(u.email,ct.email) AS email,ct.phone,
    CASE WHEN u.user_id IS NULL THEN 'No login' WHEN u.is_active=1 THEN 'Active' ELSE 'Disabled' END AS account,
    COALESCE(o.orders,0) AS orders,COALESCE(o.order_value,0) AS order_value
    FROM dbo.customers c
    LEFT JOIN dbo.app_users u ON u.customer_id=c.customer_id AND u.role='customer'
    OUTER APPLY(SELECT TOP (1) phone,email FROM dbo.customer_contacts WHERE customer_id=c.customer_id ORDER BY contact_id DESC) ct
    OUTER APPLY(SELECT COUNT(*) AS orders,SUM(CASE WHEN status_id<>4 THEN CAST(final_amount AS bigint) ELSE 0 END) AS order_value
      FROM dbo.orders WHERE customer_id=c.customer_id) o
    ORDER BY c.customer_id DESC`);
const feedback = (db) =>
  db.select(`SELECT f.feedback_id,c.customer_name,f.rating,f.comments,
    CONVERT(varchar(19),f.feedback_date,120) AS feedback_date
    FROM dbo.feedback f JOIN dbo.customers c ON c.customer_id=f.customer_id
    ORDER BY f.feedback_id DESC`);

module.exports = { customerOrders, adminOrders, overview, sales, customers, feedback };
