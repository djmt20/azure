const sellerUserId = '1adebe54-a190-41dc-8522-864ff9b16ef3';
const sellerId = '10471492-aa0a-4b86-b5d2-e50cc1e6b32d';
const productId = '31d361ff-fb9e-4793-aeb9-49af6d4a2f45';

exports.up = async function up(knex) {
  await knex('users')
    .insert({
      id: sellerUserId,
      email: 'seller-6@example.invalid',
      password_hash: 'not-for-login',
      display_name: 'seller-6',
      role: 'seller',
    })
    .onConflict('id')
    .merge(['display_name', 'role']);

  await knex('sellers')
    .insert({
      id: sellerId,
      user_id: sellerUserId,
      display_name: 'seller-6',
      bio: 'seller-6',
      storefront_slug: 'seller-6com',
    })
    .onConflict('id')
    .merge(['display_name', 'bio', 'storefront_slug']);

  await knex('users').where({ id: sellerUserId }).update({ seller_id: sellerId });

  await knex('products')
    .insert({
      id: productId,
      seller_id: sellerId,
      slug: 'seller6-product',
      name: 'seller6-product',
      description: 'seller6-product',
      category: 'device',
      price: 99.96,
      inventory: 3,
      image_url: 'https://store.storeimages.cdn-apple.com/1/as-images.apple.com/is/ultra-case-unselect-gallery-1-202609_GEO_CA?wid=5120&hei=3280&fmt=p-jpg&qlt=80&.v=aTVJSEliNW9jb25zalBlTm16VmMxcWpkNHRJWDMzcTg3NWRxV0pydTcvSVk2ekhsUisvc1AxZVJ2ZGdwYzRDTEtZMGFKbG9yanhQdjZDS1dZUFFhRWJZc3g4ZkhUVEc0bFNFL1l3MHJZd1VJeEVnZ2ltOG42S3ZNV0w2c0pLWXk',
      is_active: true,
    })
    .onConflict('slug')
    .merge([
      'seller_id',
      'name',
      'description',
      'category',
      'price',
      'inventory',
      'image_url',
      'is_active',
    ]);
};

exports.down = async function down(knex) {
  await knex('products').where({ id: productId }).delete();
};
