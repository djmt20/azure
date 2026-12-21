// The language each person last used on the website, so that emails can match it.
const TABLES = ['users', 'admin_users'];

exports.up = async function up(knex) {
  for (const name of TABLES) {
    await knex.schema.alterTable(name, (table) => {
      table.string('language', 2).notNullable().defaultTo('en');
    });
    await knex.raw(`ALTER TABLE ${name} ADD CONSTRAINT ${name}_language_check CHECK (language IN ('en', 'fr'))`);
  }
};

exports.down = async function down(knex) {
  for (const name of TABLES) {
    await knex.schema.alterTable(name, (table) => table.dropColumn('language'));
  }
};
