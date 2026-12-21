exports.up = async function up(knex) {
  await knex.schema.alterTable('products', (table) => {
    table.string('stripe_product_id', 255).unique();
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('products', (table) => table.dropColumn('stripe_product_id'));
};