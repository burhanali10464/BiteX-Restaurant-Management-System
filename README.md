# BiteX — Restaurant Management Platform

A three-tier university Web Engineering project with a responsive customer site,
administrator dashboard, REST APIs, Sequelize ORM and Microsoft SQL Server.

## Run on Burhan's existing laptop

This clean project uses the **same** SQL Server database and existing accounts.
Do not run the database setup script against your existing database.

1. Stop only the old BiteX Node server.
2. Extract the clean project in a separate folder, keeping your old project as a backup.
3. Copy your existing private `.env` file into this folder (do not share it).
4. If your old project has `bitex-ui/uploads`, copy that folder into this project's
   `bitex-ui` directory to retain any admin-uploaded photos.
5. Open this folder in VS Code and use its PowerShell terminal:

   ```powershell
   npm.cmd ci
   npm.cmd start
   ```

   Alternatively: `node --env-file=.env server.js`.

6. Open http://localhost:3000 and sign in with your existing account.
7. Do not run the old and clean server on the same port at the same time.

Run automated checks using `npm.cmd test`. They use simulated database responses
and do not touch the live SQL Server database.

## API documentation (Swagger)

Open http://localhost:3000/api-docs while the server is running. The OpenAPI document is at `/api-docs.json`.

1. Under Authentication, execute POST /api/auth/login with your existing account.
2. Copy only the returned JWT token. Click Authorize and paste it (without a Bearer prefix).
3. Test GET /api/auth/me, then GET /api/bitex/customer/menu as a customer, or GET /api/bitex/admin/overview as admin.
4. Protected requests enforce the actual role on the server. POST, PUT and DELETE modify real records; only test those intentionally. Never share passwords or tokens.

## Source code map (viva)

| File | Responsibility |
|---|---|
| `server.js` | Express app, static UI, route mounting and startup |
| `src/db.js` | Sequelize connection and parameterized read-only query helper |
| `src/models.js` | ORM models and relationships mapping the existing tables |
| `src/http.js` | Reusable input validation and error handling |
| `src/routes/auth.js` | Signup/login, bcrypt hashes, JWT and role middleware |
| `src/routes/customer.js` | Available menu, transactional checkout, own orders, feedback |
| `src/routes/admin.js` | Menu and category management, photo uploads, order/payment updates |
| `src/reports.js` | SQL Server joins and reporting aggregates through Sequelize |
| `src/openapi.json` | OpenAPI specification for all current REST endpoints |
| `bitex-ui/` | Existing HTML, CSS, JavaScript, logo and food photography |
| `database/setup.sql` | Setup for a fresh empty database only; not a migration |
| `test/bitex.test.js` | ORM mapping and simulated HTTP workflow checks |
| `scripts/admin.js` | Local admin creation/reset for new deployments |

### Explain the request flow

Browser UI → Express REST endpoint → authentication and role checking →
Sequelize ORM model / report query → SQL Server → JSON response → browser.

Sequelize handles CRUD and relationship mapping. Multi-table order creation
uses a managed transaction, so a failed item or payment rolls the whole order
back. Reports use parameterized read-only SQL through Sequelize for complex
aggregates. The server does not call schema synchronization; it never recreates
or deletes an existing table.

Customers can read only their own orders. Admin endpoints require an admin
account. Password hashes and authentication tokens are not included in the ZIP.
Payment is recorded manually (Cash/Card, Pending/Paid), not processed online.
Removing food marks it Unavailable so historical order lines remain valid.
Takeaway completion is displayed as Collected while retaining status ID 3.

## Cleanup decisions

- Replaced duplicated legacy routes with the current REST routes only.
- Removed obsolete `index.html` (the current UI is `bitex-ui/app.html`).
- Replaced the old direct SQL driver and unused native `msnodesqlv8` with
  Sequelize + `tedious`; removed unnecessary CORS for the same-origin UI.
- Removed unused offer/pause CSS and kept existing approved customer visuals.
- Kept historical discount fields/table in the database; no new discounts can
  be applied. No database records or passwords are bundled or deleted.
- Record totals include the existing demo records when connected to the
  old database.

## Fresh installation / later deployment

For a genuinely new empty database, create/select it in SQL Server,
run `database/setup.sql` once using a schema-authorized connection, and
give the application login data read/write permissions on that database.
The script seeds status codes, categories and menu items only, with no
customer, payment, order or admin data. Provision an admin account securely
for a new database; no default password is included. For local setup in PowerShell, prompt privately:

```powershell
$secure = Read-Host "New administrator password" -AsSecureString
$env:BITEX_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new("", $secure).Password
try { npm.cmd run admin } finally { Remove-Item Env:BITEX_ADMIN_PASSWORD }
```

Use `npm.cmd run admin -- --reset` only when intentionally resetting an existing administrator. Existing accounts do not need this command.

Set the connection variables in a private `.env` (see `.env.example`).
Use trusted certificates when deploying, and persist the uploaded-image
folder. Never commit `.env` or customer data to a public repository.

## Validation

The dependency installation, actual Sequelize table mapping,
Express HTTP requests with simulated database, auth/role restrictions,
four checkout combinations, admin CRUD, reporting and photo upload
validation pass locally. Real SQL Server execution and browser verification
must be tested on the existing Windows laptop before treating this release
as final. Docker, public deployment and final CCP
report are separate remaining tasks.

## Docker Deployment

BiteX supports Docker-based containerization.

### Prerequisites
- Docker Desktop with WSL 2
- Microsoft SQL Server running on the host machine
- Configured local .env file

### Build Docker Image

```powershell
docker build -t bitex:1.0 .
```

### Run Docker Container

```powershell
docker run -d --name bitex-app -p 3000:3000 --mount "type=bind,source=$($PWD.Path)\.env,target=/app/.env,readonly" -e DB_HOST=host.docker.internal -e DB_TRUST_CERT=true bitex:1.0
```

### Verify Container

```powershell
docker ps
docker logs bitex-app
```

### Application URLs

- Website: http://localhost:3000
- Swagger: http://localhost:3000/api-docs/
- Health Check: http://localhost:3000/health

### Security

The .env file is excluded from GitHub and Docker images.
Database credentials are provided through a read-only mount.
Self-signed certificates are trusted for local development only.
Production requires a trusted certificate.