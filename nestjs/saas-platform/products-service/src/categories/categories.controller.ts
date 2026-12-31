import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { Auth } from '../auth/auth.guard.js';
import { IdPipe } from '../common/validation.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CategoriesService } from './categories.service.js';
import { categorySchema, type CategoryDto } from './category.dto.js';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  list() {
    return this.categories.list();
  }

  @Get(':id')
  get(@Param('id', new IdPipe('category')) id: number) {
    return this.categories.get(id);
  }

  @Post()
  @Auth('ADMIN')
  create(@Body(new ZodPipe(categorySchema)) input: CategoryDto) {
    return this.categories.create(input);
  }

  @Patch(':id')
  @Auth('ADMIN')
  rename(
    @Param('id', new IdPipe('category')) id: number,
    @Body(new ZodPipe(categorySchema)) input: CategoryDto,
  ) {
    return this.categories.rename(id, input);
  }

  @Delete(':id')
  @Auth('ADMIN')
  @HttpCode(204)
  remove(@Param('id', new IdPipe('category')) id: number) {
    return this.categories.remove(id);
  }
}
