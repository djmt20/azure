/**
 * Each seller prices in US or Canadian dollars, and buyers are charged in it. A checkout covers one
 * currency, and its orders keep it. Everything before this was in US dollars.
 */
const TABLES = ['sellers', 'checkout_sessions', 'orders'];

exports.up = async (knex) => {
  for (const name of TABLES) {
    await knex.schema.alterTable(name, (table) => {
      table.string('currency', 3).notNullable().defaultTo('usd');
    });
    await knex.raw(`ALTER TABLE ${name} ADD CONSTRAINT ${name}_currency_check CHECK (currency IN ('usd', 'cad'))`);
  }
};

exports.down = async (knex) => {
  for (const name of [...TABLES].reverse()) {
    await knex.schema.alterTable(name, (table) => {
      table.dropColumn('currency');
    });
  }
};
