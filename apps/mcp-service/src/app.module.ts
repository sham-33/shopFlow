import { CommonModule } from '@app/common';
import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { SERVICE_NAME } from './constants.js';
import { HealthController } from './controllers/health.controller.js';
import { McpModule } from './modules/mcp.module.js';

@Module({
  imports: [CommonModule.forRoot({ serviceName: SERVICE_NAME }), TerminusModule, McpModule],
  controllers: [HealthController],
})
export class AppModule {}
