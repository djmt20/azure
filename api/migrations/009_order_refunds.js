exports.up = async function up(knex) {
  await knex.schema.alterTable('orders', (table) => {
    table.string('stripe_refund_id', 255);
    table.double('refunded_total');
  });
  await knex.raw('ALTER TABLE orders DROP CONSTRAINT orders_payment_status_check');
  await knex.raw("ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunding', 'refunded', 'refund_failed'))");
  await knex.raw('ALTER TABLE orders DROP CONSTRAINT orders_payout_status_check');
  await knex.raw("ALTER TABLE orders ADD CONSTRAINT orders_payout_status_check CHECK (payout_status IN ('pending', 'transferred', 'not_required', 'reversed'))");
};

// Fails if any order has been refunded, rather than losing the record of it.
exports.down = async function down(knex) {
  await knex.raw('ALTER TABLE orders DROP CONSTRAINT orders_payment_status_check');
  await knex.raw("ALTER TABLE orders ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IN ('pending', 'paid', 'failed'))");
  await knex.raw('ALTER TABLE orders DROP CONSTRAINT orders_payout_status_check');
  await knex.raw("ALTER TABLE orders ADD CONSTRAINT orders_payout_status_check CHECK (payout_status IN ('pending', 'transferred', 'not_required'))");
  await knex.schema.alterTable('orders', (table) => {
    table.dropColumn('refunded_total');
    table.dropColumn('stripe_refund_id');
  });
};
