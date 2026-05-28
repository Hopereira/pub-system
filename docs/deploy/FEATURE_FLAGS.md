# Feature Flags para Deploy Seguro (ZD-GLOBAL)

**Documento:** Deploy Seguro — Feature Flags  
**Versão:** 1.0  
**Data:** 28/05/2026  
**Status:** 📝 Draft

---

## 1. Visão Geral

Este documento define o sistema de **Feature Flags para Deploy** do Pub System. Diferente das [Features de Plano](../planos/FEATURES.md) (que controlam funcionalidades por assinatura), estas flags controlam **comportamentos críticos do sistema** e permitem desativar rapidamente mudanças que causem problemas em produção.

### Objetivos

1. **Reduzir risco de deploy:** Novas funcionalidades P0/P1 podem ser desativadas sem rollback de código
2. **Recovery rápido:** Desativar uma flag é mais rápido que fazer rollback
3. **Teste em produção:** Habilitar gradualmente para subset de tenants
4. **Kill switch:** Desativar imediatamente funcionalidades que degradam performance

---

## 2. Tipos de Feature Flags

### 2.1 Por Escopo

| Tipo | Descrição | Exemplo |
|------|-----------|---------|
| **Global** | Aplica a todos os tenants | `NEW_AUTH_FLOW_ENABLED` |
| **Tenant** | Aplica a tenant específico | `tenant-123-NEW_CHECKOUT_FLOW` |
| **Percentual** | Aplica a X% de requisições | `NEW_PAGAMENTO_ENABLED=10` |

### 2.2 Por Persistência

| Tipo | Armazenamento | Uso |
|------|---------------|-----|
| **Config (Env)** | `.env`, CI/CD | Flags estáveis, mudam com deploy |
| **Database** | Tabela `system_settings` | Flags dinâmicas, mudam em runtime |
| **Cache** | Redis | Cache de flags DB para performance |

---

## 3. Flags Implementadas

### 3.1 Flags de Segurança (P0 — System Critical)

| Flag | Descrição | Padrão | P0/P1 |
|------|-----------|--------|-------|
| `RLS_ENABLED` | Row Level Security ativo | `true` | P0 |
| `RLS_DRY_RUN` | RLS loga violações sem bloquear | `false` | P0 |
| `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE` | Exige signature em webhooks | `true` | P0 |
| `EMAIL_ENABLED` | Envio de emails ativo | `false` | P1 |

### 3.2 Flags de Funcionalidade (P1 — Business Critical)

| Flag | Descrição | Padrão | P0/P1 |
|------|-----------|--------|-------|
| `SENTRY_ENABLED` | Observabilidade Sentry | `true` | P1 |
| `BACKUP_RESTORE_TEST_ENABLED` | Teste automático de restore | `false` | P1 |
| `SUPER_ADMIN_HARD_DELETE_ENABLED` | Hard delete de tenants | `false` | P1 |
| `SUPPORT_ATTACHMENTS_ENABLED` | Anexos em tickets de suporte | `false` | P1 |

### 3.3 Flags de Novas Funcionalidades (Kill Switches)

| Flag | Descrição | Status |
|------|-----------|--------|
| `AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED` | Auto-ativar funcionários no login (Fase I2) | **NEEDS IMPLEMENTATION** |
| `FUNCIONARIOS_WS_ENABLED` | WebSocket de atualização de funcionários | **NEEDS IMPLEMENTATION** |
| `ONBOARDING_PREPARO_REQUIRED_ENABLED` | Forçar 1º ambiente como PREPARO | **NEEDS IMPLEMENTATION** |
| `NEW_CHECKOUT_FLOW_ENABLED` | Novo fluxo de checkout v2 | **NEEDS IMPLEMENTATION** |
| `NEW_ORDER_FLOW_ENABLED` | Novo fluxo de pedido v2 | **NEEDS IMPLEMENTATION** |

---

## 4. Implementação

### 4.1 Estrutura de Dados

```typescript
// backend/src/config/features/deploy-features.config.ts

export enum DeployFeature {
  // System Critical (P0)
  RLS_ENABLED = 'RLS_ENABLED',
  RLS_DRY_RUN = 'RLS_DRY_RUN',
  PAYMENT_WEBHOOK_REQUIRE_SIGNATURE = 'PAYMENT_WEBHOOK_REQUIRE_SIGNATURE',

  // Business Critical (P1)
  SENTRY_ENABLED = 'SENTRY_ENABLED',
  EMAIL_ENABLED = 'EMAIL_ENABLED',

  // Kill Switches (New Features)
  AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED = 'AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED',
  FUNCIONARIOS_WS_ENABLED = 'FUNCIONARIOS_WS_ENABLED',
  NEW_CHECKOUT_FLOW_ENABLED = 'NEW_CHECKOUT_FLOW_ENABLED',
}

interface FeatureFlag {
  name: DeployFeature;
  description: string;
  defaultValue: boolean;
  category: 'P0_SYSTEM' | 'P1_BUSINESS' | 'KILL_SWITCH';
  since: string; // Versão/data de introdução
}

export const DEPLOY_FEATURE_DEFINITIONS: Record<DeployFeature, FeatureFlag> = {
  [DeployFeature.RLS_ENABLED]: {
    name: DeployFeature.RLS_ENABLED,
    description: 'Row Level Security ativo para todas as queries',
    defaultValue: true,
    category: 'P0_SYSTEM',
    since: '2026-04-15',
  },
  // ... mais flags
};
```

### 4.2 Service de Feature Flags

```typescript
// backend/src/config/features/deploy-features.service.ts

@Injectable()
export class DeployFeaturesService {
  private readonly logger = new Logger(DeployFeaturesService.name);

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(SystemSetting)
    private readonly settingsRepo: Repository<SystemSetting>,
  ) {}

  /**
   * Verifica se uma feature está habilitada
   * Ordem de precedência:
   * 1. Environment variable (mais alta)
   * 2. Database setting
   * 3. Default value (mais baixa)
   */
  async isEnabled(feature: DeployFeature, tenantId?: string): Promise<boolean> {
    // 1. Verificar env var
    const envValue = this.config.get<string>(feature);
    if (envValue !== undefined) {
      return envValue === 'true' || envValue === '1';
    }

    // 2. Verificar database (global ou tenant-specific)
    const setting = await this.getSetting(feature, tenantId);
    if (setting !== null) {
      return setting === 'true' || setting === '1';
    }

    // 3. Retornar default
    return DEPLOY_FEATURE_DEFINITIONS[feature].defaultValue;
  }

  /**
   * Verifica feature e lança exceção se desabilitada
   */
  async requireEnabled(feature: DeployFeature): Promise<void> {
    const enabled = await this.isEnabled(feature);
    if (!enabled) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'FEATURE_DISABLED',
        message: `Feature ${feature} está temporariamente desabilitada`,
        feature,
      });
    }
  }

  /**
   * Atualiza feature flag no database (Super Admin only)
   */
  async setFeature(
    feature: DeployFeature,
    value: boolean,
    tenantId?: string,
    reason?: string,
  ): Promise<void> {
    await this.settingsRepo.save({
      key: tenantId ? `${tenantId}:${feature}` : feature,
      value: value ? 'true' : 'false',
      updatedAt: new Date(),
      updatedBy: 'system',
      reason,
    });

    this.logger.log(`🚩 Feature ${feature} = ${value}${tenantId ? ` (tenant: ${tenantId})` : ''}`);
  }
}
```

### 4.3 Decorator para Controllers

```typescript
// backend/src/common/decorators/require-feature-flag.decorator.ts

export const REQUIRE_FEATURE_FLAG_KEY = 'requireFeatureFlag';

/**
 * Bloqueia rota se feature flag estiver desabilitada
 * 
 * @example
 * @RequireFeatureFlag(DeployFeature.NEW_CHECKOUT_FLOW_ENABLED)
 * @Post('checkout/v2')
 * async checkoutV2() { }
 */
export const RequireFeatureFlag = (feature: DeployFeature) =>
  applyDecorators(
    SetMetadata(REQUIRE_FEATURE_FLAG_KEY, feature),
    UseGuards(FeatureFlagGuard),
  );
```

### 4.4 Guard de Feature Flag

```typescript
// backend/src/common/guards/feature-flag.guard.ts

@Injectable()
export class FeatureFlagGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly featuresService: DeployFeaturesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const feature = this.reflector.getAllAndOverride<DeployFeature>(
      REQUIRE_FEATURE_FLAG_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!feature) return true;

    const enabled = await this.featuresService.isEnabled(feature);

    if (!enabled) {
      throw new ForbiddenException({
        statusCode: 403,
        error: 'FEATURE_DISABLED',
        message: `Esta funcionalidade está temporariamente desabilitada (${feature})`,
        feature,
      });
    }

    return true;
  }
}
```

---

## 5. Uso no Código

### 5.1 No Controller (Bloqueio Total)

```typescript
@Controller('auth')
export class AuthController {
  @Post('login')
  @RequireFeatureFlag(DeployFeature.AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED)
  async loginV2(@Body() dto: LoginDto) {
    // Nova lógica com auto-ativação
  }

  @Post('login')
  async loginV1(@Body() dto: LoginDto) {
    // Lógica antiga (fallback)
  }
}
```

### 5.2 No Service (Comportamento Condicional)

```typescript
@Injectable()
export class FuncionarioService {
  async handleLogin(funcionarioId: string) {
    const autoActivationEnabled = await this.featuresService.isEnabled(
      DeployFeature.AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED,
    );

    if (autoActivationEnabled) {
      // Novo comportamento: auto-ativação
      await this.autoActivate(funcionarioId);
    } else {
      // Comportamento antigo: exige ativação manual
      return { requiresActivation: true };
    }
  }
}
```

### 5.3 No Frontend (UI Condicional)

```typescript
// frontend/components/FeatureGate.tsx

export const FeatureGate: React.FC<{
  feature: DeployFeature;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}> = ({ feature, fallback, children }) => {
  const { data: flags } = useDeployFeatures();

  if (!flags?.[feature]) {
    return fallback || null;
  }

  return <>{children}</>;
};

// Uso
<FeatureGate
  feature={DeployFeature.FUNCIONARIOS_WS_ENABLED}
  fallback={<FuncionariosList />}
>
  <FuncionariosListWebSocket />
</FeatureGate>
```

---

## 6. Operações

### 6.1 Desativar Feature em Produção (Kill Switch)

```bash
# Método 1: Environment variable (requer restart)
export AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED=false
docker restart pub-backend

# Método 2: Database (runtime, sem restart)
curl -X POST https://api.pubsystem.com.br/admin/features \
  -H "Authorization: Bearer $SUPER_ADMIN_TOKEN" \
  -d '{
    "feature": "AUTH_EMPLOYEE_AUTO_ACTIVATION_ENABLED",
    "enabled": false,
    "reason": "Login 500 error after I2 deploy"
  }'
```

### 6.2 Verificar Status das Flags

```bash
# Via API (Super Admin)
curl https://api.pubsystem.com.br/admin/features \
  -H "Authorization: Bearer $SUPER_ADMIN_TOKEN"

# Via logs
docker logs pub-backend | grep "🚩 Feature"
```

### 6.3 Rollback de Feature vs Rollback de Código

| Cenário | Ação | Tempo |
|---------|------|-------|
| Feature causando erro | Desativar flag | 5s |
| Feature com bug crítico | Code-only rollback | 30s |
| Migration errada | Requer intervenção manual | 5-30min |

---

## 7. Checklist de Implementação

### Nova Feature P0/P1

- [ ] Criar flag em `DeployFeature` enum
- [ ] Adicionar definição em `DEPLOY_FEATURE_DEFINITIONS`
- [ ] Documentar default value e categoria
- [ ] Implementar `@RequireFeatureFlag()` no controller ou `isEnabled()` no service
- [ ] Implementar fallback para comportamento antigo
- [ ] Testar: flag ON → feature funciona
- [ ] Testar: flag OFF → feature desabilita graceful
- [ ] Adicionar ao dashboard de Super Admin
- [ ] Documentar no runbook de incidente

### Antes do Deploy

- [ ] Verificar se todas as flags P0 estão `true` em produção
- [ ] Verificar se kill switches de novas features estão `false` (se necessário)
- [ ] Documentar no CHANGELOG quais features são controladas por flag

---

## 8. Dashboard Super Admin

Endpoint sugerido para visualização e controle:

```
GET /admin/features
→ Lista todas as flags com status atual (env vs db vs default)

POST /admin/features/:feature
→ Atualiza flag no database (runtime, sem restart)

GET /admin/features/:feature/history
→ Histórico de mudanças (quem, quando, por quê)
```

---

## 9. Referências

- [Plan Features](./plan-features.service.ts) — Features por plano de assinatura
- [Feature Guard](./feature.guard.ts) — Guarda de acesso a features
- [Deploy Guide](./DEPLOYMENT_GUIDE.md) — Guia geral de deploy
- [Incident Runbook](./INCIDENT_RUNBOOK.md) — Como responder a incidentes

---

**Data de criação:** 28/05/2026  
**Última atualização:** 28/05/2026  
**Responsável:** SRE/DevOps
