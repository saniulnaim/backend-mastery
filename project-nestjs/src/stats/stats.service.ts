import { Injectable } from '@nestjs/common';
import type {
  LowStockQuery,
  SalesByDayQuery,
  TopProductsQuery,
} from './dto/stats.dto.js';
import { StatsRepository } from './stats.repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

@Injectable()
export class StatsService {
  constructor(private readonly stats: StatsRepository) {}

  /** Defaults to the last 30 days. */
  async salesByDay(query: SalesByDayQuery) {
    const to = query.to ?? isoDay(new Date());
    const from =
      query.from ?? isoDay(new Date(new Date(to).getTime() - 29 * DAY_MS));

    const data = await this.stats.salesByDay(from, to);

    return {
      from,
      to,
      totalOrders: data.reduce((sum, r) => sum + r.orders, 0),
      totalRevenueCents: data.reduce((sum, r) => sum + r.revenueCents, 0),
      data,
    };
  }

  async lowStock(query: LowStockQuery) {
    const data = await this.stats.lowStock(
      query.threshold,
      query.category ?? null,
      query.limit,
    );

    return { threshold: query.threshold, count: data.length, data };
  }

  topProducts(query: TopProductsQuery) {
    return this.stats.topProducts(query.from ?? null, query.to ?? null, query.limit);
  }
}
