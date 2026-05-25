# Relatório de Sessão — Fase H8: Fechamento tenant_id operacional (Revisão Final da Onda H)

**Data:** 2026-05-24  
**Tipo:** Revisão final + auditoria + pequenos ajustes + fechamento  
**Resultado:** ✅ Onda H concluída. 1004/1004 testes. tsc 0 erros. Zero órfãos operacionais.

---

## 1. Leitura obrigatória confirmada

- `docs/database/orphan-tenant-audit.md` — lido
- `docs/current/SEGURANCA.md` — lido
- `docs/architecture/adr/ADR-CLIENTES-GLOBAIS-VS-TENANT-SCOPED.md` — lido
- `RELATORIO_SESSAO_FASE_H2` até `RELATORIO_SESSAO_FASE_H7` — lidos
- `TenantAwareEntity` — não alterado
- `Cliente` — não alterado

---

## 2. Mapeamento final de todas as tabelas com tenant_id

35 tabelas possuem coluna `tenant_id` no banco. Classificação completa:

| Tabela | is_nullable | Entidade TypeORM | Status |
|---|---|---|---|
| `aberturas_caixa` | NO | `AberturaCaixa` | ✅ ALINHADO H6 |
| `ambientes` | NO | `Ambiente` | ✅ ALINHADO H4 |
| `audit_logs` | YES | — (infra) | ℹ️ INFRA_SUPORTE |
| `avaliacoes` | NO | `Avaliacao` | ✅ ALINHADO H6 |
| `client_error_reports` | YES | — (infra) | ℹ️ INFRA_SUPORTE |
| `clientes` | YES | `Cliente` | ⚠️ EXCECAO_DESIGN (global por CPF — ADR) |
| `comanda_agregados` | NO | `ComandaAgregado` | ✅ ALINHADO **H8** |
| `comandas` | NO | `Comanda` | ✅ ALINHADO H2 |
| `commercial_leads` | YES | — (infra) | ℹ️ INFRA_SUPORTE |
| `cookie_preferences` | YES | — (infra) | ℹ️ INFRA_SUPORTE |
| `empresas` | NO | `Empresa` | ✅ ALINHADO H7 |
| `eventos` | NO | `Evento` | ✅ ALINHADO H7 |
| `fechamentos_caixa` | NO | `FechamentoCaixa` | ✅ ALINHADO H6 |
| `funcionarios` | YES | `Funcionario` | ⚠️ EXCECAO_DESIGN (SUPER_ADMIN nullable por design) |
| `incident_affected_tenants` | NO | `IncidentAffectedTenant` | ℹ️ INFRA_SUPORTE (entidade própria, sem herança) |
| `itens_pedido` | NO | `ItemPedido` | ✅ ALINHADO H6 |
| `legal_acceptances` | YES | — (infra) | ℹ️ INFRA_SUPORTE |
| `medalhas` | NO | `Medalha` | ✅ ALINHADO **H8** |
| `medalhas_garcons` | NO | `MedalhaGarcom` | ✅ ALINHADO **H8** |
| `mesas` | NO | `Mesa` | ✅ ALINHADO H4 |
| `movimentacoes_caixa` | NO | `MovimentacaoCaixa` | ✅ ALINHADO H6 |
| `paginas_evento` | NO | `PaginaEvento` | ✅ ALINHADO H7 |
| `pedidos` | NO | `Pedido` | ✅ ALINHADO H2 |
| `pontos_entrega` | NO | `PontoEntrega` | ✅ ALINHADO H7 |
| `privacy_requests` | YES | — (infra) | ℹ️ INFRA_SUPORTE |
| `produtos` | NO | `Produto` | ✅ ALINHADO H4 |
| `refresh_tokens` | YES | — (infra) | ℹ️ INFRA_SUPORTE |
| `retiradas_itens` | NO | `RetiradaItem` | ✅ ALINHADO H6 |
| `sangrias` | NO | `Sangria` | ✅ ALINHADO H6 |
| `super_admin_notifications` | YES | — (infra super-admin) | ℹ️ INFRA_SUPORTE |
| `support_attachments` | NO | `SupportAttachment` | ℹ️ INFRA_SUPORTE (entidade própria) |
| `support_tickets` | YES | — (infra) | ℹ️ INFRA_SUPORTE |
| `tenant_support_notifications` | NO | — (infra) | ℹ️ INFRA_SUPORTE |
| `tenant_timeline_events` | NO | `TenantTimelineEvent` | ℹ️ INFRA_SUPORTE (entidade própria, `@Column` direto) |
| `turnos_funcionario` | NO | `TurnoFuncionario` | ✅ ALINHADO H7 |

**Total ALINHADO:** 20 entidades de negócio  
**Total EXCECAO_DESIGN:** 2 (`Cliente`, `Funcionario`)  
**Total INFRA_SUPORTE:** 13 (não multi-tenant de negócio)

---

## 3. Overrides `declare tenantId` confirmados (grep)

Confirmados por `grep -r "declare tenantId"` — 20 arquivos:

H2: `Comanda`, `Pedido`  
H4: `Ambiente`, `Mesa`, `Produto`  
H6: `ItemPedido`, `Avaliacao`, `AberturaCaixa`, `FechamentoCaixa`, `MovimentacaoCaixa`, `Sangria`, `RetiradaItem`  
H7: `Evento`, `PaginaEvento`, `PontoEntrega`, `TurnoFuncionario`, `Empresa`  
H8: `Medalha`, `MedalhaGarcom`, `ComandaAgregado`

---

## 4. Tabelas auxiliares auditadas H8

| Tabela | Existe? | tenant_id? | NOT NULL? | Entidade | Veredito |
|---|---|---|---|---|---|
| `medalhas` | ✅ | ✅ | NO → NOT NULL | `Medalha` extends `TenantAwareEntity` | ✅ override aplicado |
| `medalhas_garcons` | ✅ | ✅ | NO → NOT NULL | `MedalhaGarcom` extends `TenantAwareEntity` | ✅ override aplicado |
| `comanda_agregados` | ✅ | ✅ | NO → NOT NULL | `ComandaAgregado` extends `TenantAwareEntity` | ✅ override aplicado |
| `tenant_timeline_events` | ✅ | ✅ | NOT NULL | `TenantTimelineEvent` — `@Column` direto (não herda) | ✅ já correto |
| `support_attachments` | ✅ | ✅ | NOT NULL | `SupportAttachment` — entidade própria | ℹ️ infra |
| `incident_affected_tenants` | ✅ | ✅ | NOT NULL | `IncidentAffectedTenant` — entidade própria | ℹ️ infra |
| `super_admin_notifications` | ✅ | ✅ | YES | — | ℹ️ infra super-admin, nullable por design |
| `cookie_preferences` | ✅ | ✅ | YES | — | ℹ️ infra, nullable por design |
| `legal_acceptances` | ✅ | ✅ | YES | — | ℹ️ infra |

---

## 5. Funcionário — proteção para não-SUPER_ADMIN

**Análise do `FuncionarioService.create()`:**

```typescript
if ((createFuncionarioDto as any).cargo === Cargo.SUPER_ADMIN) {
  throw new ForbiddenException('Não é permitido criar usuários com cargo SUPER_ADMIN.');
}
```

- Criação de `SUPER_ADMIN` via API: **bloqueada por `ForbiddenException`**
- Criação de funcionários comuns: `BaseTenantRepository.create()` injeta `tenantId` automaticamente
- `onModuleInit()` usa `DEFAULT_TENANT_ID` explícito ao criar admin de seed
- `registroPrimeiroAcesso()`: tenant é injetado automaticamente pelo contexto do request

**Casos de teste H8 adicionados:**
- `create()` bloqueia SUPER_ADMIN → `ForbiddenException` ✅
- `create()` chama `funcionarioRepository.create` para GARCOM → tenant via `BaseTenantRepository` ✅
- `create()` rejeita string literal `'SUPER_ADMIN'` → `ForbiddenException` ✅
- `onModuleInit()` usa `tenantId` do `DEFAULT_TENANT_ID` explicitamente ✅

---

## 6. Zero órfãos operacionais — confirmado

```
pedidos             | 0
comandas            | 0
produtos            | 0
mesas               | 0
ambientes           | 0
clientes            | 0
itens_pedido        | 0
avaliacoes          | 0
pontos_entrega      | 0
eventos             | 0
paginas_evento      | 0
turnos_funcionario  | 0
empresas            | 0
func_nao_superadmin | 0
```

Todos zerados. `func_nao_superadmin` confirma que o único funcionário sem `tenant_id` é o SUPER_ADMIN global — por design.

---

## 7. O que NÃO foi feito

- ✅ `TenantAwareEntity` não alterado
- ✅ `Cliente` não alterado (exceção ADR)
- ✅ `Funcionario.entity.ts` não alterado (nullable para SUPER_ADMIN por design)
- ✅ Nenhuma migration criada
- ✅ Nenhum `ALTER` executado
- ✅ Nenhum `UPDATE` ou `DELETE` executado
- ✅ Frontend não alterado
- ✅ Auth não alterado
- ✅ RLS strict não ativado

---

## 8. Validações

| Check | Resultado |
|---|---|
| `tsc --noEmit` | ✅ 0 erros |
| `jest --no-coverage` | ✅ **1004/1004** (60 suites) |
| `tenant:unsafe-check` | ✅ PASS |
| `npm audit --audit-level=critical` | ✅ 0 vulnerabilidades |
| `GET /health` (produção) | ✅ `{"status":"ok"}` |

---

## 9. Regra para novos módulos (H8 → padrão futuro)

Toda nova entidade de negócio tenant-scoped deve:

1. Possuir `tenant_id NOT NULL` no banco (constraint na migration)
2. Declarar override TypeORM `nullable: false` na entidade:
   ```typescript
   @Column({ type: 'uuid', name: 'tenant_id', nullable: false })
   declare tenantId: string;
   ```
3. Ter teste garantindo que `repository.create` é chamado (tenant injetado automaticamente)
4. Ter rotas públicas com filtro explícito por `tenantId` ou retorno vazio seguro
5. Ser registrada em `docs/database/orphan-tenant-audit.md`

---

## 10. Estado final — Onda H concluída

**20 entidades de negócio** com `tenant_id NOT NULL` no banco, todas com override TypeORM `nullable: false`.  
**2 exceções de design** documentadas: `Cliente` (ADR global por CPF), `Funcionario` (SUPER_ADMIN).  
**Nenhum órfão operacional** em produção.  
**1004 testes** passando. `tsc` limpo. `tenant:unsafe-check` PASS.
