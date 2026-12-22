import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Category } from '../categories/entities/category.entity.js';
import { pageMeta, paginate } from '../common/pagination.js';
import { slugify } from '../common/slug.js';
import { OrderItem } from '../orders/entities/order-item.entity.js';
import type {
  CreateProductDto,
  ListProductsQuery,
  UpdateProductDto,
} from './dto/product.dto.js';
import type { Product } from './entities/product.entity.js';
import { ProductsRepository } from './products.repository.js';

@Injectable()
export class ProductsService {
  constructor(
    private readonly products: ProductsRepository,
    // checks on other tables still use their own repositories
    @InjectRepository(Category) private readonly categories: Repository<Category>,
    @InjectRepository(OrderItem) private readonly orderItems: Repository<OrderItem>,
  ) {}

  async findAll(query: ListProductsQuery) {
    const { skip, take } = paginate(query.page, query.limit);
    const [data, total] = await this.products.search(query, skip, take);

    return { data, meta: pageMeta(query.page, query.limit, total) };
  }

  async findOne(id: number) {
    const product = await this.products.findByIdWithCategory(id);

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    return this.withCategory(product);
  }

  async create(dto: CreateProductDto) {
    await this.assertCategoryExists(dto.categoryId);

    const product = await this.products.create({
      ...dto,
      slug: await this.uniqueSlug(dto.name),
    });

    return this.findOne(product.id);
  }

  async update(id: number, dto: UpdateProductDto) {
    const product = await this.products.findById(id);

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (dto.categoryId !== undefined) {
      await this.assertCategoryExists(dto.categoryId);
    }

    Object.assign(
      product,
      Object.fromEntries(Object.entries(dto).filter(([, v]) => v !== undefined)),
    );

    if (dto.name !== undefined) {
      product.slug = await this.uniqueSlug(dto.name, id);
    }

    await this.products.save(product);

    return this.findOne(id);
  }

  async remove(id: number): Promise<void> {
    const product = await this.products.findById(id);

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (await this.orderItems.existsBy({ productId: id })) {
      throw new ConflictException('Product has been ordered');
    }

    await this.products.remove(product);
  }

  private withCategory(product: Product) {
    const { category, ...rest } = product;

    return {
      ...rest,
      category: category && {
        id: category.id,
        name: category.name,
        slug: category.slug,
      },
    };
  }

  private async assertCategoryExists(id: number): Promise<void> {
    if (!(await this.categories.existsBy({ id }))) {
      throw new NotFoundException('Category not found');
    }
  }

  // "Mouse" -> mouse, a second "Mouse" -> mouse-2, and so on
  private async uniqueSlug(name: string, exceptId?: number): Promise<string> {
    const base = slugify(name);
    const taken = new Set(await this.products.slugsStartingWith(base, exceptId));

    let slug = base;

    for (let n = 2; taken.has(slug); n++) {
      slug = `${base}-${n}`;
    }

    return slug;
  }
}
