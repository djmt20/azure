const path = require('node:path');

module.exports = {
  development: {
    client: 'pg',
    connection: process.env.DATABASE_URL ??
      'postgresql://marketplace:marketplace@localhost:5432/marketplace',
    pool: { min: 0, max: 10 },
    migrations: {
      directory: path.join(__dirname, 'migrations'),
      tableName: 'knex_migrations',
      extension: 'js',
    },
  },
};
