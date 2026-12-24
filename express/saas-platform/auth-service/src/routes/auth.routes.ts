import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { Prisma, type User } from '../generated/prisma/client.js';
import { conflict, unauthorized } from '../lib/errors.js';
import prisma from '../lib/prisma.js';
import { signToken } from '../lib/tokens.js';
import { parse } from '../lib/validate.js';
import { authenticate, currentAuth } from '../middlewares/authenticate.js';

const registerSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8).max(72),
  name: z.string().trim().min(1).max(100),
});

const loginSchema = z.strictObject({
  email: z.string().trim().toLowerCase().min(1),
  password: z.string().min(1),
});

// Never send passwordHash.
const publicUser = (user: User) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role,
});

const session = (user: User) => ({
  user: publicUser(user),
  token: signToken({ id: user.id, role: user.role }),
});

// Login compares against this when the email is unknown, so an unknown email
// costs the same bcrypt work as a wrong password and the response time doesn't
// reveal which emails are registered. Same cost factor (10) as real hashes.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const router = Router();

router.post('/register', async (req, res) => {
  const input = parse(registerSchema, req.body);

  const passwordHash = await bcrypt.hash(input.password, 10);

  // No "does this email exist?" check first: two signups at the same moment
  // would both pass it. The unique index on email decides instead, and its
  // error (P2002) becomes a 409.
  const user = await prisma.user
    .create({ data: { email: input.email, name: input.name, passwordHash } })
    .catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflict('Email already registered');
      }
      throw error;
    });

  res.status(201).json(session(user));
});

router.post('/login', async (req, res) => {
  const input = parse(loginSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email } });

  // Always run bcrypt, and give the same message for "no such user" and
  // "wrong password", so neither the answer nor its timing reveals which
  // emails are registered.
  const passwordMatches = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !passwordMatches) {
    throw unauthorized('Invalid email or password');
  }

  res.json(session(user));
});

router.get('/me', authenticate, async (_req, res) => {
  const user = await prisma.user.findUnique({ where: { id: currentAuth(res).id } });

  // The token is valid but the user was deleted since it was issued.
  if (!user) {
    throw unauthorized();
  }

  res.json(publicUser(user));
});

export default router;
