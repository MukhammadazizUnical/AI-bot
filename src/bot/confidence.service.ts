import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../shared/app-config.service';

@Injectable()
export class ConfidenceService {
  constructor(private readonly configService: AppConfigService) {}

  canAnswer(topScore: number, hasContext: boolean): boolean {
    if (!hasContext) {
      return false;
    }

    return topScore >= this.configService.config.confidenceThreshold;
  }
}
