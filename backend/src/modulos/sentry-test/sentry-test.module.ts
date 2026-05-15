import { Module } from '@nestjs/common';
import { SentryTestController } from './sentry-test.controller';
import { SentryModule } from '../../common/monitoring/sentry.module';

/**
 * SentryTestModule — Módulo de teste controlado para validação Sentry backend.
 *
 * REMOVER após validação em staging.
 */
@Module({
  imports: [SentryModule],
  controllers: [SentryTestController],
})
export class SentryTestModule {}
