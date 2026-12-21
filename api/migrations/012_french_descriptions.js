// A French copy of the seller's description, translated by the API. Empty until it has been translated.
exports.up = async function up(knex) {
  await knex.schema.alterTable('products', (table) => {
    table.text('description_fr');
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('products', (table) => table.dropColumn('description_fr'));
};
