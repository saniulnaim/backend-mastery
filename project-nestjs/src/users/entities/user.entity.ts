import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Cart } from '../../cart/entities/cart.entity.js';
import { Order } from '../../orders/entities/order.entity.js';
import { Review } from '../../reviews/entities/review.entity.js';

export enum Role {
  CUSTOMER = 'CUSTOMER',
  ADMIN = 'ADMIN',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', unique: true })
  email!: string;

  // null for users who only ever signed in with Google
  @Column({ type: 'varchar', nullable: true })
  passwordHash!: string | null;

  @Column({ type: 'varchar' })
  name!: string;

  // null until the email address is verified
  @Column({ type: 'datetime', nullable: true })
  emailVerifiedAt!: Date | null;

  // Google's stable user id, set for Google sign-in (unique when present)
  @Column({ type: 'varchar', unique: true, nullable: true })
  googleId!: string | null;

  @Column({ type: 'simple-enum', enum: Role, default: Role.CUSTOMER })
  role!: Role;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  @OneToOne(() => Cart, (cart) => cart.user)
  cart?: Relation<Cart>;

  @OneToMany(() => Order, (order) => order.user)
  orders?: Relation<Order[]>;

  @OneToMany(() => Review, (review) => review.user)
  reviews?: Relation<Review[]>;
}
