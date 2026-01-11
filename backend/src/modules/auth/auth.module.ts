import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';

import { PrismaModule } from '../../common/prisma/prisma.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';

@Module({
  imports: [
    PrismaModule,
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const ttl = configService.get<string>('JWT_ACCESS_TTL') ?? configService.get<string>('JWT_EXPIRES_IN') ?? '12h';
        const asNumber = Number(ttl);
        return {
          secret: configService.get<string>('JWT_SECRET'),
          signOptions: { expiresIn: Number.isNaN(asNumber) ? ttl : asNumber },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
})
export class AuthModule {}
