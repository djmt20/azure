exports.up = async function up(knex) {
  await knex.schema.alterTable('orders', (table) => {
    table.string('payout_status', 20).notNullable().defaultTo('pending');
    table.string('stripe_transfer_id', 255);
    table.index('payout_status', 'orders_payout_status_idx');
  });
  await knex.raw("ALTER TABLE orders ADD CONSTRAINT orders_payout_status_check CHECK (payout_status IN ('pending', 'transferred', 'not_required'))");
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('orders', (table) => {
    table.dropIndex('payout_status', 'orders_payout_status_idx');
    table.dropColumn('stripe_transfer_id');
    table.dropColumn('payout_status');
  });
};
