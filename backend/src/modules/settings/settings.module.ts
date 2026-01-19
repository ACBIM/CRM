import { Module } from '@nestjs/common';

import { PrismaModule } from '../../common/prisma/prisma.module';
import { StatsModule } from '../stats/stats.module';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

@Module({
  imports: [PrismaModule, StatsModule],
  controllers: [SettingsController],
  providers: [SettingsService],
})
export class SettingsModule {}
