// The name of the person to contact about a storefront. Sellers give it when they set up their store; older
// sellers have none until they or an admin add it.
exports.up = async function up(knex) {
  await knex.schema.alterTable('sellers', (table) => {
    table.string('contact_name', 100);
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('sellers', (table) => table.dropColumn('contact_name'));
};
