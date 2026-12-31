import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { HealthCheck, type HealthCheckResult, HealthCheckService } from '@nestjs/terminus';

/**
 * Kubernetes probes, at the same paths as the other services'. The shared
 * HealthModule checks a database, and this service has none.
 */
@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthCheckService) {}

  @ApiOperation({
    summary: 'Liveness probe',
    description:
      'Returns 200 while the process is running. Kubernetes restarts the pod if it fails.',
  })
  @HealthCheck()
  @Get('live')
  public live(): Promise<HealthCheckResult> {
    return this.health.check([]);
  }

  @ApiOperation({
    summary: 'Readiness probe',
    description:
      'Returns 200 as soon as the service runs. It does not check the ShopFlow services: when one is down, its tools say so and the others keep working.',
  })
  @HealthCheck()
  @Get('ready')
  public ready(): Promise<HealthCheckResult> {
    return this.health.check([]);
  }
}
