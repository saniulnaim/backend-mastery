import { queryRaw, sql } from '../lib/raw.js';
import type {
  LowStockQuery,
  SalesByDayQuery,
  TopProductsQuery,
} from '../validations/stats.validation.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

interface SalesRow {
  date: string;
  orders: number;
  revenueCents: number;
}

export async function salesByDay(query: SalesByDayQuery) {
  const to = query.to ?? isoDay(new Date());
  const from =
    query.from ?? isoDay(new Date(new Date(to).getTime() - 29 * DAY_MS));

  const rows = await queryRaw<SalesRow>(sql`
    SELECT
      date(createdAt)   AS date,
      COUNT(*)          AS orders,
      SUM(totalCents)   AS revenueCents
    FROM "Order"
    WHERE status != 'CANCELLED'
      AND date(createdAt) BETWEEN ${from} AND ${to}
    GROUP BY date(createdAt)
    ORDER BY date ASC
  `);

  return {
    from,
    to,
    totalOrders: rows.reduce((sum, r) => sum + r.orders, 0),
    totalRevenueCents: rows.reduce((sum, r) => sum + r.revenueCents, 0),
    data: rows,
  };
}

interface TopProductRow {
  productId: number;
  name: string;
  slug: string;
  unitsSold: number;
  revenueCents: number;
}

/**
 * Best sellers by units sold. Cancelled orders are excluded.
 */
export async function topProducts(query: TopProductsQuery) {
  const from = query.from ?? null;
  const to = query.to ?? null;

  return queryRaw<TopProductRow>(sql`
    SELECT
      p.id                                   AS productId,
      p.name                                 AS name,
      p.slug                                 AS slug,
      SUM(oi.quantity)                       AS unitsSold,
      SUM(oi.quantity * oi.unitPriceCents)   AS revenueCents
    FROM OrderItem oi
    JOIN "Order" o ON o.id = oi.orderId
    JOIN Product p ON p.id = oi.productId
    WHERE o.status != 'CANCELLED'
      AND (${from} IS NULL OR date(o.createdAt) >= ${from})
      AND (${to}   IS NULL OR date(o.createdAt) <= ${to})
    GROUP BY p.id
    ORDER BY unitsSold DESC, p.id ASC
    LIMIT ${query.limit}
  `);
}

interface LowStockRow {
  productId: number;
  name: string;
  slug: string;
  category: string;
  stock: number;
}

/**
 * Products with stock <= threshold, lowest stock first.
 */
export async function lowStock(query: LowStockQuery) {
  const category = query.category ?? null;

  const data = await queryRaw<LowStockRow>(sql`
    SELECT
      p.id     AS productId,
      p.name   AS name,
      p.slug   AS slug,
      c.name   AS category,
      p.stock  AS stock
    FROM Product p
    JOIN Category c ON c.id = p.categoryId
    WHERE p.stock <= ${query.threshold}
      AND (${category} IS NULL OR c.slug = ${category})
    ORDER BY p.stock ASC, p.name ASC
    LIMIT ${query.limit}
  `);

  return { threshold: query.threshold, count: data.length, data };
}
