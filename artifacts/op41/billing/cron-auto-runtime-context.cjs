'use strict';

// Isolated Nest context for Op41: only the real PaymentService and its real
// five-minute @Cron handler are loaded. No AppModule (and therefore no other
// scheduled jobs), HTTP listener, provider gateway initialization, or Redis.
const path = require('node:path');
const fs = require('node:fs');
const configuredBackendRoot = process.env.OP41_BILLING_BACKEND_ROOT;
if (!configuredBackendRoot || !path.isAbsolute(configuredBackendRoot)) {
  process.stderr.write('OP41_BACKEND_ROOT_MISSING_OR_NOT_ABSOLUTE\n');
  process.exit(2);
}
const backendRoot = path.resolve(configuredBackendRoot);
if (!fs.existsSync(path.join(backendRoot, 'package.json'))) {
  process.stderr.write('OP41_BACKEND_ROOT_INVALID\n');
  process.exit(2);
}
const backendRequire = require('node:module').createRequire(path.join(backendRoot, 'package.json'));
backendRequire('reflect-metadata');
backendRequire('ts-node/register');
backendRequire('tsconfig-paths/register');
const { Test } = backendRequire('@nestjs/testing');
const { ScheduleModule, SchedulerRegistry } = backendRequire('@nestjs/schedule');
const { TypeOrmModule } = backendRequire('@nestjs/typeorm');
const { DataSource } = backendRequire('typeorm');
const { PaymentService } = backendRequire(path.join(backendRoot, 'src/modulos/payment/payment.service'));
const { PaymentConfig } = backendRequire(path.join(backendRoot, 'src/modulos/payment/entities/payment-config.entity'));
const { Subscription } = backendRequire(path.join(backendRoot, 'src/modulos/payment/entities/subscription.entity'));
const { PaymentTransaction } = backendRequire(path.join(backendRoot, 'src/modulos/payment/entities/payment-transaction.entity'));
const { Tenant } = backendRequire(path.join(backendRoot, 'src/common/tenant/entities/tenant.entity'));
const { Plan } = backendRequire(path.join(backendRoot, 'src/modulos/plan/entities/plan.entity'));
const { TenantTimelineEvent } = backendRequire(path.join(backendRoot, 'src/modulos/tenant-timeline/entities/tenant-timeline-event.entity'));
const { MercadoPagoGateway } = backendRequire(path.join(backendRoot, 'src/modulos/payment/gateways/mercado-pago.gateway'));
const { PagSeguroGateway } = backendRequire(path.join(backendRoot, 'src/modulos/payment/gateways/pagseguro.gateway'));
const { PicPayGateway } = backendRequire(path.join(backendRoot, 'src/modulos/payment/gateways/picpay.gateway'));

const entities = [PaymentConfig, Subscription, PaymentTransaction, Tenant, Plan, TenantTimelineEvent];
const password = process.env.OP41_BILLING_TEST_DB_PASSWORD;
if (!password) {
  process.stderr.write('OP41_DB_PASSWORD_MISSING\n');
  process.exit(2);
}
const allowedPorts = new Set(['55497', '55498']);
if (process.env.DB_DATABASE !== 'op41_billing_cancellation_test' || process.env.DB_HOST !== '127.0.0.1' || !allowedPorts.has(process.env.DB_PORT) || process.env.OP41_BILLING_TEST_DB_PORT !== process.env.DB_PORT || process.env.DB_USER !== 'op41_billing_runner') {
  process.stderr.write('OP41_DB_ALLOWLIST_MISMATCH\n');
  process.exit(2);
}

const noopGateway = { initialize() {}, cancelSubscription: async () => ({ success: false }) };
const noopProvider = {};

(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ScheduleModule.forRoot(),
      TypeOrmModule.forRoot({
        type: 'postgres',
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT),
        username: process.env.DB_USER,
        password,
        database: process.env.DB_DATABASE,
        ssl: false,
        logging: false,
        synchronize: false,
        migrationsRun: false,
        entities,
        extra: { max: 3, connectionTimeoutMillis: 5000 },
      }),
      TypeOrmModule.forFeature(entities),
    ],
    providers: [
      PaymentService,
      { provide: MercadoPagoGateway, useValue: noopGateway },
      { provide: PagSeguroGateway, useValue: noopProvider },
      { provide: PicPayGateway, useValue: noopProvider },
    ],
  }).compile();

  const dataSource = moduleRef.get(DataSource);
  const [identity] = await dataSource.query("SELECT current_database() AS db, current_user AS role, r.rolsuper AS superuser, r.rolbypassrls AS bypassrls FROM pg_roles r WHERE r.rolname=current_user");
  if (!identity || identity.db !== 'op41_billing_cancellation_test' || identity.role !== 'op41_billing_runner' || identity.superuser || identity.bypassrls) {
    throw new Error('Runtime database identity or privilege flags failed the allowlist');
  }
  await moduleRef.init();
  const job = moduleRef.get(SchedulerRegistry).getCronJob('billing-cancellation-retry');
  if (!job || !job.isActive) throw new Error('billing-cancellation-retry is not active');
  const readiness = {
    ready: true,
    job: 'billing-cancellation-retry',
    nextTick: job.nextDate().toISO(),
  };
  const readinessPath = process.env.OP41_READY_FILE;
  if (!readinessPath || !path.isAbsolute(readinessPath)) {
    throw new Error('OP41_READY_FILE must be an absolute local path');
  }
  fs.writeFileSync(readinessPath, JSON.stringify(readiness), { flag: 'wx', mode: 0o600 });
  process.stdout.write(JSON.stringify(readiness) + '\n');

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    await moduleRef.close();
    process.stdout.write(JSON.stringify({ closed: true }) + '\n');
    process.exit(0);
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
})().catch((error) => {
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code) ? error.code : 'UNCLASSIFIED';
  process.stderr.write('OP41_CONTEXT_FAILED:' + code + '\n');
  process.exit(1);
});
