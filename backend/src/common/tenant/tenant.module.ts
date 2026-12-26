import { Module, Global } from '@nestjs/common';
import { APP_INTERCEPTOR, APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TenantContextService } from './tenant-context.service';
import { TenantResolverService } from './tenant-resolver.service';
import { TenantInterceptor } from './tenant.interceptor';
import { TenantLoggingInterceptor } from './tenant-logging.interceptor';
import { TenantGuard } from './guards/tenant.guard';
import { TenantRateLimitGuard } from './guards/tenant-rate-limit.guard';
import { TenantRlsSubscriber } from './tenant-rls.subscriber';
import { SubscriptionRlsContextService } from './subscription-rls-context.service';
import { TenantRlsMiddleware } from './tenant-rls.middleware';
import { FeatureGuard } from './guards/feature.guard';
import { TenantProvisioningService } from './services/tenant-provisioning.service';
import { SuperAdminService } from './services/super-admin.service';
import { TenantDeletionService } from './services/tenant-deletion.service';
import { TenantHardDeleteAuthorizationService } from './services/tenant-hard-delete-authorization.service';
import { PlanFeaturesService } from './services/plan-features.service';
import { TenantEntitlementResolverService } from './services/tenant-entitlement-resolver.service';
import { TenantEntitlementObservabilityService } from './services/tenant-entitlement-observability.service';
import { TenantLifecycleNotificationObservabilityService } from './services/tenant-lifecycle-notification-observability.service';
import { TenantLifecycleNotificationOutboxService } from './services/tenant-lifecycle-notification-outbox.service';
import { TenantLifecycleNotificationRecipientResolver } from './services/tenant-lifecycle-notification-recipient-resolver.service';
import { TenantLifecycleNotificationRecipientObservabilityService } from './services/tenant-lifecycle-notification-recipient-observability.service';
import { TENANT_RECIPIENT_MANAGEMENT_SERVICE } from './services/tenant-lifecycle-notification-recipient-management.constants';
import { TenantLifecycleNotificationRecipientManagementService } from './services/tenant-lifecycle-notification-recipient-management.service';
import { TenantLifecycleNotificationRecipientOperation } from './entities/tenant-lifecycle-notification-recipient-operation.entity';
import { TenantTimelineEvent } from '../../modulos/tenant-timeline/entities/tenant-timeline-event.entity';
import { TrialEndDateCleanupService } from './services/trial-end-date-cleanup.service';
import { DemoTrialStatusRepairService } from './services/demo-trial-status-repair.service';
import { TrialExpirationTransitionService } from './services/trial-expiration-transition.service';
import { CloudflareDnsService } from './services/cloudflare-dns.service';
import { SuperAdminController } from './controllers/super-admin.controller';
import { SuperAdminEntitlementController } from './controllers/super-admin-entitlement.controller';
import { SuperAdminHardDeleteAuthorizationController } from './controllers/super-admin-hard-delete-authorization.controller';
import { TenantLifecycleNotificationRecipientManagementController } from './controllers/tenant-lifecycle-notification-recipient-management.controller';
import { PlanFeaturesController } from './controllers/plan-features.controller';
import { PublicRegistrationController } from './controllers/public-registration.controller';
import { Empresa } from '../../modulos/empresa/entities/empresa.entity';
import { Tenant } from './entities/tenant.entity';
import { TenantHardDeleteAuthorization } from './entities/tenant-hard-delete-authorization.entity';
import { TenantLifecycleNotificationOutbox } from './entities/tenant-lifecycle-notification-outbox.entity';
import { TenantLifecycleNotificationRecipient } from './entities/tenant-lifecycle-notification-recipient.entity';
import { Ambiente } from '../../modulos/ambiente/entities/ambiente.entity';
import { Mesa } from '../../modulos/mesa/entities/mesa.entity';
import { Funcionario } from '../../modulos/funcionario/entities/funcionario.entity';
import { Pedido } from '../../modulos/pedido/entities/pedido.entity';
import { Comanda } from '../../modulos/comanda/entities/comanda.entity';
import { Plan } from '../../modulos/plan/entities/plan.entity';
import { Produto } from '../../modulos/produto/entities/produto.entity';
import { PasswordReset } from '../../auth/entities/password-reset.entity';
import { PasswordResetService } from '../../auth/password-reset.service';
import { LegalModule } from '../../modulos/legal/legal.module';
import { TenantTimelineModule } from '../../modulos/tenant-timeline/tenant-timeline.module';
import { CommercialLeadModule } from '../../modulos/commercial-lead/commercial-lead.module';
import { Subscription } from '../../modulos/payment/entities/subscription.entity';
import { StorageModule } from '../../shared/storage/storage.module';

/**
 * TenantModule - Módulo global para Multi-tenancy
 * 
 * Este módulo é marcado como @Global para que os serviços de tenant
 * estejam disponíveis em toda a aplicação sem necessidade de importação explícita.
 * 
 * Serviços:
 * - TenantContextService: Armazena o tenant da requisição atual (Scope.REQUEST)
 * - TenantResolverService: Resolve slugs/IDs para informações do tenant
 * - TenantInterceptor: Captura híbrida (subdomínio + slug + JWT)
 * - TenantLoggingInterceptor: Adiciona tenant_id nos logs
 * - TenantProvisioningService: Automação de criação de novos bares
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([Empresa, Tenant, TenantHardDeleteAuthorization, TenantLifecycleNotificationOutbox, TenantLifecycleNotificationRecipient, TenantLifecycleNotificationRecipientOperation, Ambiente, Mesa, Funcionario, Pedido, Comanda, Plan, Produto, PasswordReset, Subscription, TenantTimelineEvent]),
    LegalModule,
    TenantTimelineModule,
    CommercialLeadModule,
    StorageModule,
    // JwtModule para decodificar tokens no TenantInterceptor
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        secret: configService.get<string>('JWT_SECRET'),
      }),
      inject: [ConfigService],
    }),
  ],
  controllers: [SuperAdminController, SuperAdminEntitlementController, SuperAdminHardDeleteAuthorizationController, TenantLifecycleNotificationRecipientManagementController, PlanFeaturesController, PublicRegistrationController],
  providers: [
    TenantContextService,
    TenantResolverService,
    TenantInterceptor,
    TenantLoggingInterceptor,
    TenantGuard,
    TenantRateLimitGuard,
    FeatureGuard,
    TenantProvisioningService,
    SuperAdminService,
    TenantDeletionService,
    TenantHardDeleteAuthorizationService,
    PlanFeaturesService,
    TenantEntitlementResolverService,
    TenantEntitlementObservabilityService,
    TenantLifecycleNotificationObservabilityService,
    TenantLifecycleNotificationOutboxService,
    TenantLifecycleNotificationRecipientResolver,
    TenantLifecycleNotificationRecipientObservabilityService,
    TenantLifecycleNotificationRecipientManagementService,
    { provide: TENANT_RECIPIENT_MANAGEMENT_SERVICE, useExisting: TenantLifecycleNotificationRecipientManagementService },
    TrialEndDateCleanupService,
    DemoTrialStatusRepairService,
    TrialExpirationTransitionService,
    CloudflareDnsService,
    TenantRlsSubscriber,
    SubscriptionRlsContextService,
    TenantRlsMiddleware,
    PasswordResetService,
    // 🏢 Interceptor Global: Captura tenant de subdomínio/URL/JWT
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantInterceptor,
    },
    // 📊 Logging Interceptor: Adiciona tenant_id em todos os logs HTTP
    {
      provide: APP_INTERCEPTOR,
      useClass: TenantLoggingInterceptor,
    },
    // 🛡️ Guard Global: Bloqueia acesso cross-tenant
    {
      provide: APP_GUARD,
      useClass: TenantGuard,
    },
    // ⚡ Rate Limiting por Tenant: Limites baseados no plano
    {
      provide: APP_GUARD,
      useClass: TenantRateLimitGuard,
    },
  ],
  exports: [
    TypeOrmModule, // Exportar TypeOrmModule para que os repositories estejam disponíveis
    TenantContextService,
    TenantResolverService,
    TenantInterceptor,
    TenantLoggingInterceptor,
    TenantGuard,
    TenantRateLimitGuard,
    FeatureGuard,
    TenantProvisioningService,
    SuperAdminService,
    TenantDeletionService,
    TenantHardDeleteAuthorizationService,
    PlanFeaturesService,
    TenantEntitlementResolverService,
    TenantEntitlementObservabilityService,
    TenantLifecycleNotificationObservabilityService,
    TenantLifecycleNotificationOutboxService,
    TenantLifecycleNotificationRecipientResolver,
    TenantLifecycleNotificationRecipientObservabilityService,
    TenantLifecycleNotificationRecipientManagementService,
    TrialEndDateCleanupService,
    DemoTrialStatusRepairService,
    TrialExpirationTransitionService,
    CloudflareDnsService,
    TenantRlsSubscriber,
    SubscriptionRlsContextService,
    TenantRlsMiddleware,
    PasswordResetService,
  ],
})
export class TenantModule {}
