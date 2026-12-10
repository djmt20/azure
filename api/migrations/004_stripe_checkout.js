exports.up = async function up(knex) {
  await knex.schema.alterTable('sellers', (table) => {
    table.string('stripe_account_id', 128).unique();
  });

  await knex.schema.createTable('checkout_sessions', (table) => {
    table.uuid('id').primary();
    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('RESTRICT');
    table.uuid('cart_id').notNullable().references('id').inTable('carts').onDelete('RESTRICT');
    table.string('stripe_session_id', 255).unique();
    table.string('status', 20).notNullable().defaultTo('pending');
    table.jsonb('shipping_address').notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index(['user_id', 'created_at'], 'checkout_sessions_user_created_idx');
  });

  await knex.raw("ALTER TABLE checkout_sessions ADD CONSTRAINT checkout_sessions_status_check CHECK (status IN ('pending', 'paid', 'fulfilled', 'failed', 'expired'))");

  await knex.schema.createTable('checkout_session_items', (table) => {
    table.uuid('id').primary();
    table.uuid('checkout_session_id').notNullable().references('id').inTable('checkout_sessions').onDelete('CASCADE');
    table.uuid('seller_id').notNullable().references('id').inTable('sellers').onDelete('RESTRICT');
    table.uuid('product_id').notNullable().references('id').inTable('products').onDelete('RESTRICT');
    table.string('product_name', 200).notNullable();
    table.double('unit_price').notNullable();
    table.integer('quantity').notNullable();
    table.index('checkout_session_id', 'checkout_session_items_session_idx');
  });

  await knex.raw('ALTER TABLE checkout_session_items ADD CONSTRAINT checkout_session_items_unit_price_check CHECK (unit_price >= 0)');
  await knex.raw('ALTER TABLE checkout_session_items ADD CONSTRAINT checkout_session_items_quantity_check CHECK (quantity BETWEEN 1 AND 99)');

  await knex.schema.alterTable('orders', (table) => {
    table.uuid('checkout_session_id').references('id').inTable('checkout_sessions').onDelete('RESTRICT');
    table.string('stripe_payment_intent_id', 255);
    table.index('checkout_session_id', 'orders_checkout_session_idx');
  });

  await knex.schema.createTable('stripe_events', (table) => {
    table.string('id', 255).primary();
    table.string('type', 100).notNullable();
    table.timestamp('processed_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('stripe_events');
  await knex.schema.alterTable('orders', (table) => {
    table.dropIndex('checkout_session_id', 'orders_checkout_session_idx');
    table.dropColumn('stripe_payment_intent_id');
    table.dropColumn('checkout_session_id');
  });
  await knex.schema.dropTableIfExists('checkout_session_items');
  await knex.schema.dropTableIfExists('checkout_sessions');
  await knex.schema.alterTable('sellers', (table) => table.dropColumn('stripe_account_id'));
};
