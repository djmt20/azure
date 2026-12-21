exports.up = async function up(knex) {
  await knex.schema.alterTable('orders', (table) => {
    table.timestamp('refund_requested_at', { useTz: true });
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('orders', (table) => table.dropColumn('refund_requested_at'));
};
