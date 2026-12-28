import { Router } from 'express';
import { z } from 'zod';
import { isForeignKeyViolation, isNotFound, isUniqueViolation } from '../lib/db-errors.js';
import { conflict, notFound } from '../lib/errors.js';
import prisma from '../lib/prisma.js';
import { saveWithSlug } from '../lib/slug.js';
import { parse, parseId } from '../lib/validate.js';
import { authenticate, requireRole } from '../middlewares/authenticate.js';

const categorySchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
});

const admin = [authenticate, requireRole('ADMIN')];

// Slugs that start with base, leaving out the category being renamed.
const takenSlugs = (exceptId?: number) => (base: string) =>
  prisma.category.findMany({
    where: { slug: { startsWith: base }, ...(exceptId === undefined ? {} : { NOT: { id: exceptId } }) },
    select: { slug: true },
  });

// A taken slug gets the next free one, so what is left is a taken name.
const fail = (error: unknown): never => {
  if (isUniqueViolation(error)) throw conflict('Category already exists');
  if (isNotFound(error)) throw notFound('Category');
  throw error;
};

const router = Router();

router.get('/', async (_req, res) => {
  res.json(await prisma.category.findMany({ orderBy: { name: 'asc' } }));
});

router.get('/:id', async (req, res) => {
  const category = await prisma.category.findUnique({ where: { id: parseId(req.params.id, 'category') } });

  if (!category) {
    throw notFound('Category');
  }

  res.json(category);
});

router.post('/', ...admin, async (req, res) => {
  const { name } = parse(categorySchema, req.body);
  const category = await saveWithSlug(name, takenSlugs(), (slug) =>
    prisma.category.create({ data: { name, slug } }),
  ).catch(fail);

  res.status(201).json(category);
});

router.patch('/:id', ...admin, async (req, res) => {
  const id = parseId(req.params.id, 'category');
  const { name } = parse(categorySchema, req.body);
  const category = await saveWithSlug(name, takenSlugs(id), (slug) =>
    prisma.category.update({ where: { id }, data: { name, slug } }),
  ).catch(fail);

  res.json(category);
});

router.delete('/:id', ...admin, async (req, res) => {
  const id = parseId(req.params.id, 'category');

  // Products point to their category, and the foreign key refuses the delete.
  await prisma.category.delete({ where: { id } }).catch((error: unknown) => {
    if (isForeignKeyViolation(error)) throw conflict('Category has products');
    fail(error);
  });

  res.status(204).send();
});

export default router;
