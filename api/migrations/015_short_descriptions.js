// A short description shown below the price, and its French copy, translated by the API.
// The existing description is the long one, shown in the product page's Details tab.
exports.up = async function up(knex) {
  await knex.schema.alterTable('products', (table) => {
    table.string('short_description', 300).notNullable().defaultTo('');
    table.text('short_description_fr');
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('products', (table) => {
    table.dropColumn('short_description_fr');
    table.dropColumn('short_description');
  });
};
