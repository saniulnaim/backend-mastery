import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  ILike,
  Like,
  MoreThan,
  Not,
  type FindOptionsOrder,
  type FindOptionsWhere,
  type Repository,
} from 'typeorm';
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../common/db-errors.js';
import { saveWithSlug } from '../common/slug.js';
import { MAX_INT } from '../common/validation.js';
import type {
  CreateProductDto,
  ListProductsDto,
  UpdateProductDto,
} from './product.dto.js';
import { Product } from './product.entity.js';

const orderBy: Record<ListProductsDto['sort'], FindOptionsOrder<Product>> = {
  price_asc: { priceCents: 'ASC', id: 'ASC' },
  price_desc: { priceCents: 'DESC', id: 'ASC' },
  newest: { createdAt: 'DESC', id: 'DESC' },
  name: { name: 'ASC', id: 'ASC' },
};

const fail = (error: unknown): never => {
  // categoryId points to no category.
  if (isForeignKeyViolation(error))
    throw new NotFoundException('Category not found');
  if (isUniqueViolation(error))
    throw new ConflictException('Product slug is taken, try again');
  throw error;
};

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product) private readonly products: Repository<Product>,
  ) {}

  async list(query: ListProductsDto) {
    const filters: FindOptionsWhere<Product> = {
      ...(query.categoryId === undefined
        ? {}
        : { categoryId: query.categoryId }),
      ...(query.minPrice === undefined && query.maxPrice === undefined
        ? {}
        : {
            priceCents: Between(query.minPrice ?? 0, query.maxPrice ?? MAX_INT),
          }),
      ...(query.inStock ? { stock: MoreThan(0) } : {}),
    };

    const [data, total] = await this.products.findAndCount({
      // An array means OR.
      where:
        query.q === undefined
          ? filters
          : [
              { ...filters, name: contains(query.q) },
              { ...filters, description: contains(query.q) },
            ],
      order: orderBy[query.sort],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    return {
      data,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async get(id: number) {
    const product = await this.products.findOne({
      where: { id },
      relations: { category: true },
    });
    if (!product?.category) throw new NotFoundException('Product not found');

    const { category, ...fields } = product;
    return {
      ...fields,
      category: { id: category.id, name: category.name, slug: category.slug },
    };
  }

  async create(input: CreateProductDto) {
    const { id } = await saveWithSlug(input.name, this.takenSlugs(), (slug) =>
      this.products.save(this.products.create({ ...input, slug })),
    ).catch(fail);
    return this.get(id);
  }

  async update(id: number, input: UpdateProductDto) {
    const update = (slug?: string) =>
      this.products.update(
        { id },
        slug === undefined ? input : { ...input, slug },
      );

    await (
      input.name === undefined
        ? update()
        : saveWithSlug(input.name, this.takenSlugs(id), update)
    ).catch(fail);
    return this.get(id); // 404 if there was nothing to update
  }

  async remove(id: number): Promise<void> {
    const { affected } = await this.products.delete({ id });
    if (!affected) throw new NotFoundException('Product not found');
  }

  /** Slugs that start with base, leaving out the product being renamed. */
  private takenSlugs(exceptId?: number) {
    return (base: string) =>
      this.products.find({
        select: { slug: true },
        where: {
          slug: Like(`${base}%`),
          ...(exceptId === undefined ? {} : { id: Not(exceptId) }),
        },
      });
  }
}

/** Any case, anywhere in the text. In LIKE, % and _ are wildcards, so a search for "50%" has to escape them. */
function contains(value: string) {
  return ILike(`%${value.replace(/[\\%_]/g, '\\$&')}%`);
}
