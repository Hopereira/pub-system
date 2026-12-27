import { randomUUID } from 'crypto';
import { NotFoundException } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import {
  LifecycleType,
  Tenant,
  TenantPlano,
  TenantStatus,
} from '../../src/common/tenant/entities/tenant.entity';
import {
  HARD_DELETE_CONFIRM_TEXT_FULL,
  TenantDeletionService,
} from '../../src/common/tenant/services/tenant-deletion.service';
import { Funcionario } from '../../src/modulos/funcionario/entities/funcionario.entity';
import { Subscription } from '../../src/modulos/payment/entities/subscription.entity';
import { ClientErrorsService } from '../../src/modulos/client-errors/client-errors.service';
import { ClientErrorReport } from '../../src/modulos/client-errors/entities/client-error-report.entity';
import { Incident } from '../../src/modulos/incidents/entities/incident.entity';
import { IncidentEvent } from '../../src/modulos/incidents/entities/incident-event.entity';
import { IncidentAffectedTenant } from '../../src/modulos/incidents/entities/incident-affected-tenant.entity';
import { IncidentsService } from '../../src/modulos/incidents/incidents.service';
import { SuperAdminNotification } from '../../src/modulos/support/entities/super-admin-notification.entity';
import { TenantTimelineEvent } from '../../src/modulos/tenant-timeline/entities/tenant-timeline-event.entity';
import { TenantTimelineService } from '../../src/modulos/tenant-timeline/tenant-timeline.service';
import {
  createPostgresIntegrationContext,
  PostgresIntegrationContext,
} from '../helpers/postgres-integration-context';

type Fixture = {
  tenant: Tenant;
  reportMessage: string;
  reportIds: Set<string>;
  tenantIds: Set<string>;
  notificationIds: Set<string>;
  incidentIds: Set<string>;
  incidentSourceIds: Set<string>;
  additionalTenantIds: Set<string>;
};

const actor = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'integration-super-admin@example.test',
};

describe('ClientErrorsService / TenantDeletionService (PostgreSQL concurrency)', () => {
  let context: PostgresIntegrationContext;
  let fixture: Fixture;
  let cleanupStatements: string[];
  let controller: QueryRunner | undefined;
  let deadlocksAtStart = 0;
  let deletedTenantsChecked = 0;
  let postDeleteWrites = 0;
  let tenantBExpected = 0;
  let tenantBPreserved = 0;

  beforeAll(async () => {
    context = await createPostgresIntegrationContext();
    deadlocksAtStart = await readDatabaseDeadlocks();
  });

  beforeEach(async () => {
    cleanupStatements = [];
    fixture = await createFixture();
  });

  afterEach(async () => {
    try {
      if (controller) {
        await controller.query('SELECT pg_advisory_unlock_all()');
        if (controller.isTransactionActive) await controller.rollbackTransaction();
        await controller.release();
      }
    } finally {
      controller = undefined;
      const tenantIds = Array.from(fixture.tenantIds);
      if (tenantIds.length) {
        const existingTenants = await context.observer.query(
          'SELECT id FROM tenants WHERE id = ANY($1::uuid[])',
          [tenantIds],
        );
        const existingIds = new Set(existingTenants.map((row: { id: string }) => row.id));
        const deletedIds = tenantIds.filter((id) => !existingIds.has(id));
        if (deletedIds.length) {
          deletedTenantsChecked += deletedIds.length;
          postDeleteWrites += await countTenantScopedClientErrorRows(deletedIds);
        }
      }
      const additionalTenantIds = Array.from(fixture.additionalTenantIds);
      if (additionalTenantIds.length) {
        tenantBExpected += additionalTenantIds.length;
        const preservedTenants = await context.observer.query(
          'SELECT id FROM tenants WHERE id = ANY($1::uuid[])',
          [additionalTenantIds],
        );
        tenantBPreserved += preservedTenants.length;
      }
      for (const statement of cleanupStatements) {
        await context.observer.query(statement);
      }
      const notificationIds = Array.from(fixture.notificationIds);
      const incidentIds = Array.from(fixture.incidentIds);
      const incidentSourceIds = Array.from(fixture.incidentSourceIds);
      if (tenantIds.length) {
        await context.observer.query(
          'DELETE FROM incident_affected_tenants WHERE tenant_id = ANY($1::uuid[])',
          [tenantIds],
        );
        await context.observer.query(
          'DELETE FROM super_admin_notifications WHERE tenant_id = ANY($1::uuid[])',
          [tenantIds],
        );
        await context.observer.query(
          'DELETE FROM tenant_timeline_events WHERE tenant_id = ANY($1::uuid[])',
          [tenantIds],
        );
      }
      if (notificationIds.length) {
        await context.observer.query(
          'DELETE FROM super_admin_notifications WHERE id = ANY($1::uuid[])',
          [notificationIds],
        );
      }
      if (incidentIds.length) {
        await context.observer.query(
          'DELETE FROM incidents WHERE id = ANY($1::uuid[])',
          [incidentIds],
        );
      }
      if (incidentSourceIds.length) {
        await context.observer.query(
          'DELETE FROM incidents WHERE source_id = ANY($1::varchar[])',
          [incidentSourceIds],
        );
      }
      for (const reportId of fixture.reportIds) {
        const beforeDelete = await context.observer.query(
          'SELECT id FROM client_error_reports WHERE id = $1',
          [reportId],
        );
        if (beforeDelete.length !== 1) {
          throw new Error(`Fixture cleanup did not remove report ${reportId}`);
        }
        await context.observer.query(
          'DELETE FROM client_error_reports WHERE id = $1',
          [reportId],
        );
        const afterDelete = await context.observer.query(
          'SELECT id FROM client_error_reports WHERE id = $1',
          [reportId],
        );
        if (afterDelete.length !== 0) {
          throw new Error(`Fixture cleanup left report ${reportId}`);
        }
      }
      if (fixture.reportIds.size) {
        const reportIds = Array.from(fixture.reportIds);
        await context.observer.query(
          'DELETE FROM incidents WHERE source = $1 AND source_id = ANY($2::varchar[])',
          ['client_errors', reportIds],
        );
      }
      await context.observer.query(
        'DELETE FROM client_error_reports WHERE message LIKE $1',
        [`%${fixture.reportMessage}`],
      );
      if (tenantIds.length) {
        await context.observer.query(
          'DELETE FROM tenants WHERE id = ANY($1::uuid[])',
          [tenantIds],
        );
        const remaining = await context.observer.query(
          'SELECT id FROM tenants WHERE id = ANY($1::uuid[])',
          [tenantIds],
        );
        if (remaining.length) throw new Error(`Fixture cleanup left ${remaining.length} tenants`);
      }
    }
  });

  afterAll(async () => {
    try {
      const deadlocks = (await readDatabaseDeadlocks()) - deadlocksAtStart;
      const aggregate = { deadlocks, postDeleteWrites, deletedTenantsChecked, tenantBPreserved, tenantBExpected };
      process.stdout.write(`[OP503_AGGREGATE] ${JSON.stringify(aggregate)}\n`);
      expect(deletedTenantsChecked).toBeGreaterThan(0);
      expect(deadlocks).toBe(0);
      expect(postDeleteWrites).toBe(0);
      expect(tenantBPreserved).toBe(tenantBExpected);
    } finally {
      await context.cleanup();
    }
  });

  it('report-first: serializes the real report write, then anonymizes it after hard delete', async () => {
    const lockKey = advisoryKey();
    const names = temporaryNames('report_first');
    await holdAdvisoryLock(lockKey);
    await installReportInsertPause(names, lockKey);

    const reportService = createClientErrorsService();
    const deletionService = createDeletionService();
    const reportPromise = reportService.reportError(reportDto(fixture.reportMessage), tenantActor(fixture.tenant.id));

    await waitForLockWait('%INSERT INTO "client_error_reports"%');

    const deletePromise = deletionService.executeHardDelete(fixture.tenant.id, hardDeleteParams());
    const lock = await waitForLockWait('%FOR UPDATE%');
    expect(Number(lock.blocked_pid)).toBeGreaterThan(0);
    expect(lock.blocking_pids.length).toBeGreaterThan(0);
    expect(lock.wait_event_type).toBe('Lock');
    expect(lock.blocked_query).toContain('FOR UPDATE');

    await releaseAdvisoryLock(lockKey);
    const report = await reportPromise;
    trackFixtureReport(report);
    await deletePromise;

    expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(0);
    const persisted = await context.observer.getRepository(ClientErrorReport).findOneByOrFail({ id: report.id });
    expect(persisted).toMatchObject({
      tenantId: null,
      funcionarioId: null,
      funcionarioEmail: null,
      funcionarioNome: null,
      role: null,
      supportTicketId: null,
      route: null,
      url: null,
      stack: null,
      component: null,
      errorType: null,
      frontendTraceId: null,
      requestId: null,
      apiUrl: null,
      userAgent: null,
      browser: null,
      os: null,
      metadata: null,
      message: '[anonymized after tenant hard delete]',
      severity: 'error',
      source: 'manual',
      apiMethod: 'POST',
      apiStatusCode: 500,
      occurrenceCount: 1,
    });
    expect(await orphanCount(fixture.tenant.id)).toBe(0);
  }, 30_000);

  it('delete-first: rejects the real tenant-scoped report after the locked tenant is committed deleted', async () => {
    const lockKey = advisoryKey();
    const names = temporaryNames('delete_first');
    await holdAdvisoryLock(lockKey);
    await installTenantDeletePause(names, lockKey);

    const deletionService = createDeletionService();
    const timeline = { recordEvent: jest.fn().mockResolvedValue(undefined) };
    const incidentsService = { autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined) };
    const notificationRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value) => value),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const reportService = createClientErrorsService({ timeline, incidentsService, notificationRepo });
    let released = false;
    let deletePromise: Promise<unknown> | undefined;
    let reportPromise: Promise<unknown> | undefined;

    try {
      deletePromise = deletionService.executeHardDelete(fixture.tenant.id, hardDeleteParams());
      const deleteLock = await waitForLockWait('%DELETE FROM "tenants"%');
      expect(deleteLock.wait_event_type).toBe('Lock');
      expect(deleteLock.blocking_pids.length).toBeGreaterThan(0);

      reportPromise = reportService.reportError(reportDto(fixture.reportMessage), tenantActor(fixture.tenant.id));
      const reportLock = await waitForLockWait('%FOR SHARE%');
      expect(reportLock.wait_event_type).toBe('Lock');
      expect(reportLock.blocking_pids.length).toBeGreaterThan(0);
      expect(reportLock.blocked_query).toContain('FOR SHARE');

      await releaseAdvisoryLock(lockKey);
      released = true;
      await deletePromise;
      await expect(reportPromise).rejects.toBeInstanceOf(NotFoundException);

      expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(0);
      expect(await context.observer.getRepository(ClientErrorReport).countBy({ tenantId: fixture.tenant.id })).toBe(0);
      expect(await context.observer.query('SELECT 1 FROM client_error_reports WHERE message = $1', [fixture.reportMessage])).toHaveLength(0);
      expect(await orphanCount(fixture.tenant.id)).toBe(0);
      expect(timeline.recordEvent).not.toHaveBeenCalled();
      expect(incidentsService.autoCreateOrUpdate).not.toHaveBeenCalled();
      expect(notificationRepo.save).not.toHaveBeenCalled();
    } finally {
      if (!released) await releaseAdvisoryLock(lockKey);
      await Promise.allSettled([deletePromise, reportPromise].filter((promise): promise is Promise<unknown> => promise != null));
    }
  }, 30_000);

  it('includes the current uncommitted report in the real spike threshold', async () => {
    const notificationRepo = { findOne: jest.fn().mockResolvedValue(null), create: jest.fn((value) => value), save: jest.fn().mockResolvedValue(undefined) };
    const reports = context.observer.getRepository(ClientErrorReport);
    for (let index = 0; index < 9; index += 1) {
      trackFixtureReport(await reports.save({ tenantId: fixture.tenant.id, message: `spike-seed-${index}-${fixture.reportMessage}`, severity: 'error', source: 'manual', occurrenceCount: 1, firstSeenAt: new Date(), lastSeenAt: new Date() }));
    }
    const service = createClientErrorsService({ notificationRepo });
    trackFixtureReport(await service.reportError({ ...reportDto(fixture.reportMessage), frontendTraceId: `spike-${randomUUID()}` }, tenantActor(fixture.tenant.id)));
    expect(notificationRepo.save).toHaveBeenCalledWith(expect.objectContaining({ type: 'client_errors_spike' }));
  });

  it('includes the current uncommitted 413 report in the real upload threshold', async () => {
    const incidentsService = { autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined) };
    const reports = context.observer.getRepository(ClientErrorReport);
    for (let index = 0; index < 2; index += 1) {
      trackFixtureReport(await reports.save({ tenantId: fixture.tenant.id, message: `413-seed-${index}-${fixture.reportMessage}`, severity: 'warning', source: 'api', apiStatusCode: 413, occurrenceCount: 1, firstSeenAt: new Date(), lastSeenAt: new Date() }));
    }
    const service = createClientErrorsService({ incidentsService });
    trackFixtureReport(await service.reportError({ ...reportDto(fixture.reportMessage), apiStatusCode: 413, frontendTraceId: `413-${randomUUID()}` }, tenantActor(fixture.tenant.id)));
    expect(incidentsService.autoCreateOrUpdate).toHaveBeenCalledTimes(1);
  });

  it('PG-E: removes only the deleted tenant association and preserves the global incident and tenant B', async () => {
    const tenantB = await createAdditionalTenant('incident-b');
    const incidentSourceId = `hard-delete-global-${randomUUID()}`;
    fixture.incidentSourceIds.add(incidentSourceId);
    const incidents = createRealIncidentsService();
    await incidents.autoCreateOrUpdate({
      title: 'Global API availability incident',
      service: 'api',
      source: 'integration_cleanup',
      sourceId: incidentSourceId,
      severity: 'high',
      description: 'A platform-wide availability issue without tenant data.',
      metadata: { subsystem: 'api' },
    });
    const incidentRepo = context.observer.getRepository(Incident);
    const incident = await incidentRepo.findOneByOrFail({ source: 'integration_cleanup', sourceId: incidentSourceId });
    fixture.incidentIds.add(incident.id);
    const incidentsWithTenantRelations = createRealIncidentsService();
    await incidentsWithTenantRelations.addAffectedTenant(
      incident.id,
      fixture.tenant.id,
      'impact A',
      fixture.tenant.nome,
      fixture.tenant.slug,
    );
    await incidentsWithTenantRelations.addAffectedTenant(
      incident.id,
      tenantB.id,
      'impact B',
      tenantB.nome,
      tenantB.slug,
    );

    await createDeletionService().executeHardDelete(fixture.tenant.id, hardDeleteParams());

    const affectedRepo = context.observer.getRepository(IncidentAffectedTenant);
    expect(await affectedRepo.countBy({ tenantId: fixture.tenant.id })).toBe(0);
    expect(await affectedRepo.findOneBy({ incidentId: incident.id, tenantId: tenantB.id })).toMatchObject({
      tenantName: tenantB.nome,
      tenantSlug: tenantB.slug,
      impact: 'impact B',
    });
    expect(await incidentRepo.findOneBy({ id: incident.id })).toMatchObject({
      title: 'Global API availability incident',
      description: 'A platform-wide availability issue without tenant data.',
    });
    expect(await context.observer.getRepository(IncidentEvent).countBy({ incidentId: incident.id })).toBeGreaterThan(0);
    expect(await context.observer.getRepository(Tenant).countBy({ id: tenantB.id })).toBe(1);
    const preservedIncident = await incidentRepo.findOneByOrFail({ id: incident.id });
    expect(JSON.stringify(preservedIncident)).not.toContain(fixture.tenant.id);
    expect(JSON.stringify(preservedIncident)).not.toContain(fixture.tenant.nome);
    expect(JSON.stringify(preservedIncident)).not.toContain(fixture.tenant.slug);
  }, 30_000);

  it('PG-F: deletes only tenant-bound notifications and preserves tenant B and global notifications', async () => {
    const tenantB = await createAdditionalTenant('notification-b');
    const notificationRepo = context.observer.getRepository(SuperAdminNotification);
    const notificationA = await notificationRepo.save(notificationRepo.create({
      type: 'client_errors_spike',
      severity: 'warning',
      title: `Tenant ${fixture.tenant.nome} (${fixture.tenant.slug}) has a report`,
      message: `Contact ${fixture.tenant.slug}@example.test for ${fixture.tenant.id}`,
      source: 'client_errors',
      sourceId: randomUUID(),
      tenantId: fixture.tenant.id,
      actionRoute: `/super-admin/tenants/${fixture.tenant.id}?slug=${fixture.tenant.slug}`,
      readAt: null,
    }));
    const notificationB = await notificationRepo.save(notificationRepo.create({
      type: 'client_errors_spike',
      severity: 'warning',
      title: `Tenant ${tenantB.nome} (${tenantB.slug}) has a report`,
      message: `Tenant ${tenantB.id} report`,
      source: 'client_errors',
      sourceId: randomUUID(),
      tenantId: tenantB.id,
      actionRoute: `/super-admin/tenants/${tenantB.id}`,
      readAt: null,
    }));
    const globalNotification = await notificationRepo.save(notificationRepo.create({
      type: 'platform_health',
      severity: 'info',
      title: 'Platform health summary',
      message: 'Global operational notice',
      source: 'integration_cleanup',
      sourceId: null,
      tenantId: null,
      actionRoute: '/super-admin/health',
      readAt: null,
    }));
    fixture.notificationIds.add(notificationA.id);
    fixture.notificationIds.add(notificationB.id);
    fixture.notificationIds.add(globalNotification.id);

    await createDeletionService().executeHardDelete(fixture.tenant.id, hardDeleteParams());

    expect(await notificationRepo.findOneBy({ id: notificationA.id })).toBeNull();
    expect(await notificationRepo.findOneBy({ id: notificationB.id })).toMatchObject({
      tenantId: tenantB.id,
      title: `Tenant ${tenantB.nome} (${tenantB.slug}) has a report`,
      actionRoute: `/super-admin/tenants/${tenantB.id}`,
    });
    expect(await notificationRepo.findOneBy({ id: globalNotification.id })).toMatchObject({
      tenantId: null,
      title: 'Platform health summary',
    });
    expect(await notificationRepo.countBy({ tenantId: fixture.tenant.id })).toBe(0);
    const preserved = await notificationRepo.find({ where: [{ id: notificationB.id }, { id: globalNotification.id }] });
    expect(JSON.stringify(preserved)).not.toContain(fixture.tenant.id);
    expect(JSON.stringify(preserved)).not.toContain(fixture.tenant.nome);
    expect(JSON.stringify(preserved)).not.toContain(fixture.tenant.slug);
    expect(await context.observer.getRepository(Tenant).countBy({ id: tenantB.id })).toBe(1);
  }, 30_000);

  it('PG-G: serializes a real report, incident, notification and timeline before hard delete', async () => {
    const tenantB = await createAdditionalTenant('report-race-b');
    const reports = context.observer.getRepository(ClientErrorReport);
    for (let index = 0; index < 9; index += 1) {
      trackFixtureReport(await reports.save({
        tenantId: fixture.tenant.id,
        message: `pg-g-spike-${index}-${fixture.reportMessage}`,
        severity: 'error',
        source: 'manual',
        occurrenceCount: 1,
        firstSeenAt: new Date(),
        lastSeenAt: new Date(),
      }));
    }

    const lockKey = advisoryKey();
    await holdAdvisoryLock(lockKey);
    await installAffectedTenantInsertPause(temporaryNames('report_derived'), lockKey);
    const reportService = createClientErrorsService({
      incidentsService: createRealIncidentsService(),
      notificationRepo: context.dataSourceA.getRepository(SuperAdminNotification),
      timeline: createRealTimelineService(),
    });
    const deletionService = createDeletionService();
    let reportPromise: Promise<ClientErrorReport> | undefined;
    let deletePromise: Promise<unknown> | undefined;
    let lockReleased = false;

    try {
      reportPromise = reportService.reportError({
        ...reportDto(`pg-g-sensitive-${fixture.reportMessage}`),
        severity: 'critical',
        apiStatusCode: 500,
        frontendTraceId: `pg-g-${randomUUID()}`,
      }, tenantActor(fixture.tenant.id));
      const derivedInsert = await waitForLockWait('%INSERT INTO "incident_affected_tenants"%');
      expect(derivedInsert.wait_event_type).toBe('Lock');
      expect(derivedInsert.blocking_pids.length).toBeGreaterThan(0);
      await waitForNotification(fixture.tenant.id);

      deletePromise = deletionService.executeHardDelete(fixture.tenant.id, hardDeleteParams());
      const deleteLock = await waitForLockWait('%FOR UPDATE%');
      expect(deleteLock.wait_event_type).toBe('Lock');
      expect(deleteLock.blocking_pids.length).toBeGreaterThan(0);
      expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(1);
      expect(await context.observer.getRepository(Tenant).countBy({ id: tenantB.id })).toBe(1);

      await releaseAdvisoryLock(lockKey);
      lockReleased = true;
      const report = trackFixtureReport(await reportPromise);
      fixture.incidentSourceIds.add(report.id);
      await deletePromise;

      const incidentRepo = context.observer.getRepository(Incident);
      const reportIncident = await incidentRepo.findOneByOrFail({ source: 'client_errors', sourceId: report.id });
      fixture.incidentIds.add(reportIncident.id);
      const affectedRepo = context.observer.getRepository(IncidentAffectedTenant);
      const notificationRepo = context.observer.getRepository(SuperAdminNotification);
      expect(await affectedRepo.countBy({ tenantId: fixture.tenant.id })).toBe(0);
      expect(await notificationRepo.countBy({ tenantId: fixture.tenant.id })).toBe(0);
      expect(await context.observer.getRepository(TenantTimelineEvent).countBy({ tenantId: fixture.tenant.id })).toBe(0);
      expect(await reports.countBy({ tenantId: fixture.tenant.id })).toBe(0);
      expect((await reports.findOneByOrFail({ id: report.id })).message).toBe('[anonymized after tenant hard delete]');
      expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(0);
      expect(await context.observer.getRepository(Tenant).countBy({ id: tenantB.id })).toBe(1);
      const globalIncidentContent = JSON.stringify({
        incident: reportIncident,
        events: await context.observer.getRepository(IncidentEvent).findBy({ incidentId: reportIncident.id }),
      });
      for (const identifyingValue of [fixture.tenant.id, fixture.tenant.nome, fixture.tenant.slug, 'pg-g-sensitive-', 'test-user@example.test']) {
        expect(globalIncidentContent).not.toContain(identifyingValue);
      }
    } finally {
      if (!lockReleased) await releaseAdvisoryLock(lockKey);
      await Promise.allSettled([reportPromise, deletePromise].filter((promise): promise is Promise<unknown> => promise != null));
    }
  }, 45_000);

  it('PG-H: rolls back notification cleanup and tenant deletion when required association cleanup fails', async () => {
    const tenantB = await createAdditionalTenant('rollback-b');
    const sourceId = `rollback-global-${randomUUID()}`;
    fixture.incidentSourceIds.add(sourceId);
    const incidents = createRealIncidentsService();
    await incidents.autoCreateOrUpdate({
      title: 'Global rollback test incident',
      service: 'api',
      source: 'integration_cleanup',
      sourceId,
      severity: 'high',
      description: 'Global test incident without tenant information.',
    });
    const incident = await context.observer.getRepository(Incident).findOneByOrFail({ source: 'integration_cleanup', sourceId });
    fixture.incidentIds.add(incident.id);
    await incidents.addAffectedTenant(incident.id, fixture.tenant.id, 'A impact');
    await incidents.addAffectedTenant(incident.id, tenantB.id, 'B impact');
    const notification = await context.observer.getRepository(SuperAdminNotification).save({
      type: 'client_errors_spike',
      severity: 'warning',
      title: `Tenant ${fixture.tenant.slug} notification`,
      message: `Fixture ${fixture.tenant.id}`,
      source: 'client_errors',
      sourceId: randomUUID(),
      tenantId: fixture.tenant.id,
      actionRoute: `/super-admin/tenants/${fixture.tenant.id}`,
      readAt: null,
    });
    fixture.notificationIds.add(notification.id);
    const names = temporaryNames('association_delete_failure');
    await context.observer.query(`
      CREATE FUNCTION ${names.functionName}() RETURNS trigger AS $$
      BEGIN
        IF OLD.tenant_id = '${fixture.tenant.id}'::uuid THEN
          RAISE EXCEPTION 'controlled required cleanup failure';
        END IF;
        RETURN OLD;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER ${names.triggerName}
      BEFORE DELETE ON incident_affected_tenants
      FOR EACH ROW EXECUTE FUNCTION ${names.functionName}();
    `);
    cleanupStatements.push(`DROP TRIGGER IF EXISTS ${names.triggerName} ON incident_affected_tenants;`);
    cleanupStatements.push(`DROP FUNCTION IF EXISTS ${names.functionName}();`);

    await expect(createDeletionService().executeHardDelete(fixture.tenant.id, hardDeleteParams())).rejects.toThrow(
      'Falha durante a exclusão do tenant',
    );

    expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(1);
    expect(await context.observer.getRepository(Tenant).countBy({ id: tenantB.id })).toBe(1);
    expect(await context.observer.getRepository(IncidentAffectedTenant).countBy({ tenantId: fixture.tenant.id })).toBe(1);
    expect(await context.observer.getRepository(IncidentAffectedTenant).countBy({ tenantId: tenantB.id })).toBe(1);
    expect(await context.observer.getRepository(SuperAdminNotification).findOneBy({ id: notification.id })).toMatchObject({
      tenantId: fixture.tenant.id,
    });
    expect(await context.observer.getRepository(ClientErrorReport).countBy({ tenantId: fixture.tenant.id })).toBe(0);
  }, 30_000);

  it('PG-I: serializes an administrative association before hard delete and removes it with tenant A', async () => {
    const tenantB = await createAdditionalTenant('admin-race-b');
    const sourceId = `admin-race-${randomUUID()}`;
    fixture.incidentSourceIds.add(sourceId);
    const incidents = createRealIncidentsService();
    await incidents.autoCreateOrUpdate({
      title: 'Administrative association race',
      service: 'api',
      source: 'integration_cleanup',
      sourceId,
      severity: 'high',
      description: 'Global incident used to serialize an administrative association.',
    });
    const incident = await context.observer
      .getRepository(Incident)
      .findOneByOrFail({ source: 'integration_cleanup', sourceId });
    fixture.incidentIds.add(incident.id);
    await incidents.addAffectedTenant(incident.id, tenantB.id, 'B impact');

    const lockKey = advisoryKey();
    await holdAdvisoryLock(lockKey);
    await installAffectedTenantInsertPause(temporaryNames('admin_association'), lockKey);
    let associationPromise: Promise<IncidentAffectedTenant> | undefined;
    let deletePromise: Promise<unknown> | undefined;
    let lockReleased = false;

    try {
      associationPromise = incidents.addAffectedTenant(
        incident.id,
        fixture.tenant.id,
        'A impact',
        'untrusted tenant name',
        'untrusted-tenant-slug',
        actor,
      );
      const associationInsert = await waitForLockWait(
        '%INSERT INTO "incident_affected_tenants"%',
      );
      expect(associationInsert.wait_event_type).toBe('Lock');

      deletePromise = createDeletionService().executeHardDelete(
        fixture.tenant.id,
        hardDeleteParams(),
      );
      const deleteLock = await waitForLockWait('%FOR UPDATE%');
      expect(deleteLock.wait_event_type).toBe('Lock');
      expect(deleteLock.blocking_pids.length).toBeGreaterThan(0);

      await releaseAdvisoryLock(lockKey);
      lockReleased = true;
      const associated = await associationPromise;
      expect(associated).toMatchObject({
        tenantId: fixture.tenant.id,
        tenantName: fixture.tenant.nome,
        tenantSlug: fixture.tenant.slug,
      });
      await deletePromise;

      const affectedRepo = context.observer.getRepository(IncidentAffectedTenant);
      expect(
        await affectedRepo.countBy({ tenantId: fixture.tenant.id }),
      ).toBe(0);
      expect(
        await affectedRepo.findOneBy({
          incidentId: incident.id,
          tenantId: tenantB.id,
        }),
      ).toMatchObject({ tenantId: tenantB.id });
      expect(
        await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id }),
      ).toBe(0);
    } finally {
      if (!lockReleased) await releaseAdvisoryLock(lockKey);
      await Promise.allSettled(
        [associationPromise, deletePromise].filter(
          (promise): promise is Promise<unknown> => promise != null,
        ),
      );
    }
  }, 45_000);

  it('PG-J: rejects an administrative association queued behind hard delete', async () => {
    const sourceId = `delete-first-admin-${randomUUID()}`;
    fixture.incidentSourceIds.add(sourceId);
    const incidents = createRealIncidentsService();
    await incidents.autoCreateOrUpdate({
      title: 'Delete-first administrative association',
      service: 'api',
      source: 'integration_cleanup',
      sourceId,
      severity: 'high',
    });
    const incident = await context.observer
      .getRepository(Incident)
      .findOneByOrFail({ source: 'integration_cleanup', sourceId });
    fixture.incidentIds.add(incident.id);

    const lockKey = advisoryKey();
    await holdAdvisoryLock(lockKey);
    await installTenantDeletePause(temporaryNames('admin_delete_first'), lockKey);
    let deletePromise: Promise<unknown> | undefined;
    let associationPromise: Promise<'created' | Error> | undefined;
    let lockReleased = false;

    try {
      deletePromise = createDeletionService().executeHardDelete(
        fixture.tenant.id,
        hardDeleteParams(),
      );
      const deletePause = await waitForLockWait('%DELETE FROM "tenants"%');
      expect(deletePause.wait_event_type).toBe('Lock');

      associationPromise = incidents
        .addAffectedTenant(incident.id, fixture.tenant.id, 'late association')
        .then(() => 'created' as const)
        .catch((error) => error as Error);
      const associationLock = await waitForLockWait('%FOR SHARE%');
      expect(associationLock.wait_event_type).toBe('Lock');
      expect(associationLock.blocking_pids.length).toBeGreaterThan(0);

      await releaseAdvisoryLock(lockKey);
      lockReleased = true;
      await deletePromise;
      const associationOutcome = await associationPromise;
      expect(associationOutcome).toBeInstanceOf(NotFoundException);
      expect(
        await context.observer.getRepository(IncidentAffectedTenant).countBy({
          incidentId: incident.id,
          tenantId: fixture.tenant.id,
        }),
      ).toBe(0);
      expect(
        await context.observer.getRepository(TenantTimelineEvent).countBy({
          tenantId: fixture.tenant.id,
        }),
      ).toBe(0);
    } finally {
      if (!lockReleased) await releaseAdvisoryLock(lockKey);
      await Promise.allSettled(
        [deletePromise, associationPromise].filter(
          (promise): promise is Promise<unknown> => promise != null,
        ),
      );
    }
  }, 45_000);

  it('PG-K: rejects a stale administrative association after hard delete without side effects', async () => {
    const tenantB = await createAdditionalTenant('stale-association-b');
    const sourceId = `stale-association-${randomUUID()}`;
    fixture.incidentSourceIds.add(sourceId);
    const incidents = createRealIncidentsService();
    await incidents.autoCreateOrUpdate({
      title: 'Stale administrative association',
      service: 'api',
      source: 'integration_cleanup',
      sourceId,
      severity: 'high',
    });
    const incident = await context.observer
      .getRepository(Incident)
      .findOneByOrFail({ source: 'integration_cleanup', sourceId });
    fixture.incidentIds.add(incident.id);
    await incidents.addAffectedTenant(incident.id, tenantB.id, 'B impact');

    await createDeletionService().executeHardDelete(
      fixture.tenant.id,
      hardDeleteParams(),
    );

    await expect(
      incidents.addAffectedTenant(
        incident.id,
        fixture.tenant.id,
        'late association',
        fixture.tenant.nome,
        fixture.tenant.slug,
        actor,
      ),
    ).rejects.toThrow(NotFoundException);

    const affectedRepo = context.observer.getRepository(IncidentAffectedTenant);
    expect(
      await affectedRepo.countBy({ tenantId: fixture.tenant.id }),
    ).toBe(0);
    expect(
      await affectedRepo.findOneBy({
        incidentId: incident.id,
        tenantId: tenantB.id,
      }),
    ).toMatchObject({ tenantId: tenantB.id });
    expect(
      await context.observer.getRepository(TenantTimelineEvent).countBy({
        tenantId: fixture.tenant.id,
      }),
    ).toBe(0);
  }, 30_000);

  it('PG-L: reuses the report transaction for its incident association while hard delete is queued', async () => {
    const lockKey = advisoryKey();
    await holdAdvisoryLock(lockKey);
    await installReportInsertPause(temporaryNames('nested_report_lock'), lockKey);
    const reportService = createClientErrorsService({
      incidentsService: createRealIncidentsService(),
      notificationRepo: context.dataSourceA.getRepository(SuperAdminNotification),
      timeline: createRealTimelineService(),
    });
    let reportPromise: Promise<ClientErrorReport> | undefined;
    let deletePromise: Promise<unknown> | undefined;
    let lockReleased = false;

    try {
      reportPromise = reportService.reportError(
        {
          ...reportDto(`pg-l-${fixture.reportMessage}`),
          severity: 'critical',
          apiStatusCode: 500,
          frontendTraceId: `pg-l-${randomUUID()}`,
        },
        tenantActor(fixture.tenant.id),
      );
      const reportInsert = await waitForLockWait(
        '%INSERT INTO "client_error_reports"%',
      );
      expect(reportInsert.wait_event_type).toBe('Lock');

      deletePromise = createDeletionService().executeHardDelete(
        fixture.tenant.id,
        hardDeleteParams(),
      );
      const deleteLock = await waitForLockWait('%FOR UPDATE%');
      expect(deleteLock.wait_event_type).toBe('Lock');
      expect(deleteLock.blocking_pids.length).toBeGreaterThan(0);

      await releaseAdvisoryLock(lockKey);
      lockReleased = true;
      const report = trackFixtureReport(await reportPromise);
      fixture.incidentSourceIds.add(report.id);
      await deletePromise;

      expect(
        await context.observer.getRepository(IncidentAffectedTenant).countBy({
          tenantId: fixture.tenant.id,
        }),
      ).toBe(0);
      expect(
        await context.observer.getRepository(TenantTimelineEvent).countBy({
          tenantId: fixture.tenant.id,
        }),
      ).toBe(0);
      expect(
        await context.observer.getRepository(Tenant).countBy({
          id: fixture.tenant.id,
        }),
      ).toBe(0);
    } finally {
      if (!lockReleased) await releaseAdvisoryLock(lockKey);
      await Promise.allSettled(
        [reportPromise, deletePromise].filter(
          (promise): promise is Promise<unknown> => promise != null,
        ),
      );
    }
  }, 45_000);

  it('PG-A: keeps the real Tenant FOR SHARE until the direct timeline completes', async () => {
    let releaseTimeline!: () => void;
    let timelineStarted!: () => void;
    const started = new Promise<void>((resolve) => { timelineStarted = resolve; });
    const release = new Promise<void>((resolve) => { releaseTimeline = resolve; });
    const timeline = {
      recordEvent: jest.fn(async (event) => {
        await context.observer.query(
          `INSERT INTO tenant_timeline_events (tenant_id,type,severity,title,source,source_id,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())`,
          [event.tenantId, event.type, event.severity, event.title, event.source, event.sourceId],
        );
        timelineStarted();
        await release;
      }),
    };
    const reportService = createClientErrorsService({ timeline });
    const deletionService = createDeletionService();
    const reportPromise = reportService.reportError(reportDto(fixture.reportMessage), tenantActor(fixture.tenant.id));
    await started;
    const deletePromise = deletionService.executeHardDelete(fixture.tenant.id, hardDeleteParams());
    await waitForLockWait('%FOR UPDATE%');
    releaseTimeline();
    const report = await reportPromise;
    trackFixtureReport(report);
    await deletePromise;
    expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(0);
    expect(await context.observer.query('SELECT 1 FROM tenant_timeline_events WHERE tenant_id=$1', [fixture.tenant.id])).toHaveLength(0);
    expect(await context.observer.query('SELECT 1 FROM tenant_timeline_events t WHERE tenant_id=$1 AND NOT EXISTS (SELECT 1 FROM tenants x WHERE x.id=t.tenant_id)', [fixture.tenant.id])).toHaveLength(0);
    expect((await context.observer.getRepository(ClientErrorReport).findOneByOrFail({ id: report.id })).message).toBe('[anonymized after tenant hard delete]');
  }, 30_000);

  it('PG-D: waits for a derived write that fails after persistence, then leaves no personal data after hard delete', async () => {
    let releaseTimeline!: () => void;
    let timelineStarted!: () => void;
    const started = new Promise<void>((resolve) => { timelineStarted = resolve; });
    const release = new Promise<void>((resolve) => { releaseTimeline = resolve; });
    const timeline = {
      recordEvent: jest.fn(async (event) => {
        await context.observer.query(
          `INSERT INTO tenant_timeline_events (tenant_id,type,severity,title,source,source_id,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,NOW(),NOW())`,
          [event.tenantId, event.type, event.severity, event.title, event.source, event.sourceId],
        );
        timelineStarted();
        await release;
        throw new Error('simulated timeline failure after persistence');
      }),
    };
    const reportService = createClientErrorsService({ timeline });
    const deletionService = createDeletionService();
    const reportPromise = reportService.reportError(reportDto(fixture.reportMessage), tenantActor(fixture.tenant.id));
    await started;
    const deletePromise = deletionService.executeHardDelete(fixture.tenant.id, hardDeleteParams());
    const lock = await waitForLockWait('%FOR UPDATE%');
    expect(lock.wait_event_type).toBe('Lock');
    expect(lock.blocking_pids.length).toBeGreaterThan(0);
    releaseTimeline();
    const report = await reportPromise;
    trackFixtureReport(report);
    await deletePromise;

    expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(0);
    expect(await context.observer.query('SELECT 1 FROM tenant_timeline_events WHERE tenant_id=$1', [fixture.tenant.id])).toHaveLength(0);
    expect((await context.observer.getRepository(ClientErrorReport).findOneByOrFail({ id: report.id })).message).toBe('[anonymized after tenant hard delete]');
    expect(await orphanCount(fixture.tenant.id)).toBe(0);
  }, 30_000);

  it('PG-B: keeps Tenant FOR SHARE while the incident call is pending and minimizes its payload', async () => {
    let releaseIncident!: () => void;
    let signalStarted!: () => void;
    let captured: any;
    const started = new Promise<void>((resolve) => { signalStarted = resolve; });
    const release = new Promise<void>((resolve) => { releaseIncident = resolve; });
    const incidentsService = { autoCreateOrUpdate: jest.fn(async (params) => { captured = params; signalStarted(); await release; }) };
    const reportService = createClientErrorsService({ incidentsService });
    const deletionService = createDeletionService();
    const reportPromise = reportService.reportError({ ...reportDto(fixture.reportMessage), severity: 'critical', apiStatusCode: 500 }, tenantActor(fixture.tenant.id));
    await started;
    const deletePromise = deletionService.executeHardDelete(fixture.tenant.id, hardDeleteParams());
    const lock = await waitForLockWait('%FOR UPDATE%');
    expect(Number(lock.blocked_pid)).toBeGreaterThan(0);
    expect(lock.blocking_pids.length).toBeGreaterThan(0);
    expect(lock.wait_event_type).toBe('Lock');
    expect(lock.blocked_query).toContain('FOR UPDATE');
    const serialized = JSON.stringify(captured);
    for (const forbidden of [fixture.reportMessage, 'stack with test user content', 'SensitiveComponent', 'SensitiveErrorType', '/private/route', 'https://example.test/private/route', 'https://api.example.test/private', 'test-user@example.test', 'Test User']) expect(serialized).not.toContain(forbidden);
    releaseIncident();
    trackFixtureReport(await reportPromise);
    await deletePromise;
    expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(0);
  }, 30_000);

  it('PG-C: completes the 413 notification before releasing Tenant FOR SHARE', async () => {
    let releaseSave!: () => void;
    let signalSave!: () => void;
    let capturedIncident: any;
    let reportPromise: Promise<unknown> | undefined;
    let deletePromise: Promise<unknown> | undefined;
    let saveReleased = false;
    const saveStarted = new Promise<void>((resolve) => { signalSave = resolve; });
    const saveRelease = new Promise<void>((resolve) => { releaseSave = resolve; });
    const pii = {
      message: `free-error-message-${fixture.reportMessage}`,
      route: '/private/tenant-sensitive-016i',
      url: 'https://example.test/private/tenant-sensitive-016i',
      apiUrl: 'https://api.example.test/private/tenant-sensitive-016i',
      email: 'employee-sensitive-016i@example.test',
      name: 'Employee Sensitive 016I',
      stack: 'stack with employee-sensitive-016i marker',
    };
    const forbidden = [
      pii.message,
      pii.route,
      pii.url,
      pii.apiUrl,
      pii.email,
      pii.name,
      pii.stack,
      'SensitiveComponent',
      'SensitiveErrorType',
    ];
    const reports = context.observer.getRepository(ClientErrorReport);
    for (let index = 0; index < 2; index += 1) trackFixtureReport(await reports.save({ tenantId: fixture.tenant.id, message: `413-pg-c-${index}-${fixture.reportMessage}`, severity: 'warning', source: 'api', apiStatusCode: 413, occurrenceCount: 1, firstSeenAt: new Date(), lastSeenAt: new Date() }));
    const savedNotifications: any[] = [];
    const notificationRepo = { findOne: jest.fn().mockResolvedValue(null), create: jest.fn((value) => value), save: jest.fn(async (value) => { savedNotifications.push(value); signalSave(); await saveRelease; return value; }) };
    const incidentsService = { autoCreateOrUpdate: jest.fn(async (params) => { capturedIncident = params; }) };
    const reportService = createClientErrorsService({ notificationRepo, incidentsService });
    const deletionService = createDeletionService();
    let reportResolved = false;
    try {
      reportPromise = reportService.reportError({
        ...reportDto(pii.message),
        stack: pii.stack,
        apiStatusCode: 413,
        route: pii.route,
        url: pii.url,
        apiUrl: pii.apiUrl,
        metadata: { email: pii.email, name: pii.name, arbitrary: 'metadata-sensitive-016i' },
        frontendTraceId: `pg-c-${randomUUID()}`,
      }, { ...tenantActor(fixture.tenant.id), email: pii.email, nome: pii.name }).then((value) => { reportResolved = true; return value; });
      await saveStarted;
      deletePromise = deletionService.executeHardDelete(fixture.tenant.id, hardDeleteParams());
      const lock = await waitForLockWait('%FOR UPDATE%');
      expect(lock.wait_event_type).toBe('Lock');
      expect(lock.blocking_pids.length).toBeGreaterThan(0);
      expect(lock.blocked_query).toContain('FOR UPDATE');
      expect(reportResolved).toBe(false);
      expect(incidentsService.autoCreateOrUpdate).toHaveBeenCalledTimes(1);
      expect(notificationRepo.save).toHaveBeenCalledTimes(1);

      for (const sentinel of forbidden) {
        expect(JSON.stringify(capturedIncident)).not.toContain(sentinel);
        expect(JSON.stringify(savedNotifications[0])).not.toContain(sentinel);
      }
      expect(JSON.stringify(capturedIncident)).not.toContain('metadata-sensitive-016i');
      expect(JSON.stringify(savedNotifications[0])).not.toContain('metadata-sensitive-016i');

      releaseSave();
      saveReleased = true;
      trackFixtureReport(await reportPromise as ClientErrorReport);
      await deletePromise;
      expect(await context.observer.getRepository(Tenant).countBy({ id: fixture.tenant.id })).toBe(0);
    } finally {
      if (!saveReleased) releaseSave();
      await Promise.allSettled([reportPromise, deletePromise].filter((promise): promise is Promise<unknown> => promise != null));
    }
  }, 30_000);

  function createClientErrorsService(overrides: Record<string, any> = {}): ClientErrorsService {
    const noopRepository = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value),
    };
    return new ClientErrorsService(
      context.dataSourceA.getRepository(ClientErrorReport),
      (overrides.notificationRepo ?? noopRepository) as any,
      (overrides.timeline ?? { recordEvent: jest.fn() }) as any,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      (overrides.incidentsService ?? { autoCreateOrUpdate: jest.fn().mockResolvedValue(undefined) }) as any,
      context.dataSourceA,
    );
  }

  function createDeletionService(): TenantDeletionService {
    return new TenantDeletionService(
      context.dataSourceB.getRepository(Tenant),
      context.dataSourceB.getRepository(Funcionario),
      context.dataSourceB.getRepository(Subscription),
      context.dataSourceB,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      { recordEvent: jest.fn() } as any,
      {
        generateTenantStorageReport: jest.fn().mockResolvedValue({
          prefix: `tenants/${fixture.tenant.id}/`, objectCount: 0, totalBytes: 0, objects: [], blockedUnsafeObjects: [],
        }),
        deleteAllTenantFiles: jest.fn().mockResolvedValue({
          prefix: `tenants/${fixture.tenant.id}/`, objectCount: 0, deleted: 0, errors: [], totalBytes: 0,
        }),
      } as any,
      {
        assertActiveAuthorizationForHardDelete: jest.fn().mockResolvedValue(undefined),
        markAuthorizationUsedForHardDelete: jest.fn().mockResolvedValue(undefined),
      } as any,
    );
  }

  function createRealTimelineService(): TenantTimelineService {
    return new TenantTimelineService(context.dataSourceA.getRepository(TenantTimelineEvent));
  }

  function createRealIncidentsService(): IncidentsService {
    return new IncidentsService(
      context.dataSourceA.getRepository(Incident),
      context.dataSourceA.getRepository(IncidentEvent),
      context.dataSourceA.getRepository(IncidentAffectedTenant),
      context.dataSourceA,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      createRealTimelineService(),
      { resolveSlugForAutoIncident: jest.fn().mockReturnValue({ runbookSlug: null, recommendedAction: null }) } as any,
      context.dataSourceA.getRepository(ClientErrorReport),
    );
  }

  async function createFixture(): Promise<Fixture> {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 16);
    const tenant = await context.observer.getRepository(Tenant).save({
      nome: `Concurrency ${suffix}`,
      slug: `concurrency-${suffix}`,
      status: TenantStatus.SUSPENSO,
      plano: TenantPlano.FREE,
      lifecycleType: LifecycleType.NORMAL,
      scheduledDeletionAt: new Date(Date.now() - 60_000),
    });
    return {
      tenant,
      reportMessage: `integration-concurrency-${suffix}`,
      reportIds: new Set<string>(),
      tenantIds: new Set<string>([tenant.id]),
      notificationIds: new Set<string>(),
      incidentIds: new Set<string>(),
      incidentSourceIds: new Set<string>(),
      additionalTenantIds: new Set<string>(),
    };
  }

  async function createAdditionalTenant(label: string): Promise<Tenant> {
    const suffix = randomUUID().replace(/-/g, '').slice(0, 16);
    const tenant = await context.observer.getRepository(Tenant).save({
      nome: `${label} ${suffix}`,
      slug: `${label}-${suffix}`,
      status: TenantStatus.SUSPENSO,
      plano: TenantPlano.FREE,
      lifecycleType: LifecycleType.NORMAL,
      scheduledDeletionAt: new Date(Date.now() - 60_000),
    });
    fixture.tenantIds.add(tenant.id);
    fixture.additionalTenantIds.add(tenant.id);
    return tenant;
  }

  function trackFixtureReport(report: ClientErrorReport): ClientErrorReport {
    fixture.reportIds.add(report.id);
    return report;
  }

  function reportDto(message: string) {
    return {
      message,
      stack: 'stack with test user content',
      component: 'SensitiveComponent',
      severity: 'error',
      errorType: 'SensitiveErrorType',
      source: 'manual',
      route: '/private/route',
      url: 'https://example.test/private/route',
      frontendTraceId: 'trace-test-016i',
      requestId: 'request-test-016i',
      apiStatusCode: 500,
      apiUrl: 'https://api.example.test/private',
      apiMethod: 'POST',
      userAgent: 'test-agent',
      browser: 'test-browser',
      os: 'test-os',
      metadata: { email: 'test-user@example.test' },
    };
  }

  function tenantActor(tenantId: string) {
    return {
      tenantId,
      funcionarioId: randomUUID(),
      email: 'test-user@example.test',
      nome: 'Test User',
      cargo: 'MANAGER',
    };
  }

  function hardDeleteParams(tenant: Tenant = fixture.tenant) {
    return {
      confirmationToken: tenant.slug,
      confirmText: HARD_DELETE_CONFIRM_TEXT_FULL,
      reason: 'Integration concurrency validation',
      actor,
    };
  }

  async function holdAdvisoryLock(lockKey: number): Promise<void> {
    controller = context.observer.createQueryRunner();
    await controller.connect();
    await controller.query('SELECT pg_advisory_lock($1)', [lockKey]);
  }

  async function releaseAdvisoryLock(lockKey: number): Promise<void> {
    await controller?.query('SELECT pg_advisory_unlock($1)', [lockKey]);
  }

  async function installReportInsertPause(names: TemporaryNames, lockKey: number): Promise<void> {
    await context.observer.query(`
      CREATE FUNCTION ${names.functionName}() RETURNS trigger AS $$
      BEGIN
        IF NEW.tenant_id = '${fixture.tenant.id}'::uuid THEN
          PERFORM pg_advisory_xact_lock(${lockKey});
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER ${names.triggerName}
      BEFORE INSERT ON client_error_reports
      FOR EACH ROW EXECUTE FUNCTION ${names.functionName}();
    `);
    cleanupStatements.push(`DROP TRIGGER IF EXISTS ${names.triggerName} ON client_error_reports;`);
    cleanupStatements.push(`DROP FUNCTION IF EXISTS ${names.functionName}();`);
  }

  async function installTenantDeletePause(names: TemporaryNames, lockKey: number): Promise<void> {
    await context.observer.query(`
      CREATE FUNCTION ${names.functionName}() RETURNS trigger AS $$
      BEGIN
        IF OLD.id = '${fixture.tenant.id}'::uuid THEN
          PERFORM pg_advisory_xact_lock(${lockKey});
        END IF;
        RETURN OLD;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER ${names.triggerName}
      BEFORE DELETE ON tenants
      FOR EACH ROW EXECUTE FUNCTION ${names.functionName}();
    `);
    cleanupStatements.push(`DROP TRIGGER IF EXISTS ${names.triggerName} ON tenants;`);
    cleanupStatements.push(`DROP FUNCTION IF EXISTS ${names.functionName}();`);
  }

  async function installAffectedTenantInsertPause(names: TemporaryNames, lockKey: number): Promise<void> {
    await context.observer.query(`
      CREATE FUNCTION ${names.functionName}() RETURNS trigger AS $$
      BEGIN
        IF NEW.tenant_id = '${fixture.tenant.id}'::uuid THEN
          PERFORM pg_advisory_xact_lock(${lockKey});
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER ${names.triggerName}
      BEFORE INSERT ON incident_affected_tenants
      FOR EACH ROW EXECUTE FUNCTION ${names.functionName}();
    `);
    cleanupStatements.push(`DROP TRIGGER IF EXISTS ${names.triggerName} ON incident_affected_tenants;`);
    cleanupStatements.push(`DROP FUNCTION IF EXISTS ${names.functionName}();`);
  }

  async function waitForNotification(tenantId: string): Promise<void> {
    const timeoutAt = Date.now() + 10_000;
    while (Date.now() < timeoutAt) {
      const rows = await context.observer.query(
        'SELECT id FROM super_admin_notifications WHERE tenant_id = $1 LIMIT 1',
        [tenantId],
      );
      if (rows.length) {
        fixture.notificationIds.add(rows[0].id);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('expected real tenant notification was not persisted');
  }

  async function waitForLockWait(queryLike: string): Promise<any> {
    const timeoutAt = Date.now() + 10_000;
    while (Date.now() < timeoutAt) {
      const rows = await context.observer.query(`
        SELECT a.pid AS blocked_pid, a.wait_event_type, a.wait_event,
               a.query AS blocked_query, pg_blocking_pids(a.pid) AS blocking_pids
        FROM pg_stat_activity a
        WHERE a.datname = current_database()
          AND a.wait_event_type = 'Lock'
          AND a.query ILIKE $1
      `, [queryLike]);
      if (rows.length && rows[0].blocking_pids.length) return rows[0];
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`expected PostgreSQL lock wait was not observed for ${queryLike}`);
  }

  async function orphanCount(tenantId: string): Promise<number> {
    const rows = await context.observer.query(`
      SELECT COUNT(*)::int AS count
      FROM client_error_reports cer
      WHERE cer.tenant_id = $1
        AND NOT EXISTS (SELECT 1 FROM tenants t WHERE t.id = cer.tenant_id)
    `, [tenantId]);
    return rows[0].count;
  }

  async function readDatabaseDeadlocks(): Promise<number> {
    const rows = await context.observer.query(
      'SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()',
    );
    if (rows.length !== 1) throw new Error('PostgreSQL deadlock statistics are unavailable');
    return Number(rows[0].deadlocks);
  }

  async function countTenantScopedClientErrorRows(tenantIds: string[]): Promise<number> {
    const rows = await context.observer.query(`
      SELECT
        (SELECT COUNT(*) FROM client_error_reports WHERE tenant_id = ANY($1::uuid[]))
        + (SELECT COUNT(*) FROM incident_affected_tenants WHERE tenant_id = ANY($1::uuid[]))
        + (SELECT COUNT(*) FROM super_admin_notifications WHERE tenant_id = ANY($1::uuid[]))
        + (SELECT COUNT(*) FROM tenant_timeline_events WHERE tenant_id = ANY($1::uuid[]))
        AS count
    `, [tenantIds]);
    return Number(rows[0].count);
  }
});

type TemporaryNames = { functionName: string; triggerName: string };

function temporaryNames(prefix: string): TemporaryNames {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 16);
  return {
    functionName: `integration_${prefix}_fn_${suffix}`,
    triggerName: `integration_${prefix}_trigger_${suffix}`,
  };
}

function advisoryKey(): number {
  return Math.floor(Math.random() * 2_000_000_000) + 1;
}
