import { Controller, Get } from '@nestjs/common';

import { HealthService } from './health.service';
import { Public } from '../auth/public.decorator';

@Controller('health')
export class HealthController {
  constructor(private readonly service: HealthService) {}

  @Public()
  @Get()
  getHealth() {
    return this.service.getStatus();
  }
}
