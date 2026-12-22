import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
  type RouteConfig,
} from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import {
  changePasswordSchema,
  forgotPasswordSchema,
  googleLoginSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailQuerySchema,
} from '../validations/auth.validation.js';
import {
  addCartItemSchema,
  updateCartItemSchema,
} from '../validations/cart.validation.js';
import { categorySchema } from '../validations/category.validation.js';
import {
  listOrdersQuerySchema,
  updateOrderStatusSchema,
} from '../validations/order.validation.js';
import {
  createProductSchema,
  listProductsQuerySchema,
  updateProductSchema,
} from '../validations/product.validation.js';
import {
  createReviewSchema,
  listReviewsQuerySchema,
} from '../validations/review.validation.js';
import {
  lowStockQuerySchema,
  salesByDayQuerySchema,
  topProductsQuerySchema,
} from '../validations/stats.validation.js';
import {
  createTaskSchema,
  updateTaskSchema,
} from '../validations/task.validation.js';

// The request side of the docs is generated from the same Zod schemas the
// controllers validate with, so it cannot drift from the real validation.
// A new route still has to be registered here to show up in /docs.

const registry = new OpenAPIRegistry();

const bearerAuth = registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description: 'Token returned by POST /auth/login or POST /auth/register',
});

type Access = 'public' | 'user' | 'admin';

interface RouteDoc {
  method: RouteConfig['method'];
  path: string;
  tag: string;
  summary: string;
  access?: Access;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodType;
  /** success status code -> description */
  success: Record<number, string>;
  /** extra error status codes this route can return */
  errors?: Record<number, string>;
}

const idParam = (name = 'id') =>
  z.object({ [name]: z.coerce.number().int().positive() });

function route(doc: RouteDoc): void {
  const access = doc.access ?? 'public';
  const responses: RouteConfig['responses'] = {};

  for (const [status, description] of Object.entries(doc.success)) {
    responses[status] = { description };
  }

  if (doc.body || doc.query || doc.params) {
    responses[400] = { description: 'Validation failed' };
  }
  if (access !== 'public') {
    responses[401] = { description: 'Missing or invalid token' };
  }
  if (access === 'admin') {
    responses[403] = { description: 'Admin role required' };
  }
  for (const [status, description] of Object.entries(doc.errors ?? {})) {
    responses[status] = { description };
  }

  registry.registerPath({
    method: doc.method,
    path: doc.path,
    tags: [doc.tag],
    summary: access === 'admin' ? `${doc.summary} (admin)` : doc.summary,
    ...(access === 'public' ? {} : { security: [{ [bearerAuth.name]: [] }] }),
    request: {
      ...(doc.params ? { params: doc.params } : {}),
      ...(doc.query ? { query: doc.query } : {}),
      ...(doc.body
        ? { body: { content: { 'application/json': { schema: doc.body } } } }
        : {}),
    },
    responses,
  });
}

// Health
route({
  method: 'get',
  path: '/health',
  tag: 'Health',
  summary: 'Health check',
  success: { 200: 'Server is running' },
});

// Auth
route({
  method: 'post',
  path: '/auth/register',
  tag: 'Auth',
  summary: 'Register a new user',
  body: registerSchema,
  success: { 201: 'User created' },
  errors: { 409: 'Email already in use' },
});
route({
  method: 'post',
  path: '/auth/login',
  tag: 'Auth',
  summary: 'Log in and get a JWT',
  body: loginSchema,
  success: { 200: 'Logged in' },
  errors: { 401: 'Invalid credentials', 429: 'Too many attempts' },
});
route({
  method: 'post',
  path: '/auth/refresh',
  tag: 'Auth',
  summary: 'Trade a refresh token for a new access token and refresh token',
  body: refreshSchema,
  success: { 200: 'New token pair; the old refresh token no longer works' },
  errors: { 401: 'Invalid, used or expired refresh token' },
});
route({
  method: 'post',
  path: '/auth/logout',
  tag: 'Auth',
  summary: 'Revoke a refresh token (log out this device)',
  body: refreshSchema,
  success: { 204: 'Logged out; also returned for unknown tokens' },
});
route({
  method: 'post',
  path: '/auth/logout-all',
  tag: 'Auth',
  summary: 'Revoke every refresh token of the current user (log out everywhere)',
  access: 'user',
  success: { 204: 'All sessions ended' },
});
route({
  method: 'post',
  path: '/auth/change-password',
  tag: 'Auth',
  summary: 'Change the password and end all sessions',
  access: 'user',
  body: changePasswordSchema,
  success: { 204: 'Password changed; all refresh tokens revoked' },
  errors: { 400: 'Validation failed or current password is incorrect' },
});
route({
  method: 'post',
  path: '/auth/send-verification',
  tag: 'Auth',
  summary: 'Email a new verification link to the current user',
  access: 'user',
  success: { 202: 'Verification email sent' },
  errors: { 409: 'Email already verified' },
});
route({
  method: 'get',
  path: '/auth/verify-email',
  tag: 'Auth',
  summary: 'Verify an email address with the token from the email',
  query: verifyEmailQuerySchema,
  success: { 200: 'Email verified' },
  errors: { 400: 'Invalid, used or expired token' },
});
route({
  method: 'post',
  path: '/auth/forgot-password',
  tag: 'Auth',
  summary: 'Email a password reset token',
  body: forgotPasswordSchema,
  success: { 202: 'Always returned, whether or not the email has an account' },
  errors: { 429: 'Too many attempts' },
});
route({
  method: 'post',
  path: '/auth/reset-password',
  tag: 'Auth',
  summary: 'Set a new password with the token from the reset email',
  body: resetPasswordSchema,
  success: { 204: 'Password changed; all sessions ended' },
  errors: {
    400: 'Validation failed, or the token is invalid, used or expired',
    429: 'Too many attempts',
  },
});
route({
  method: 'post',
  path: '/auth/google',
  tag: 'Auth',
  summary: 'Sign in (or sign up) with a Google ID token',
  body: googleLoginSchema,
  success: { 200: 'Signed in; same response as POST /auth/login' },
  errors: {
    401: 'Invalid Google token, or Google email not verified',
    409: 'Email is linked to a different Google account',
    429: 'Too many attempts',
    503: 'Google login is not configured (GOOGLE_CLIENT_ID missing)',
  },
});
route({
  method: 'get',
  path: '/auth/me',
  tag: 'Auth',
  summary: 'Get the current user',
  access: 'user',
  success: { 200: 'Current user profile' },
});

// Categories
route({
  method: 'get',
  path: '/categories',
  tag: 'Categories',
  summary: 'List categories',
  success: { 200: 'List of categories' },
});
route({
  method: 'get',
  path: '/categories/{id}',
  tag: 'Categories',
  summary: 'Get a category',
  params: idParam(),
  success: { 200: 'The category' },
  errors: { 404: 'Category not found' },
});
route({
  method: 'post',
  path: '/categories',
  tag: 'Categories',
  summary: 'Create a category',
  access: 'admin',
  body: categorySchema,
  success: { 201: 'Category created' },
  errors: { 409: 'Category already exists' },
});
route({
  method: 'patch',
  path: '/categories/{id}',
  tag: 'Categories',
  summary: 'Update a category',
  access: 'admin',
  params: idParam(),
  body: categorySchema,
  success: { 200: 'Category updated' },
  errors: { 404: 'Category not found', 409: 'Category already exists' },
});
route({
  method: 'delete',
  path: '/categories/{id}',
  tag: 'Categories',
  summary: 'Delete a category',
  access: 'admin',
  params: idParam(),
  success: { 204: 'Category deleted' },
  errors: { 404: 'Category not found', 409: 'Category still has products' },
});

// Products
route({
  method: 'get',
  path: '/products',
  tag: 'Products',
  summary: 'List products with filters, sorting and pagination',
  query: listProductsQuerySchema,
  success: { 200: 'Page of products' },
});
route({
  method: 'get',
  path: '/products/{id}',
  tag: 'Products',
  summary: 'Get a product',
  params: idParam(),
  success: { 200: 'The product' },
  errors: { 404: 'Product not found' },
});
route({
  method: 'post',
  path: '/products',
  tag: 'Products',
  summary: 'Create a product',
  access: 'admin',
  body: createProductSchema,
  success: { 201: 'Product created' },
  errors: { 404: 'Category not found' },
});
route({
  method: 'patch',
  path: '/products/{id}',
  tag: 'Products',
  summary: 'Update a product',
  access: 'admin',
  params: idParam(),
  body: updateProductSchema,
  success: { 200: 'Product updated' },
  errors: { 404: 'Product or category not found' },
});
route({
  method: 'delete',
  path: '/products/{id}',
  tag: 'Products',
  summary: 'Delete a product',
  access: 'admin',
  params: idParam(),
  success: { 204: 'Product deleted' },
  errors: { 404: 'Product not found', 409: 'Product has been ordered' },
});

route({
  method: 'get',
  path: '/products/{id}/reviews',
  tag: 'Products',
  summary: 'List reviews of a product (newest first)',
  params: idParam(),
  query: listReviewsQuerySchema,
  success: { 200: 'Page of reviews' },
  errors: { 404: 'Product not found' },
});
route({
  method: 'get',
  path: '/products/{id}/rating-summary',
  tag: 'Products',
  summary: 'Average rating, review count and 1-5 star histogram',
  params: idParam(),
  success: { 200: 'Rating summary' },
  errors: { 404: 'Product not found' },
});
route({
  method: 'post',
  path: '/products/{id}/reviews',
  tag: 'Products',
  summary: 'Review a product (one review per user)',
  access: 'user',
  params: idParam(),
  body: createReviewSchema,
  success: { 201: 'Review created' },
  errors: { 404: 'Product not found', 409: 'Already reviewed' },
});

// Admin stats
route({
  method: 'get',
  path: '/admin/stats/sales-by-day',
  tag: 'Admin stats',
  summary: 'Orders and revenue per day (cancelled excluded, default last 30 days)',
  access: 'admin',
  query: salesByDayQuerySchema,
  success: { 200: 'Sales per day' },
});
route({
  method: 'get',
  path: '/admin/stats/top-products',
  tag: 'Admin stats',
  summary: 'Best-selling products by units sold (cancelled excluded)',
  access: 'admin',
  query: topProductsQuerySchema,
  success: { 200: 'Top products' },
});
route({
  method: 'get',
  path: '/admin/stats/low-stock',
  tag: 'Admin stats',
  summary: 'Products at or below a stock threshold, lowest first',
  access: 'admin',
  query: lowStockQuerySchema,
  success: { 200: 'Low-stock products' },
});

// Cart
route({
  method: 'get',
  path: '/cart',
  tag: 'Cart',
  summary: 'Get the current user cart',
  access: 'user',
  success: { 200: 'The cart' },
});
route({
  method: 'delete',
  path: '/cart',
  tag: 'Cart',
  summary: 'Remove every item from the cart',
  access: 'user',
  success: { 204: 'Cart cleared' },
});
route({
  method: 'post',
  path: '/cart/items',
  tag: 'Cart',
  summary: 'Add a product to the cart',
  access: 'user',
  body: addCartItemSchema,
  success: { 201: 'Item added' },
  errors: { 404: 'Product not found', 409: 'Not enough stock' },
});
route({
  method: 'patch',
  path: '/cart/items/{itemId}',
  tag: 'Cart',
  summary: 'Change the quantity of a cart item',
  access: 'user',
  params: idParam('itemId'),
  body: updateCartItemSchema,
  success: { 200: 'Item updated' },
  errors: { 404: 'Cart item not found', 409: 'Not enough stock' },
});
route({
  method: 'delete',
  path: '/cart/items/{itemId}',
  tag: 'Cart',
  summary: 'Remove an item from the cart',
  access: 'user',
  params: idParam('itemId'),
  success: { 204: 'Item removed' },
  errors: { 404: 'Cart item not found' },
});

// Orders
route({
  method: 'post',
  path: '/orders',
  tag: 'Orders',
  summary: 'Check out the current cart into an order',
  access: 'user',
  success: { 201: 'Order created' },
  errors: { 409: 'Cart is empty, or not enough stock' },
});
route({
  method: 'get',
  path: '/orders',
  tag: 'Orders',
  summary: 'List orders (own orders, or all orders for an admin)',
  access: 'user',
  query: listOrdersQuerySchema,
  success: { 200: 'Page of orders' },
});
route({
  method: 'get',
  path: '/orders/{id}',
  tag: 'Orders',
  summary: 'Get an order',
  access: 'user',
  params: idParam(),
  success: { 200: 'The order' },
  errors: { 404: 'Order not found' },
});
route({
  method: 'patch',
  path: '/orders/{id}/status',
  tag: 'Orders',
  summary: 'Change the status of an order',
  access: 'admin',
  params: idParam(),
  body: updateOrderStatusSchema,
  success: { 200: 'Order updated' },
  errors: { 404: 'Order not found', 409: 'Invalid status transition' },
});
route({
  method: 'post',
  path: '/orders/{id}/cancel',
  tag: 'Orders',
  summary: 'Cancel your own order',
  access: 'user',
  params: idParam(),
  success: { 200: 'Order cancelled' },
  errors: { 404: 'Order not found', 409: 'Invalid status transition' },
});

// Tasks
route({
  method: 'get',
  path: '/tasks',
  tag: 'Tasks',
  summary: 'List tasks',
  query: z.object({ completed: z.enum(['true', 'false']).optional() }),
  success: { 200: 'List of tasks' },
});
route({
  method: 'get',
  path: '/tasks/{id}',
  tag: 'Tasks',
  summary: 'Get a task',
  params: idParam(),
  success: { 200: 'The task' },
  errors: { 404: 'Task not found' },
});
route({
  method: 'post',
  path: '/tasks',
  tag: 'Tasks',
  summary: 'Create a task',
  body: createTaskSchema,
  success: { 201: 'Task created' },
});
route({
  method: 'patch',
  path: '/tasks/{id}',
  tag: 'Tasks',
  summary: 'Update a task',
  params: idParam(),
  body: updateTaskSchema,
  success: { 200: 'Task updated' },
  errors: { 404: 'Task not found' },
});
route({
  method: 'delete',
  path: '/tasks/{id}',
  tag: 'Tasks',
  summary: 'Delete a task',
  params: idParam(),
  success: { 204: 'Task deleted' },
  errors: { 404: 'Task not found' },
});

export const openapiDocument = new OpenApiGeneratorV3(
  registry.definitions,
).generateDocument({
  openapi: '3.0.0',
  info: {
    title: 'Project Express API',
    version: '1.0.0',
    description: 'E-commerce API: auth, categories, products, cart and orders.',
  },
});
