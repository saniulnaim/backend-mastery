import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ZodQuery } from '../common/docs/zod-params.js';
import { Role } from '../users/entities/user.entity.js';
import {
  lowStockQuerySchema,
  salesByDayQuerySchema,
  topProductsQuerySchema,
  type LowStockQuery,
  type SalesByDayQuery,
  type TopProductsQuery,
} from './dto/stats.dto.js';
import { StatsService } from './stats.service.js';

@Controller('admin/stats')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
export class StatsController {
  constructor(private readonly statsService: StatsService) {}

  @Get('sales-by-day')
  salesByDay(@ZodQuery(salesByDayQuerySchema) query: SalesByDayQuery) {
    return this.statsService.salesByDay(query);
  }

  @Get('low-stock')
  lowStock(@ZodQuery(lowStockQuerySchema) query: LowStockQuery) {
    return this.statsService.lowStock(query);
  }

  @Get('top-products')
  topProducts(@ZodQuery(topProductsQuerySchema) query: TopProductsQuery) {
    return this.statsService.topProducts(query);
  }
}
