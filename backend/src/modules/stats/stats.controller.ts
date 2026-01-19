import { Controller, Get, Query } from '@nestjs/common';

import { AnnualStatsEntity, StatsService } from './stats.service';

@Controller('stats')
export class StatsController {
  constructor(private readonly service: StatsService) {}

  @Get('years')
  async listYears(): Promise<number[]> {
    return this.service.listYears();
  }

  @Get('annual')
  async getAnnual(@Query('years') years?: string): Promise<AnnualStatsEntity[]> {
    const parsed = parseYearsParam(years);
    return this.service.getAnnualStats(parsed);
  }
}

const parseYearsParam = (value?: string): number[] => {
  if (!value) {
    return [new Date().getFullYear()];
  }
  const years = value
    .split(',')
    .map((item) => Number(item))
    .filter((year) => Number.isInteger(year) && year >= 2000 && year <= 2100);
  if (!years.length) {
    return [new Date().getFullYear()];
  }
  return Array.from(new Set(years));
};
