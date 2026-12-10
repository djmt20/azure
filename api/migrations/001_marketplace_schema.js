exports.up = async function up(knex) {
  await knex.schema.createTable('users', (table) => {
    table.uuid('id').primary();
    table.string('email', 254).notNullable().unique();
    table.text('password_hash').notNullable();
    table.string('display_name', 100).notNullable();
    table.string('role', 16).notNullable().defaultTo('shopper');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
  await knex.raw("ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('shopper', 'seller', 'admin'))");

  await knex.schema.createTable('sellers', (table) => {
    table.uuid('id').primary();
    table.uuid('user_id').notNullable().unique()
      .references('id').inTable('users').onDelete('CASCADE');
    table.string('display_name', 100).notNullable();
    table.string('bio', 2000).notNullable().defaultTo('');
    table.string('storefront_slug', 80).notNullable().unique();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
  await knex.raw("ALTER TABLE sellers ADD CONSTRAINT sellers_storefront_slug_check CHECK (storefront_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')");

  await knex.schema.alterTable('users', (table) => {
    table.uuid('seller_id').references('id').inTable('sellers').onDelete('SET NULL');
    table.index('seller_id', 'users_seller_id_idx');
  });

  await knex.schema.createTable('products', (table) => {
    table.uuid('id').primary();
    table.uuid('seller_id').notNullable().references('id').inTable('sellers').onDelete('RESTRICT');
    table.string('slug', 80).notNullable().unique();
    table.string('name', 200).notNullable();
    table.text('description').notNullable().defaultTo('');
    table.string('category', 100).notNullable();
    table.double('price').notNullable();
    table.integer('inventory').notNullable().defaultTo(0);
    table.text('image_url');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index('seller_id', 'products_seller_id_idx');
    table.index('category', 'products_category_idx');
    table.index('created_at', 'products_created_at_idx');
  });
  await knex.raw("ALTER TABLE products ADD CONSTRAINT products_slug_check CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')");
  await knex.raw('ALTER TABLE products ADD CONSTRAINT products_price_check CHECK (price >= 0)');
  await knex.raw('ALTER TABLE products ADD CONSTRAINT products_inventory_check CHECK (inventory >= 0)');

  await knex.schema.createTable('carts', (table) => {
    table.uuid('id').primary();
    table.uuid('user_id').notNullable().unique().references('id').inTable('users').onDelete('CASCADE');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.createTable('cart_items', (table) => {
    table.uuid('id').primary();
    table.uuid('cart_id').notNullable().references('id').inTable('carts').onDelete('CASCADE');
    table.uuid('product_id').notNullable().references('id').inTable('products').onDelete('RESTRICT');
    table.integer('quantity').notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.unique(['cart_id', 'product_id']);
    table.index('product_id', 'cart_items_product_id_idx');
  });
  await knex.raw('ALTER TABLE cart_items ADD CONSTRAINT cart_items_quantity_check CHECK (quantity BETWEEN 1 AND 99)');

  await knex.schema.createTable('orders', (table) => {
    table.uuid('id').primary();
    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('RESTRICT');
    table.uuid('seller_id').notNullable().references('id').inTable('sellers').onDelete('RESTRICT');
    table.string('status', 16).notNullable().defaultTo('pending');
    table.string('payment_status', 16).notNullable().defaultTo('pending');
    table.jsonb('shipping_address').notNullable();
    table.double('total').notNullable();
    table.string('tracking_number', 100);
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index(['user_id', 'created_at'], 'orders_user_created_at_idx');
    table.index(['seller_id', 'created_at'], 'orders_seller_created_at_idx');
    table.index('status', 'orders_status_idx');
  });
  await knex.raw("ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('pending', 'processing', 'shipped', 'delivered', 'cancelled'))");
  await knex.raw("ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IN ('pending', 'paid', 'failed'))");
  await knex.raw('ALTER TABLE orders ADD CONSTRAINT orders_total_check CHECK (total >= 0)');

  await knex.schema.createTable('order_items', (table) => {
    table.uuid('id').primary();
    table.uuid('order_id').notNullable().references('id').inTable('orders').onDelete('CASCADE');
    table.uuid('product_id').notNullable().references('id').inTable('products').onDelete('RESTRICT');
    table.string('product_name', 200).notNullable();
    table.double('unit_price').notNullable();
    table.integer('quantity').notNullable();
    table.index('product_id', 'order_items_product_id_idx');
  });
  await knex.raw('ALTER TABLE order_items ADD CONSTRAINT order_items_unit_price_check CHECK (unit_price >= 0)');
  await knex.raw('ALTER TABLE order_items ADD CONSTRAINT order_items_quantity_check CHECK (quantity BETWEEN 1 AND 99)');
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('order_items');
  await knex.schema.dropTableIfExists('orders');
  await knex.schema.dropTableIfExists('cart_items');
  await knex.schema.dropTableIfExists('carts');
  await knex.schema.dropTableIfExists('products');
  await knex.raw('ALTER TABLE IF EXISTS users DROP COLUMN IF EXISTS seller_id');
  await knex.schema.dropTableIfExists('sellers');
  await knex.schema.dropTableIfExists('users');
};
