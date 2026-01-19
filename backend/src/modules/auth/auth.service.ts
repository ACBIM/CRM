import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';

import { PrismaService } from '../../common/prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { LoginDto } from './dto/login.dto';
import { SetupDto } from './dto/setup.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { sanitizeUser } from './auth.utils';

const DEFAULT_ADMIN_EMAIL = process.env.DEFAULT_ADMIN_EMAIL ?? 'contact@acbim.fr';
const DEFAULT_ADMIN_PASSWORD = process.env.DEFAULT_ADMIN_PASSWORD ?? '@cbiM_15000!!!';
const DEFAULT_ADMIN_FIRST_NAME = process.env.DEFAULT_ADMIN_FIRST_NAME ?? 'Admin';
const DEFAULT_ADMIN_LAST_NAME = process.env.DEFAULT_ADMIN_LAST_NAME ?? 'ACBIM';
const ENABLE_DEFAULT_ADMIN =
  process.env.ENABLE_DEFAULT_ADMIN ??
  (process.env.NODE_ENV === 'production' ? 'false' : 'true');

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);

  constructor(private readonly prisma: PrismaService, private readonly jwtService: JwtService) {}

  async onModuleInit(): Promise<void> {
    await this.ensureDefaultAdmin();
  }

  async login(payload: LoginDto) {
    const user = await this.validateUser(payload.email, payload.password);
    if (!user) {
      throw new UnauthorizedException('Identifiants invalides.');
    }
    const accessToken = await this.jwtService.signAsync({ sub: user.id, role: user.role });
    return {
      accessToken,
      user: sanitizeUser(user),
    };
  }

  async setupAdmin(payload: SetupDto) {
    const existing = await this.prisma.user.count();
    if (existing > 0) {
      throw new BadRequestException('Configuration deja effectuee.');
    }
    const user = await this.prisma.user.create({
      data: {
        email: payload.email.trim().toLowerCase(),
        passwordHash: await argon2.hash(payload.password),
        firstName: payload.firstName.trim(),
        lastName: payload.lastName.trim(),
        role: UserRole.ADMIN,
      },
    });
    return sanitizeUser(user);
  }

  private async ensureDefaultAdmin(): Promise<void> {
    if (ENABLE_DEFAULT_ADMIN !== 'true') {
      this.logger.log('Creation du compte admin par defaut desactivee.');
      return;
    }
    const existing = await this.prisma.user.count();
    if (existing > 0) {
      return;
    }
    try {
      await this.prisma.user.create({
        data: {
          email: DEFAULT_ADMIN_EMAIL,
          passwordHash: await argon2.hash(DEFAULT_ADMIN_PASSWORD),
          firstName: DEFAULT_ADMIN_FIRST_NAME,
          lastName: DEFAULT_ADMIN_LAST_NAME,
          role: UserRole.ADMIN,
        },
      });
      this.logger.log('Compte admin par defaut cree.');
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return;
      }
      throw error;
    }
  }

  async createUser(payload: CreateUserDto) {
    const user = await this.prisma.user.create({
      data: {
        email: payload.email.trim().toLowerCase(),
        passwordHash: await argon2.hash(payload.password),
        firstName: payload.firstName.trim(),
        lastName: payload.lastName.trim(),
        role: payload.role ?? UserRole.COMMERCIAL,
      },
    });
    return sanitizeUser(user);
  }

  async listUsers() {
    const users = await this.prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return users.map((user) => sanitizeUser(user));
  }

  async listAssignees() {
    const users = await this.prisma.user.findMany({
      orderBy: { firstName: 'asc' },
    });
    return users.map((user) => sanitizeUser(user));
  }

  async updateUser(id: string, payload: UpdateUserDto) {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Utilisateur introuvable.');
    }
    const data: Prisma.UserUpdateInput = {};
    if (payload.firstName !== undefined) {
      data.firstName = payload.firstName.trim();
    }
    if (payload.lastName !== undefined) {
      data.lastName = payload.lastName.trim();
    }
    if (payload.password !== undefined) {
      data.passwordHash = await argon2.hash(payload.password);
    }
    if (payload.role !== undefined) {
      data.role = payload.role;
    }
    const user = await this.prisma.user.update({ where: { id }, data });
    return sanitizeUser(user);
  }

  async removeUser(id: string) {
    const existing = await this.prisma.user.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Utilisateur introuvable.');
    }
    try {
      await this.prisma.user.delete({ where: { id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new BadRequestException('Suppression impossible. Utilisateur lie a des donnees.');
      }
      throw error;
    }
    return sanitizeUser(existing);
  }

  private async validateUser(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user) {
      return null;
    }
    const isValid = await argon2.verify(user.passwordHash, password);
    if (!isValid) {
      return null;
    }
    return user;
  }
}
