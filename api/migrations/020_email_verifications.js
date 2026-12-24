/**
 * Emailed 6-digit codes that prove someone can read the email address on their account. Sellers confirm one
 * before their store is created. Only a hash of each code is kept; a code works once, for a short time, and
 * stops working after a few wrong tries. users.email_verified_at records when the address was confirmed.
 */
exports.up = async (knex) => {
  await knex.schema.createTable('email_verifications', (table) => {
    table.uuid('id').primary();
    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.string('code_hash', 64).notNullable();
    table.integer('attempts').notNullable().defaultTo(0);
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamp('used_at', { useTz: true });
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.index('user_id');
  });
  await knex.schema.alterTable('users', (table) => {
    table.timestamp('email_verified_at', { useTz: true });
  });
};

exports.down = async (knex) => {
  await knex.schema.alterTable('users', (table) => table.dropColumn('email_verified_at'));
  await knex.schema.dropTableIfExists('email_verifications');
};
