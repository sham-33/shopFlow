import { CommonModule } from '@app/common';
import { Module } from '@nestjs/common';
import { SERVICE_NAME } from './constants.js';
import { AgentModule } from './modules/agent.module.js';

@Module({
  imports: [CommonModule.forRoot({ serviceName: SERVICE_NAME }), AgentModule],
})
export class AppModule {}
