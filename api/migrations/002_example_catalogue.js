const sellerUserId = '00000000-0000-4000-8000-000000000101';
const sellerId = '00000000-0000-4000-8000-000000000201';

const products = [
  {
    id: '00000000-0000-4000-8000-000000000301',
    slug: 'riverstone-ceramic-mug',
    name: 'Riverstone Ceramic Mug',
    description: 'A hand-thrown stoneware mug with a soft speckled glaze and a generous, comfortable handle.',
    category: 'Ceramics',
    price: 38,
    inventory: 14,
    image_url: 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=1200&q=85',
  },
  {
    id: '00000000-0000-4000-8000-000000000302',
    slug: 'oak-serving-board',
    name: 'Oak Serving Board',
    description: 'A solid oak board finished by hand and made for slow suppers, shared bread, and morning coffee.',
    category: 'Kitchen',
    price: 64,
    inventory: 8,
    image_url: 'https://images.unsplash.com/photo-1556911220-bff31c812dba?auto=format&fit=crop&w=1200&q=85',
  },
  {
    id: '00000000-0000-4000-8000-000000000303',
    slug: 'woven-market-tote',
    name: 'Woven Market Tote',
    description: 'A sturdy natural-fiber tote with leather handles, sized for market mornings and weekend errands.',
    category: 'Accessories',
    price: 52,
    inventory: 11,
    image_url: 'https://images.unsplash.com/photo-1594223274512-ad4803739b7c?auto=format&fit=crop&w=1200&q=85',
  },
  {
    id: '00000000-0000-4000-8000-000000000304',
    slug: 'linen-table-napkins',
    name: 'Washed Linen Napkins',
    description: 'A set of four softly textured linen napkins in warm oat, garment-washed for an easy drape.',
    category: 'Home Textiles',
    price: 44,
    inventory: 16,
    image_url: 'https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=1200&q=85',
  },
  {
    id: '00000000-0000-4000-8000-000000000305',
    slug: 'botanical-soy-candle',
    name: 'Botanical Soy Candle',
    description: 'A clean-burning soy candle poured in small batches with notes of cedar, fig, and green leaves.',
    category: 'Home Fragrance',
    price: 28,
    inventory: 20,
    image_url: 'https://images.unsplash.com/photo-1603006905003-be475563bc59?auto=format&fit=crop&w=1200&q=85',
  },
  {
    id: '00000000-0000-4000-8000-000000000306',
    slug: 'brass-bud-vase',
    name: 'Hammered Brass Bud Vase',
    description: 'A compact, hand-hammered brass vase that brings a warm gleam to a shelf or bedside table.',
    category: 'Decor',
    price: 46,
    inventory: 6,
    image_url: 'https://images.unsplash.com/photo-1618220179428-22790b461013?auto=format&fit=crop&w=1200&q=85',
  },
];

exports.up = async function up(knex) {
  await knex('users')
    .insert({
      id: sellerUserId,
      email: 'studio@example.invalid',
      password_hash: 'not-for-login',
      display_name: 'Fieldwork Studio',
      role: 'seller',
    })
    .onConflict('id')
    .merge(['email', 'display_name', 'role']);

  await knex('sellers')
    .insert({
      id: sellerId,
      user_id: sellerUserId,
      display_name: 'Fieldwork Studio',
      bio: 'Useful, tactile objects made in small batches by independent makers.',
      storefront_slug: 'fieldwork-studio',
    })
    .onConflict('id')
    .merge(['display_name', 'bio', 'storefront_slug']);

  await knex('users').where({ id: sellerUserId }).update({ seller_id: sellerId });

  await knex('products')
    .insert(products.map((product) => ({ ...product, seller_id: sellerId })))
    .onConflict('id')
    .merge([
      'seller_id',
      'slug',
      'name',
      'description',
      'category',
      'price',
      'inventory',
      'image_url',
    ]);
};

exports.down = async function down(knex) {
  await knex('products').whereIn('id', products.map((product) => product.id)).delete();
  await knex('users').where({ id: sellerUserId }).update({ seller_id: null });
  await knex('sellers').where({ id: sellerId }).delete();
  await knex('users').where({ id: sellerUserId }).delete();
};
