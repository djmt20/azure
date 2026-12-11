exports.up = async function up(knex) {
  await knex.schema.createTable('admin_users', (table) => {
    table.uuid('id').primary();
    table.string('email', 254).notNullable().unique();
    table.text('password_hash').notNullable();
    table.string('display_name', 100).notNullable().defaultTo('Marketplace Admin');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('admin_users');
};
