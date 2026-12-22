// Optional variants, such as Size and Colour. Each combination of values has its own price and stock.
// A product's own price and stock then hold the lowest price and the total stock, for lists and search.
exports.up = async function up(knex) {
  await knex.schema.alterTable('products', (table) => {
    // Such as {Size, Colour}. Empty for a product without variants.
    table.specificType('option_names', 'text[]').notNullable().defaultTo('{}');
  });
  await knex.schema.createTable('product_variants', (table) => {
    table.uuid('id').primary();
    table.uuid('product_id').notNullable().references('id').inTable('products').onDelete('CASCADE');
    // One value for each of the product's option names, in the same order, such as {M, Red}.
    table.specificType('option_values', 'text[]').notNullable();
    table.double('price').notNullable();
    table.integer('inventory').notNullable();
    // Order on the seller's form.
    table.integer('position').notNullable().defaultTo(0);
    // Variants that a seller removes are kept, because orders refer to them.
    table.boolean('is_active').notNullable().defaultTo(true);
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index('product_id', 'product_variants_product_idx');
  });
  await knex.raw('ALTER TABLE product_variants ADD CONSTRAINT product_variants_price_check CHECK (price >= 0)');
  await knex.raw('ALTER TABLE product_variants ADD CONSTRAINT product_variants_inventory_check CHECK (inventory >= 0)');

  await knex.schema.alterTable('cart_items', (table) => {
    table.uuid('variant_id').references('id').inTable('product_variants').onDelete('CASCADE');
  });
  // The same product can be in a cart more than once, in different variants.
  await knex.raw('ALTER TABLE cart_items DROP CONSTRAINT IF EXISTS cart_items_cart_id_product_id_unique');
  await knex.raw(`CREATE UNIQUE INDEX cart_items_line_unique ON cart_items (cart_id, product_id, COALESCE(variant_id, '00000000-0000-0000-0000-000000000000'))`);

  for (const name of ['checkout_session_items', 'order_items']) {
    await knex.schema.alterTable(name, (table) => {
      table.uuid('variant_id').references('id').inTable('product_variants').onDelete('RESTRICT');
      // As the buyer saw it, such as "Size: M, Colour: Red", even if the seller renames it later.
      table.string('variant_label', 400);
    });
  }
};

exports.down = async function down(knex) {
  for (const name of ['checkout_session_items', 'order_items']) {
    await knex.schema.alterTable(name, (table) => {
      table.dropColumn('variant_label');
      table.dropColumn('variant_id');
    });
  }
  await knex.raw('DROP INDEX IF EXISTS cart_items_line_unique');
  await knex.raw('DELETE FROM cart_items WHERE variant_id IS NOT NULL');
  await knex.schema.alterTable('cart_items', (table) => {
    table.dropColumn('variant_id');
    table.unique(['cart_id', 'product_id']);
  });
  await knex.schema.dropTableIfExists('product_variants');
  await knex.schema.alterTable('products', (table) => table.dropColumn('option_names'));
};
