import { Injectable } from '@nestjs/common';
import { AppConfig, loadAppConfig } from './app-config';

@Injectable()
export class AppConfigService {
  readonly config: AppConfig = loadAppConfig();
}
