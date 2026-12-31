import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Like, Not, type Repository } from 'typeorm';
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../common/db-errors.js';
import { saveWithSlug } from '../common/slug.js';
import type { CategoryDto } from './category.dto.js';
import { Category } from './category.entity.js';

// A taken slug gets the next free one, so what is left is a taken name.
const fail = (error: unknown): never => {
  if (isUniqueViolation(error))
    throw new ConflictException('Category already exists');
  throw error;
};

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
  ) {}

  list(): Promise<Category[]> {
    return this.categories.find({ order: { name: 'ASC' } });
  }

  async get(id: number): Promise<Category> {
    const category = await this.categories.findOneBy({ id });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  create({ name }: CategoryDto): Promise<Category> {
    return saveWithSlug(name, this.takenSlugs(), (slug) =>
      this.categories.save(this.categories.create({ name, slug })),
    ).catch(fail);
  }

  async rename(id: number, { name }: CategoryDto): Promise<Category> {
    await saveWithSlug(name, this.takenSlugs(id), (slug) =>
      this.categories.update({ id }, { name, slug }),
    ).catch(fail);
    return this.get(id); // 404 if there was nothing to update
  }

  async remove(id: number): Promise<void> {
    // Products point to their category, and the foreign key refuses the delete.
    const { affected } = await this.categories
      .delete({ id })
      .catch((error: unknown) => {
        if (isForeignKeyViolation(error))
          throw new ConflictException('Category has products');
        throw error;
      });
    if (!affected) throw new NotFoundException('Category not found');
  }

  /** Slugs that start with base, leaving out the category being renamed. */
  private takenSlugs(exceptId?: number) {
    return (base: string) =>
      this.categories.find({
        select: { slug: true },
        where: {
          slug: Like(`${base}%`),
          ...(exceptId === undefined ? {} : { id: Not(exceptId) }),
        },
      });
  }
}
