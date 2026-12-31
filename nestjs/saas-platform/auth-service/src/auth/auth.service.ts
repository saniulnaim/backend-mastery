import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcryptjs';
import { QueryFailedError, type Repository } from 'typeorm';
import { TokensService } from '../tokens/tokens.service.js';
import { User } from '../users/user.entity.js';
import type { LoginDto, RegisterDto } from './auth.dto.js';

// Login compares against this when the email is unknown, so an unknown email
// costs the same bcrypt work as a wrong password and the response time doesn't
// reveal which emails are registered. Same cost factor (10) as real hashes.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

// https://www.postgresql.org/docs/current/errcodes-appendix.html
const UNIQUE_VIOLATION = '23505';

// Never send passwordHash.
const publicUser = (user: User) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  role: user.role,
});

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly tokens: TokensService,
  ) {}

  async register(input: RegisterDto) {
    const passwordHash = await bcrypt.hash(input.password, 10);

    // No "does this email exist?" check first: two signups at the same moment
    // would both pass it. The unique constraint on email decides instead, and
    // its error becomes a 409.
    try {
      const user = await this.users.save(
        this.users.create({
          email: input.email,
          name: input.name,
          passwordHash,
        }),
      );
      return this.session(user);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        error.driverError.code === UNIQUE_VIOLATION
      ) {
        throw new ConflictException('Email already registered');
      }
      throw error;
    }
  }

  async login(input: LoginDto) {
    const user = await this.users.findOneBy({ email: input.email });

    // Always run bcrypt, and give the same message for "no such user" and
    // "wrong password", so neither the answer nor its timing reveals which
    // emails are registered.
    const passwordMatches = await bcrypt.compare(
      input.password,
      user?.passwordHash ?? DUMMY_HASH,
    );

    if (!user || !passwordMatches) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.session(user);
  }

  async me(id: number) {
    const user = await this.users.findOneBy({ id });

    // The token is valid but the user was deleted since it was issued.
    if (!user) {
      throw new UnauthorizedException('Unauthorized');
    }

    return publicUser(user);
  }

  private session(user: User) {
    return {
      user: publicUser(user),
      token: this.tokens.sign({ id: user.id, role: user.role }),
    };
  }
}
