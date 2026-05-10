# Auditoria de Exportação/Backup — Fase 15

## Endpoint

```
GET /tenant/me/export?type=empresa|cardapio|operacional|all
JWT + ADMIN | tenantId do JWT | guard null-check
```

## Dados exportados — verificação campo a campo

### `empresa`
| Campo | Exportado | Risco |
|-------|-----------|-------|
| id | ✅ | Nenhum |
| nomeFantasia | ✅ | Nenhum |
| razaoSocial | ✅ | Nenhum |
| cnpj | ✅ | Dado sensível — documento público, aceitável |
| endereco | ✅ | Dado da empresa, não de pessoa física |
| telefone | ✅ | Dado da empresa |
| slug | ✅ | Informação pública |
| ativo | ✅ | Nenhum |
| **tenant.senha** | ❌ Não existe nesta entidade | — |
| **tenantId** | ❌ Não exportado explicitamente | — |

### `cardapio.produtos`
| Campo | Exportado | Risco |
|-------|-----------|-------|
| id, nome, descricao, preco, categoria, urlImagem, ativo | ✅ | Nenhum |
| ambienteId | `null` (relação não carregada) | Limitação de V1 — documentada |
| **senha/token** | ❌ Entidade não possui | — |

### `cardapio.ambientes`
| Campo | Exportado | Risco |
|-------|-----------|-------|
| id, nome, tipo, isPontoDeRetirada | ✅ | Nenhum |

### `operacional.funcionarios`
| Campo | Exportado | Risco |
|-------|-----------|-------|
| id | ✅ | Nenhum |
| nome | ✅ | Nenhum |
| email | ✅ | PII leve — aceitável para backup do próprio tenant |
| cargo | ✅ | Nenhum |
| status | ✅ | Nenhum |
| **senha/hash** | ❌ Não exportado | ✅ SEGURO |
| **CPF** | ❌ Entidade Funcionario não possui campo CPF | ✅ SEGURO |
| telefone, endereco | ❌ Campos não exportados (não incluídos no map) | ✅ |

### `operacional.mesas`
| Campo | Exportado | Risco |
|-------|-----------|-------|
| id, numero, status, ambienteId | ✅ | Nenhum |

### `operacional.eventos`
| Campo | Exportado | Risco |
|-------|-----------|-------|
| id, titulo, descricao, dataEvento, valor, urlImagem, ativo | ✅ | Nenhum |

### `operacional.paginasEvento`
| Campo | Exportado | Risco |
|-------|-----------|-------|
| id, titulo, urlImagem, ativa, corPrimaria | ✅ | Nenhum |

## Dados NUNCA exportados (confirmado)

| Item | Status |
|------|--------|
| Senhas/hashes | ❌ Não existe no map de exportação |
| Refresh tokens | ❌ Não exportado |
| JWT secrets | ❌ Não existe nas entidades exportadas |
| Comandas/pedidos | ❌ Não incluído nesta fase (intencionalmente) |
| Pagamentos | ❌ Não incluído |
| Dados de outros tenants | ❌ `where: { tenantId }` em todas as queries |

## Isolamento por tenant

Todas as queries usam `{ where: { tenantId } as any }`. O `tenantId` é extraído exclusivamente do JWT. Não aceita `tenantId` de body/query/header. ✅

## Riscos de performance

### Exportação sem paginação
Todas as entidades são carregadas em memória com `.find()` sem `take/skip`. Para tenants com volume elevado:

| Entidade | Risco |
|----------|-------|
| Produtos | Médio — cardápios podem ter centenas de itens |
| Funcionários | Baixo — tipicamente < 50 |
| Eventos | Baixo — tipicamente < 100 |
| Mesas | Baixo — tipicamente < 100 |

**Mitigação atual**: Throttle global de 1000 req/min bloqueia abuse. Export em paralelo (`Promise.all`) reduz latência total.

**Recomendação futura**: Limitar export com paginação interna ou adicionar throttle específico de `@Throttle(5, 60)` (5 exportações por minuto).

### Exportação simultânea (DoS potencial)
Um tenant malicioso poderia fazer N requisições simultâneas de export `type=all`, sobrecarregando DB e memória.

**Mitigação atual**: Rate limit global (CustomThrottlerGuard). **Aceitável para V1.**

## Auditoria registrada

Cada exportação gera `AuditLog` com:
- `action: EXPORT`
- `entityName: TenantExport`
- `tenantId`
- `description: "Exportação de dados: tipo={type}"`

O audit log usa `.catch(() => {})` — nunca bloqueia exportação por falha de auditoria. ✅
