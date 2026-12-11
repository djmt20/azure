# Azure Marketplace

A headless marketplace application deployed on Azure. The project includes a React frontend, an Azure Functions API, a PostgreSQL database, Stripe payments, Azure Blob Storage, and Bicep infrastructure definitions.

## Architecture

- `web/`: React and Vite storefront
- `api/`: TypeScript Azure Functions API
- `shared/`: Shared TypeScript types and validation schemas
- `api/migrations/`: Versioned PostgreSQL schema migrations
- `infra/`: Azure Bicep infrastructure
- `docker-compose.yml`: Local PostgreSQL and Azurite services

## Prerequisites

- Node.js 20 or later
- npm
- Docker Desktop
- Azure Functions Core Tools
- PostgreSQL client access for hosted environments

## Local Setup

Install dependencies from the repository root:

```bash
npm install
```

Start PostgreSQL and Azurite:

```bash
docker compose up -d
```

Create `api/local.settings.json` from the local values below. This file is ignored by Git because it can contain secrets.

```json
{
  "IsEncrypted": false,
  "Values": {
    "AzureWebJobsStorage": "UseDevelopmentStorage=true",
    "FUNCTIONS_WORKER_RUNTIME": "node",
    "AZURE_FUNCTIONS_ENVIRONMENT": "Development",
    "NODE_ENV": "development",
    "DATABASE_URL": "postgresql://marketplace:marketplace@localhost:5432/marketplace",
    "STORAGE_CONNECTION_STRING": "UseDevelopmentStorage=true",
    "AUTH_ISSUER": "marketplace-api",
    "AUTH_AUDIENCE": "marketplace",
    "AUTH_JWT_SECRET": "replace-with-a-long-random-local-secret",
    "STRIPE_SECRET_KEY": "",
    "STRIPE_WEBHOOK_SECRET": "",
    "STRIPE_PLATFORM_FEE_RATE": "0.10",
    "PUBLIC_APP_URL": "http://localhost:5173"
  },
  "Host": {
    "CORS": "*"
  }
}
```

Apply the database schema:

```bash
npm run migrate --workspace @marketplace/api
```

Build all workspaces:

```bash
npm run build
```

Run the API:

```bash
npm run start --workspace @marketplace/api
```

Run the frontend in another terminal:

```bash
npm run dev --workspace web
```

## Database Schema

The PostgreSQL schema is managed with Knex migrations in `api/migrations/`. Commit migration files to Git so schema changes can be reviewed and reproduced.

Apply migrations to a database with:

```bash
DATABASE_URL='postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require' \
  npm run migrate --workspace @marketplace/api
```

Do not commit database dumps, live customer data, passwords, or connection strings.

## Testing

Run the API test suite:

```bash
npm test
```

## Azure Deployment

The `infra/` directory contains Bicep templates for the Azure resources. Store production values in Azure application settings or a secret manager, including:

- `DATABASE_URL`
- `STORAGE_CONNECTION_STRING`
- `AUTH_JWT_SECRET`
- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `PUBLIC_APP_URL`

The Stripe secret and webhook signing secret must remain server-side. Never expose them through the React application or commit them to Git.

## License

This repository does not currently specify a license. Add an appropriate license before distributing it publicly for reuse.
