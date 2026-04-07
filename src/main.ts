import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadAppConfig, validateAppConfig } from './shared/app-config';

async function bootstrap() {
  const config = loadAppConfig();
  validateAppConfig(config);

  const app = await NestFactory.create(AppModule);
  await app.listen(config.port);
}
void bootstrap();
