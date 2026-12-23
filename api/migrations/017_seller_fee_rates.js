/**
 * An admin can set the share of a seller's product sales that the marketplace keeps. Empty means the
 * platform's default (STRIPE_PLATFORM_FEE_RATE). Each checkout line keeps the rate of its seller when
 * the buyer checked out, so a later change never alters what an existing order pays out. Older lines
 * have none, and use the rate saved with their Stripe payment.
 */
const TABLES = ['sellers', 'checkout_session_items'];

exports.up = async (knex) => {
  for (const name of TABLES) {
    await knex.schema.alterTable(name, (table) => {
      table.double('fee_rate');
    });
    await knex.raw(`ALTER TABLE ${name} ADD CONSTRAINT ${name}_fee_rate_check CHECK (fee_rate IS NULL OR (fee_rate >= 0 AND fee_rate < 1))`);
  }
};

exports.down = async (knex) => {
  for (const name of [...TABLES].reverse()) {
    await knex.schema.alterTable(name, (table) => {
      table.dropColumn('fee_rate');
    });
  }
};
