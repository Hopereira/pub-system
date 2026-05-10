# Super Admin 360° — Centro de Comando SaaS

**Versão:** 1.0 | **Fase:** 11 | **Data:** 2026-05-09

---

## Visão Geral

O Super Admin 360° é a evolução do dashboard de administração da plataforma pub-system,
transformando-o em um centro de comando SaaS completo. A evolução foi feita de forma
**incremental e aditiva** — sem reescrever código existente, sem criar duplicatas,
sem alterar banco de dados, autenticação ou permissões.

---

## O que foi adicionado nesta fase

### Backend — Novos métodos em `SuperAdminService`

| Método | Descrição |
|--------|-----------|
| `getTenantHealth(id)` | Calcula health score (0-100), métricas e alertas por tenant sem migration |
| `getBackupStatus()` | Lê o BACKUP_DIR do sistema de arquivos e retorna status do último backup |
| `getDashboardSummary()` | Agrega métricas + backup + contagem de alertas por tenant |

### Backend — Novos endpoints em `SuperAdminController`

| Endpoint | Descrição |
|----------|-----------|
| `GET /super-admin/tenants/:id/health` | Saúde detalhada + alertas de um tenant |
| `GET /super-admin/backups/status` | Status do último backup do sistema |
| `GET /super-admin/dashboard/summary` | Dashboard summary agregado |

### Frontend — Novos tipos em `superAdminService.ts`

- `TenantAlert` — alerta calculado com code, severity, title, description, suggestedAction
- `TenantHealth` — saúde completa do tenant (score, métricas, alertas)
- `BackupStatus` — status do backup (ok/warning/critical/unavailable)
- `DashboardSummary` — resumo agregado do dashboard

### Frontend — Novos métodos em `superAdminService.ts`

- `getTenantHealth(tenantId)` — GET /super-admin/tenants/:id/health
- `getBackupStatus()` — GET /super-admin/backups/status
- `getDashboardSummary()` — GET /super-admin/dashboard/summary

### Frontend — `TenantDetailsModal.tsx` (6 abas)

| Aba | Status | O que tem |
|-----|--------|-----------|
| Informações | existente | Dados do tenant, CNPJ, ID, datas |
| **Saúde** | **nova** | Health score, métricas, alertas calculados, diagnóstico por tenant |
| **Ações** | **nova** | Comunicação (reenviar e-mail), Status (suspender/reativar/plano), Zona de Perigo |
| Funcionários | existente | Lista de funcionários com status |
| Empresa | existente | Dados da empresa, busca de CEP |
| Resetar Senha | existente | Reset de senha do admin |

### Frontend — `super-admin/page.tsx` (melhorias)

- **Card de Backup** — exibido abaixo dos stats cards, com status colorido (ok/warning/critical/unavailable)
- **Filtros de Status** — dropdown para filtrar por ATIVO/TRIAL/SUSPENSO/INATIVO
- **Filtros de Plano** — dropdown para filtrar por FREE/BASIC/PRO/ENTERPRISE
- **Contador de resultados** — mostra filteredTenants/totalTenants
- **Botão Limpar filtros** — reseta todos os filtros
- **Botão Ver Detalhes (👁)** — abre TenantDetailsModal existente direto da tabela
- **TenantDetailsModal** integrado na página

---

## Alertas do Sistema de Saúde (sem migration)

| Código | Severidade | Quando dispara |
|--------|-----------|----------------|
| `NO_ADMIN_FOUND` | critical | Nenhum funcionário ADMIN vinculado ao tenant |
| `NO_EMPRESA_FOUND` | critical | Nenhuma empresa com slug do tenant |
| `NO_PRODUCTS` | warning | Nenhum produto cadastrado |
| `NO_TABLES` | warning | Nenhuma mesa cadastrada |
| `NO_RECENT_ORDERS` | info | Nenhum pedido registrado (e tem funcionários) |
| `TRIAL_EXPIRING` | warning | Trial expira em ≤ 3 dias |
| `PAYMENT_UNKNOWN` | info | Integração de pagamento não implementada (sempre presente) |

**Health Score**: 100 - (criticals × 30) - (warnings × 10), mínimo 0.

---

## Regras Mantidas (Não Alteradas)

- ✅ Schema do banco — nenhuma migration
- ✅ Autenticação JWT — nenhuma mudança
- ✅ Guards e permissões — nenhuma mudança
- ✅ 14 endpoints existentes — nenhuma remoção ou alteração
- ✅ 13 métodos existentes do `superAdminService.ts` — nenhuma alteração
- ✅ 4 abas existentes do `TenantDetailsModal` — nenhuma remoção
- ✅ Backward compatible 100%

---

## Como usar

### Aba Saúde no TenantDetailsModal

1. Abrir qualquer tenant via "Ver Detalhes" (👁) na tabela
2. Clicar na aba "Saúde"
3. Clicar em "Carregar Diagnóstico" (lazy load — não chama automaticamente)
4. Ver health score, métricas e alertas com sugestões de ação
5. Botão de refresh no score para recarregar

### Card de Backup no Dashboard

- Carrega automaticamente junto com os dados do dashboard
- Verde (ok): backup atualizado dentro do `BACKUP_MAX_AGE_HOURS` (padrão: 24h)
- Amarelo (warning): backup existe mas está atrasado
- Vermelho (critical): nenhum backup encontrado
- Cinza (unavailable): diretório `BACKUP_DIR` não existe (normal em ambientes sem backup configurado)

### Filtros na Tabela de Tenants

- Combinação livre de busca texto + filtro status + filtro plano
- Contador mostra quantos tenants passaram nos filtros
- Botão "Limpar" aparece quando há filtros ativos

---

## Variáveis de Ambiente Relevantes

```env
BACKUP_DIR=/path/to/backups        # Diretório de backups (padrão: ./backups)
BACKUP_MAX_AGE_HOURS=24            # Idade máxima do backup em horas (padrão: 24)
TENANT_SECURITY_MODE=legacy        # Modo de segurança multi-tenant
```
