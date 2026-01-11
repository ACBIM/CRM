import { Body, Controller, Delete, Get, Param, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { UserRole } from '@prisma/client';

import { AuthService } from './auth.service';
import { CreateUserDto } from './dto/create-user.dto';
import { LoginDto } from './dto/login.dto';
import { SetupDto } from './dto/setup.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { Public } from './public.decorator';
import { Roles } from './roles.decorator';
import type { AuthUser } from './auth.utils';

type AuthRequest = Request & { user: AuthUser };

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('setup')
  setup(@Body() payload: SetupDto) {
    return this.authService.setupAdmin(payload);
  }

  @Public()
  @Post('login')
  login(@Body() payload: LoginDto) {
    return this.authService.login(payload);
  }

  @Get('me')
  me(@Req() request: AuthRequest) {
    return request.user;
  }

  @Roles(UserRole.ADMIN, UserRole.COMMERCIAL, UserRole.LECTURE)
  @Get('assignees')
  listAssignees() {
    return this.authService.listAssignees();
  }

  @Roles(UserRole.ADMIN)
  @Get('users')
  listUsers() {
    return this.authService.listUsers();
  }

  @Roles(UserRole.ADMIN)
  @Post('users')
  createUser(@Body() payload: CreateUserDto) {
    return this.authService.createUser(payload);
  }

  @Roles(UserRole.ADMIN)
  @Put('users/:id')
  updateUser(@Param('id') id: string, @Body() payload: UpdateUserDto) {
    return this.authService.updateUser(id, payload);
  }

  @Roles(UserRole.ADMIN)
  @Delete('users/:id')
  removeUser(@Param('id') id: string) {
    return this.authService.removeUser(id);
  }
}
