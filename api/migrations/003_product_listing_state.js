exports.up = async function up(knex) {
  await knex.schema.alterTable('products', (table) => {
    table.boolean('is_active').notNullable().defaultTo(true);
    table.index('is_active', 'products_is_active_idx');
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('products', (table) => {
    table.dropIndex('is_active', 'products_is_active_idx');
    table.dropColumn('is_active');
  });
};
