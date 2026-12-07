import { queryRaw, sql } from '../lib/raw.js';
import type { SalesByDayQuery } from '../validations/stats.validation.js';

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
