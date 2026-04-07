import { Global, Module } from '@nestjs/common';
import { AppConfigService } from './app-config.service';
import { MetricsService } from './metrics.service';

@Global()
@Module({
  providers: [AppConfigService, MetricsService],
  exports: [AppConfigService, MetricsService],
})
export class SharedModule {}
