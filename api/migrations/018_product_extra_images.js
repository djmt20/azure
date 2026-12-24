// Up to three more pictures for a product, after its main one in image_url, shown on the product page.
exports.up = async function up(knex) {
  await knex.schema.alterTable('products', (table) => {
    table.specificType('extra_image_urls', 'text[]').notNullable().defaultTo('{}');
  });
  await knex.raw('ALTER TABLE products ADD CONSTRAINT products_extra_image_urls_check CHECK (cardinality(extra_image_urls) <= 3)');
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('products', (table) => table.dropColumn('extra_image_urls'));
};
