import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Auth } from '../auth/auth.guard.js';
import { IdPipe } from '../common/validation.js';
import { ZodPipe } from '../common/zod.pipe.js';
import {
  createProductSchema,
  listProductsSchema,
  updateProductSchema,
  type CreateProductDto,
  type ListProductsDto,
  type UpdateProductDto,
} from './product.dto.js';
import { ProductsService } from './products.service.js';

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  list(@Query(new ZodPipe(listProductsSchema)) query: ListProductsDto) {
    return this.products.list(query);
  }

  @Get(':id')
  get(@Param('id', new IdPipe('product')) id: number) {
    return this.products.get(id);
  }

  @Post()
  @Auth('ADMIN')
  create(@Body(new ZodPipe(createProductSchema)) input: CreateProductDto) {
    return this.products.create(input);
  }

  @Patch(':id')
  @Auth('ADMIN')
  update(
    @Param('id', new IdPipe('product')) id: number,
    @Body(new ZodPipe(updateProductSchema)) input: UpdateProductDto,
  ) {
    return this.products.update(id, input);
  }

  @Delete(':id')
  @Auth('ADMIN')
  @HttpCode(204)
  remove(@Param('id', new IdPipe('product')) id: number) {
    return this.products.remove(id);
  }
}
