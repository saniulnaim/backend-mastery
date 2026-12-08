import bcrypt from 'bcryptjs';
import prisma from '../src/lib/prisma.js';
import { slugify } from '../src/lib/slug.js';

const catalog: Record<string, [name: string, priceCents: number, stock: number][]> = {
  Electronics: [
    ['Wireless Mouse', 1999, 50],
    ['Mechanical Keyboard', 8999, 25],
    ['USB-C Hub', 3499, 40],
    ['Noise Cancelling Headphones', 12999, 15],
    ['Webcam 1080p', 5999, 30],
  ],
  Books: [
    ['Clean Code', 3499, 20],
    ['The Pragmatic Programmer', 4299, 18],
    ['Designing Data-Intensive Applications', 5499, 12],
    ['Refactoring', 4799, 10],
    ['Node.js Design Patterns', 3999, 14],
  ],
  Home: [
    ['Desk Lamp', 2499, 35],
    ['Standing Desk Mat', 3999, 22],
    ['Ceramic Mug', 1299, 100],
    ['Water Bottle', 1899, 80],
    ['Cable Organizer', 899, 120],
  ],
  Accessories: [
    ['Laptop Sleeve', 2999, 45],
    ['Backpack', 6499, 28],
    ['Phone Stand', 1599, 60],
    ['Sticker Pack', 599, 200],
    ['Out of Stock Gadget', 4999, 0],
  ],
};

const customers = ['alice', 'bob', 'carol'];

// [product name, rating by alice, bob, carol (0 = no review)], comment
const reviews: [string, [number, number, number], string][] = [
  ['Wireless Mouse', [5, 4, 4], 'Works well and the battery lasts.'],
  ['Mechanical Keyboard', [5, 5, 3], 'Great typing feel, a bit loud.'],
  ['Clean Code', [4, 5, 0], 'Still worth reading.'],
  ['Desk Lamp', [3, 0, 4], 'Does the job.'],
  ['Backpack', [0, 2, 1], 'Zipper broke after a month.'],
];

async function main() {
  const adminPassword = process.env.ADMIN_PASSWORD ?? 'admin12345';

  await prisma.user.upsert({
    where: { email: 'admin@example.com' },
    update: { emailVerifiedAt: new Date() }, // also fixes a database seeded before verification existed
    create: {
      email: 'admin@example.com',
      name: 'Admin',
      role: 'ADMIN',
      passwordHash: await bcrypt.hash(adminPassword, 10),
      emailVerifiedAt: new Date(),
    },
  });

  const customerPassword = await bcrypt.hash('customer12345', 10);
  const users = [];
  for (const name of customers) {
    const email = `${name}@example.com`;
    users.push(
      await prisma.user.upsert({
        where: { email },
        update: { emailVerifiedAt: new Date() }, // also fixes a database seeded before verification existed
        create: {
          email,
          name: name.charAt(0).toUpperCase() + name.slice(1),
          passwordHash: customerPassword,
          emailVerifiedAt: new Date(),
        },
      }),
    );
  }

  for (const [categoryName, products] of Object.entries(catalog)) {
    const category = await prisma.category.upsert({
      where: { slug: slugify(categoryName) },
      update: {},
      create: { name: categoryName, slug: slugify(categoryName) },
    });

    for (const [name, priceCents, stock] of products) {
      await prisma.product.upsert({
        where: { slug: slugify(name) },
        update: {},
        create: {
          name,
          slug: slugify(name),
          description: `${name} from the ${categoryName} collection.`,
          priceCents,
          stock,
          categoryId: category.id,
        },
      });
    }
  }

  for (const [productName, ratings, comment] of reviews) {
    const product = await prisma.product.findUnique({ where: { slug: slugify(productName) } });
    if (!product) continue;

    for (const [i, rating] of ratings.entries()) {
      if (rating === 0) continue;
      const user = users[i];
      if (!user) continue;
      const key = { userId: user.id, productId: product.id };
      await prisma.review.upsert({
        where: { userId_productId: key },
        update: {},
        create: { ...key, rating, comment },
      });
    }
  }
}

try {
  await main();
  console.log('Seed complete');
} finally {
  await prisma.$disconnect();
}
