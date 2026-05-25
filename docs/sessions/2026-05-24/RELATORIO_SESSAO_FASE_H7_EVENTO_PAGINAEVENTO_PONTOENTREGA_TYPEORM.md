# Relatório de Sessão — Fase H7: Alinhamento TypeORM para Evento, PaginaEvento, PontoEntrega, TurnoFuncionario, Empresa

**Data:** 2026-05-24  
**Tipo:** Auditoria + Alinhamento TypeORM + testes + segurança de rotas públicas  
**Resultado:** ✅ 5 entidades alinhadas, 18 testes novos, 1000/1000 passando

---

## 1. Mapeamento completo do banco

Total de tabelas no schema `public`: **49**

Tabelas com `tenant_id`:

| Tabela | is_nullable | Alinhado? |
|---|---|---|
| `comandas` | NO | ✅ H2 |
| `pedidos` | NO | ✅ H2 |
| `ambientes` | NO | ✅ H4 |
| `mesas` | NO | ✅ H4 |
| `produtos` | NO | ✅ H4 |
| `itens_pedido` | NO | ✅ H6 |
| `avaliacoes` | NO | ✅ H6 |
| `aberturas_caixa` | NO | ✅ H6 |
| `fechamentos_caixa` | NO | ✅ H6 |
| `movimentacoes_caixa` | NO | ✅ H6 |
| `sangrias` | NO | ✅ H6 |
| `retiradas_itens` | NO | ✅ H6 |
| `eventos` | NO | ✅ **H7** |
| `paginas_evento` | NO | ✅ **H7** |
| `pontos_entrega` | NO | ✅ **H7** |
| `turnos_funcionario` | NO | ✅ **H7** |
| `empresas` | NO | ✅ **H7** |
| `funcionarios` | YES | ⚠️ exceção SUPER_ADMIN — ver seção 3 |
| `audit_logs` | YES | ℹ️ infra/suporte — não multi-tenant |
| `commercial_leads` | YES | ℹ️ infra/suporte |
| `support_tickets` | YES | ℹ️ infra/suporte |

Tabelas **sem** `tenant_id` (infra, sem escopo de tenant):
`backup_records`, `backup_validation_events`, `incident_events`, `incidents`, `legal_documents`, `migrations`, `password_resets`, `payment_configs`, `payment_transactions`, `plans`, `subscriptions`, `support_ticket_comments`, `support_ticket_events`, `tenants`

---

## 2. Diagnóstico e alinhamento das entidades H7

| Entidade | Tabela | Banco | TypeORM antes | TypeORM depois | Ação |
|---|---|---|---|---|---|
| `Evento` | `eventos` | NOT NULL | herdado (nullable: true) | `nullable: false` | ✅ override |
| `PaginaEvento` | `paginas_evento` | NOT NULL | herdado (nullable: true) | `nullable: false` | ✅ override |
| `PontoEntrega` | `pontos_entrega` | NOT NULL | herdado (nullable: true) | `nullable: false` | ✅ override |
| `TurnoFuncionario` | `turnos_funcionario` | NOT NULL | herdado (nullable: true) | `nullable: false` | ✅ override |
| `Empresa` | `empresas` | NOT NULL | herdado (nullable: true) | `nullable: false` | ✅ override |

**Padrão aplicado em todos:**
```typescript
@Column({ type: 'uuid', name: 'tenant_id', nullable: false })
declare tenantId: string;
```

---

## 3. Exceções de design confirmadas

### `Funcionario` (tabela `funcionarios`) — nullable:YES no banco

- **24 registros total**, **1 com `tenant_id IS NULL`**
- O órfão é: cargo `SUPER_ADMIN`, status `ATIVO`
- **Decisão:** SUPER_ADMIN é um usuário global do sistema, não pertence a nenhum tenant. `nullable: true` no banco é correto por design.
- **Ação:** nenhuma. `Funcionario` não recebe override `nullable: false` (seria incompatível com a criação do SUPER_ADMIN).
- Análogo à decisão já documentada para `Cliente`.

### Tabelas de infra/suporte

`audit_logs`, `commercial_leads`, `support_tickets` — `tenant_id` é `nullable:YES`. São tabelas de suporte operacional, não dados de negócio multi-tenant primários. Não são alinhadas.

---

## 4. Auditoria de rotas públicas H7

### `GET /eventos/publicos` e `GET /eventos/publicos/:id`
- `EventoService.findAllPublic()`: resolve `tenantId` do `request.tenant.id` → `rawRepository.find({ where: { tenantId, ativo: true } })`
- `EventoService.findOne()` via rota pública: `rawRepository.findOne({ where: { id, tenantId } })`
- `EventoService.findPublicOne()` (QR Code): `rawRepository.findOne({ where: { id } })` — UUID globalmente único, seguro por design.
- **Resultado: ✅ SEGURO**

### `GET /paginas-evento/ativa/publica` e `GET /paginas-evento/:id/public`
- `PaginaEventoService.findAtiva()`: usa `BaseTenantRepository.findOne({ where: { ativa: true } })` — filtro automático de tenant aplicado.
- `PaginaEventoService.findOnePublic()`: `rawRepository.findOne({ where: { id } })` — UUID globalmente único, seguro por design.
- **Resultado: ✅ SEGURO**

### `GET /pontos-entrega/publicos/ativos`
- `PontoEntregaService.findAllAtivos()`: resolve `tenantId` do `request.tenant.id` ou header `x-tenant-id` (slug ou UUID) → `rawRepository.find({ where: { tenantId, ativo: true } })`
- Sem `tenantId`: retorna `[]` — confirmado por teste.
- **Resultado: ✅ SEGURO**

---

## 5. Testes adicionados

| Spec | Testes H7 | Objetivo |
|---|---|---|
| `evento.service.spec.ts` | 4 | create() via BaseTenantRepository; findAllPublic() filtra por tenant; sem tenant retorna []; findOne() inclui tenantId no where |
| `ponto-entrega.service.spec.ts` | 3 | create() via BaseTenantRepository; findAllAtivos() filtra por tenantId e ativo; sem tenant retorna [] |
| `pagina-evento.service.spec.ts` | **novo spec** — 11 testes (3 H7) | create(), findAll() filtra por tenant, findAtiva() via BaseTenantRepository, findOnePublic() por UUID, sem tenant retorna [] |

**Total H7: 18 novos testes**

---

## 6. O que NÃO foi feito

- ✅ `TenantAwareEntity` não alterado
- ✅ `Cliente` não alterado
- ✅ `Funcionario.entity.ts` não alterado (exceção SUPER_ADMIN)
- ✅ Nenhuma migration criada
- ✅ Nenhum `ALTER` executado
- ✅ Nenhum `UPDATE` ou `DELETE` executado
- ✅ Frontend não alterado
- ✅ Auth não alterado

---

## 7. Validações

| Check | Resultado |
|---|---|
| `tsc --noEmit` | ✅ 0 erros |
| `jest --no-coverage` | ✅ 1000/1000 (60 suites) |
| `tenant:unsafe-check` | ✅ PASS — 65 regras na allowlist |
| `GET /health` (produção) | ✅ `{"status":"ok"}` |

---

## 8. Estado completo da onda H (pós H7)

| Entidade | Tabela | Banco | TypeORM | Fase |
|---|---|---|---|---|
| `Comanda` | `comandas` | NOT NULL | ✅ nullable:false | H2 |
| `Pedido` | `pedidos` | NOT NULL | ✅ nullable:false | H2 |
| `Ambiente` | `ambientes` | NOT NULL | ✅ nullable:false | H4 |
| `Mesa` | `mesas` | NOT NULL | ✅ nullable:false | H4 |
| `Produto` | `produtos` | NOT NULL | ✅ nullable:false | H4 |
| `ItemPedido` | `itens_pedido` | NOT NULL | ✅ nullable:false | H6 |
| `Avaliacao` | `avaliacoes` | NOT NULL | ✅ nullable:false | H6 |
| `AberturaCaixa` | `aberturas_caixa` | NOT NULL | ✅ nullable:false | H6 |
| `FechamentoCaixa` | `fechamentos_caixa` | NOT NULL | ✅ nullable:false | H6 |
| `MovimentacaoCaixa` | `movimentacoes_caixa` | NOT NULL | ✅ nullable:false | H6 |
| `Sangria` | `sangrias` | NOT NULL | ✅ nullable:false | H6 |
| `RetiradaItem` | `retiradas_itens` | NOT NULL | ✅ nullable:false | H6 |
| `Evento` | `eventos` | NOT NULL | ✅ nullable:false | H7 |
| `PaginaEvento` | `paginas_evento` | NOT NULL | ✅ nullable:false | H7 |
| `PontoEntrega` | `pontos_entrega` | NOT NULL | ✅ nullable:false | H7 |
| `TurnoFuncionario` | `turnos_funcionario` | NOT NULL | ✅ nullable:false | H7 |
| `Empresa` | `empresas` | NOT NULL | ✅ nullable:false | H7 |
| `Funcionario` | `funcionarios` | nullable | exceção SUPER_ADMIN | — |
| `Cliente` | `clientes` | nullable | exceção global por CPF | ADR |

**Todas as entidades operacionais de negócio com `NOT NULL` no banco estão alinhadas no TypeORM.**

---

## 9. Próxima fase

**H8 — Revisão final e fechamento da onda H:**
- Confirmar que não existem mais entidades com mismatch
- Auditar `medalhas`, `medalhas_garcons`, `comanda_agregados` (tabelas auxiliares)
- Verificar `Funcionario` — decidir se adiciona proteção de guarda no service para garantir tenantId em criação de não-SUPER_ADMIN
- Atualizar `docs/current/STATUS_GERAL.md` se existir
