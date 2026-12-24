-- FRESH DATABASE ONLY: select a newly created empty SQL Server database.
-- Never run this against the current BiteX database. It refuses any non-empty database.
-- Existing customer/administrator accounts, passwords and orders are not bundled.
SET NOCOUNT ON;
SET XACT_ABORT ON;
IF DB_NAME() IN ('master','model','msdb','tempdb')
    THROW 50001, 'Select an empty BiteX database, not a system database.', 1;
IF EXISTS (SELECT 1 FROM sys.tables WHERE is_ms_shipped=0)
    THROW 50002, 'Database is not empty. Existing BiteX data is safe. Stop here.', 1;
BEGIN TRY
    BEGIN TRANSACTION;
CREATE TABLE dbo.customers (
    customer_id INT IDENTITY(1,1) PRIMARY KEY,
    customer_name VARCHAR(100) NOT NULL
);

CREATE TABLE dbo.customer_contacts (
    contact_id INT IDENTITY(1,1) PRIMARY KEY,
    customer_id INT NOT NULL,
    phone VARCHAR(20),
    email VARCHAR(100),
    FOREIGN KEY (customer_id) REFERENCES dbo.customers(customer_id)
);

CREATE TABLE dbo.food_categories (
    category_id INT IDENTITY(1,1) PRIMARY KEY,
    category_name VARCHAR(100) NOT NULL
);

CREATE TABLE dbo.food_items (
    food_id INT IDENTITY(1,1) PRIMARY KEY,
    category_id INT NOT NULL,
    food_name VARCHAR(100) NOT NULL,
    price INT NOT NULL,
    description VARCHAR(255),
    image_url VARCHAR(500) NULL,
    availability_status VARCHAR(20) NOT NULL DEFAULT 'Available',
    FOREIGN KEY (category_id) REFERENCES dbo.food_categories(category_id)
);

CREATE TABLE dbo.order_status (
    status_id INT PRIMARY KEY,
    status_name VARCHAR(30) NOT NULL UNIQUE
);
INSERT INTO dbo.order_status (status_id, status_name) VALUES
(1,'Pending'),(2,'Preparing'),(3,'Delivered'),(4,'Cancelled');

CREATE TABLE dbo.orders (
    order_id INT IDENTITY(1,1) PRIMARY KEY,
    customer_id INT NOT NULL,
    order_date DATETIME DEFAULT GETDATE(),
    status_id INT NOT NULL DEFAULT 1 REFERENCES dbo.order_status(status_id),
    discount_name VARCHAR(100) NOT NULL DEFAULT 'No Discount',
    discount_amount INT NOT NULL DEFAULT 0,
    final_amount INT NOT NULL DEFAULT 0,
    order_type VARCHAR(20) NULL,
    delivery_address NVARCHAR(300) NULL,
    contact_phone VARCHAR(20) NULL,
    CONSTRAINT CK_BiteX_orders_fulfillment CHECK (
      (order_type IS NULL AND delivery_address IS NULL)
      OR (order_type IS NOT NULL AND order_type='Delivery' AND delivery_address IS NOT NULL AND LEN(LTRIM(RTRIM(delivery_address)))>=5)
      OR (order_type IS NOT NULL AND order_type='Takeaway' AND delivery_address IS NULL)
    ),
    FOREIGN KEY (customer_id) REFERENCES dbo.customers(customer_id)
);

CREATE TABLE dbo.order_details (
    detail_id INT IDENTITY(1,1) PRIMARY KEY,
    order_id INT NOT NULL,
    food_id INT NOT NULL,
    quantity INT NOT NULL,
    total_price INT NOT NULL,
    FOREIGN KEY (order_id) REFERENCES dbo.orders(order_id),
    FOREIGN KEY (food_id) REFERENCES dbo.food_items(food_id)
);

CREATE TABLE dbo.payments (
    payment_id INT IDENTITY(1,1) PRIMARY KEY,
    order_id INT NOT NULL,
    payment_method VARCHAR(50),
    payment_status VARCHAR(50),
    FOREIGN KEY (order_id) REFERENCES dbo.orders(order_id)
);

CREATE TABLE dbo.deals (
    deal_id INT IDENTITY(1,1) PRIMARY KEY,
    deal_name VARCHAR(100) NOT NULL,
    deal_price INT NOT NULL CHECK (deal_price >= 0),
    deal_description VARCHAR(255),
    image_url VARCHAR(500),
    availability_status VARCHAR(20) NOT NULL DEFAULT 'Available'
);

CREATE TABLE dbo.discounts (
    discount_id INT IDENTITY(1,1) PRIMARY KEY,
    discount_name VARCHAR(100) NOT NULL UNIQUE,
    discount_percent INT NOT NULL CHECK (discount_percent BETWEEN 0 AND 100),
    is_active VARCHAR(20) NOT NULL DEFAULT 'Active'
);

CREATE TABLE dbo.order_deals (
    order_deal_id INT IDENTITY(1,1) PRIMARY KEY,
    order_id INT NOT NULL REFERENCES dbo.orders(order_id),
    deal_id INT NOT NULL REFERENCES dbo.deals(deal_id),
    quantity INT NOT NULL CHECK (quantity > 0),
    total_price INT NOT NULL CHECK (total_price >= 0)
);

CREATE TABLE dbo.feedback (
    feedback_id INT IDENTITY(1,1) PRIMARY KEY,
    customer_id INT NOT NULL REFERENCES dbo.customers(customer_id),
    rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comments VARCHAR(255),
    feedback_date DATETIME NOT NULL DEFAULT GETDATE()
);

CREATE TABLE dbo.app_users (
    user_id INT IDENTITY(1,1) PRIMARY KEY,
    full_name NVARCHAR(100) NOT NULL,
    email NVARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('admin','customer')),
    customer_id INT NULL REFERENCES dbo.customers(customer_id),
    is_active BIT NOT NULL DEFAULT 1,
    created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE UNIQUE INDEX UX_app_users_customer_id ON dbo.app_users(customer_id) WHERE customer_id IS NOT NULL;

INSERT INTO dbo.food_categories (category_name) VALUES
('Fast Food'),
('Rice'),
('Snacks'),
('Drinks'),
('Dessert'),
('Pasta');

INSERT INTO dbo.food_items (category_id, food_name, price, description) VALUES
(1, 'Burger', 300, 'Zinger burger'),
(1, 'Pizza', 800, 'Large pizza'),
(1, 'Shawarma', 250, 'Chicken shawarma'),
(2, 'Biryani', 500, 'Chicken biryani'),
(2, 'Pulao', 450, 'Chicken pulao'),
(3, 'Fries', 200, 'Crispy fries'),
(3, 'Nuggets', 350, 'Chicken nuggets'),
(4, 'Cold Drink', 120, 'Chilled drink'),
(4, 'Juice', 180, 'Fresh juice'),
(5, 'Ice Cream', 150, 'Vanilla ice cream'),
(5, 'Chocolate Brownie', 250, 'Rich chocolate brownie with chocolate drizzle.'),
(5, 'Cheesecake', 400, 'Creamy cheesecake with a berry topping.'),
(5, 'Gulab Jamun', 180, 'Three soft gulab jamuns in sweet syrup, topped with pistachio.'),
(1, 'Chicken Wrap', 420, 'Grilled chicken, crisp lettuce and sauce in a tortilla.'),
(6, 'Creamy Pasta', 550, 'Chicken penne in a creamy white sauce with herbs.'),
(3, 'Loaded Fries', 350, 'Golden fries topped with chicken and melted cheese.');

INSERT INTO dbo.deals (deal_name, deal_price, deal_description) VALUES
('Burger Combo', 550, 'Burger, fries and cold drink'),
('Pizza Combo', 900, 'Pizza and cold drink');

    COMMIT TRANSACTION;
    PRINT 'BiteX schema and menu created in the empty database.';
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
