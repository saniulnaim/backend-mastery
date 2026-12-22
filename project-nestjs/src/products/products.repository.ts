import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Like, Not, Repository } from 'typeorm';
import type { ListProductsQuery } from './dto/product.dto.js';
import { Product } from './entities/product.entity.js';

// every sort ends on id so pages never overlap
const sorts: Record<ListProductsQuery['sort'], [string, 'ASC' | 'DESC'][]> = {
  price_asc: [['p.priceCents', 'ASC'], ['p.id', 'ASC']],
  price_desc: [['p.priceCents', 'DESC'], ['p.id', 'ASC']],
  newest: [['p.createdAt', 'DESC'], ['p.id', 'DESC']],
  name: [['p.name', 'ASC'], ['p.id', 'ASC']],
};

/** All database access for products. The service keeps the rules and errors. */
@Injectable()
export class ProductsRepository {
  constructor(
    @InjectRepository(Product) private readonly repo: Repository<Product>,
  ) {}

  /** Filtered, sorted page of products plus the total number of matches. */
  async search(
    query: ListProductsQuery,
    skip: number,
    take: number,
  ): Promise<[Product[], number]> {
    const qb = this.repo.createQueryBuilder('p');

    if (query.q !== undefined) {
      // LIKE is case-insensitive in SQLite; escape so "%" and "_" match literally
      const term = `%${query.q.replace(/[\\%_]/g, '\\$&')}%`;
      qb.andWhere(
        "(p.name LIKE :term ESCAPE '\\' OR p.description LIKE :term ESCAPE '\\')",
        { term },
      );
    }
    if (query.categoryId !== undefined) {
      qb.andWhere('p.categoryId = :categoryId', { categoryId: query.categoryId });
    }
    if (query.minPrice !== undefined) {
      qb.andWhere('p.priceCents >= :minPrice', { minPrice: query.minPrice });
    }
    if (query.maxPrice !== undefined) {
      qb.andWhere('p.priceCents <= :maxPrice', { maxPrice: query.maxPrice });
    }
    if (query.inStock) {
      qb.andWhere('p.stock > 0');
    }

    sorts[query.sort].forEach(([column, direction], index) =>
      index === 0 ? qb.orderBy(column, direction) : qb.addOrderBy(column, direction),
    );

    return qb.skip(skip).take(take).getManyAndCount();
  }

  findById(id: number): Promise<Product | null> {
    return this.repo.findOneBy({ id });
  }

  findByIdWithCategory(id: number): Promise<Product | null> {
    return this.repo.findOne({ where: { id }, relations: { category: true } });
  }

  exists(id: number): Promise<boolean> {
    return this.repo.existsBy({ id });
  }

  create(data: Partial<Product>): Promise<Product> {
    return this.repo.save(this.repo.create(data));
  }

  save(product: Product): Promise<Product> {
    return this.repo.save(product);
  }

  remove(product: Product): Promise<Product> {
    return this.repo.remove(product);
  }

  /** Slugs that start with `base`, ignoring one product (used when renaming). */
  async slugsStartingWith(base: string, exceptId?: number): Promise<string[]> {
    const rows = await this.repo.find({
      select: { slug: true },
      where: {
        slug: Like(`${base}%`),
        ...(exceptId === undefined ? {} : { id: Not(exceptId) }),
      },
    });

    return rows.map((p) => p.slug);
  }
}
