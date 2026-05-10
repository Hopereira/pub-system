# Auditoria de Slug — Fase 15

## Endpoints

```
GET  /empresa/slug   — JWT + ADMIN
PATCH /empresa/slug  — JWT + ADMIN
```

## Validações aplicadas (UpdateSlugDto)

| Regra | Implementação | Status |
|-------|---------------|--------|
| String | `@IsString()` | ✅ |
| Mínimo 3 chars | `@MinLength(3)` | ✅ |
| Máximo 100 chars | `@MaxLength(100)` | ✅ |
| Apenas a-z, 0-9, hífen | `@Matches(/^[a-z0-9][a-z0-9-]{1,98}[a-z0-9]$/)` | ✅ |
| Não começa/termina com hífen | Regex acima (exige a-z/0-9 no início e fim) | ✅ |
| Lowercase normalizado | `dto.slug.toLowerCase().trim()` no service | ✅ |
| Unicidade no DB | Constraint `UNIQUE` na coluna + catch 23505 | ✅ |

## Regex — edge cases testados

| Input | Resultado esperado | Análise |
|-------|-------------------|---------|
| `abc` | ✅ Aceito | 3 chars: `a` + `b` + `c` |
| `ab` | ❌ Rejeitado | `{1,98}` requer mínimo 1 char no meio = mínimo 3 |
| `a-b` | ✅ Aceito | Hífen no meio permitido |
| `-abc` | ❌ Rejeitado | Começa com hífen, não casa `[a-z0-9]` no início |
| `abc-` | ❌ Rejeitado | Termina com hífen |
| `ABC` | ❌ Rejeitado | Uppercase, não casa `[a-z]` |
| `café` | ❌ Rejeitado | Caractere com acento fora de `[a-z0-9-]` |
| `bar do ze` | ❌ Rejeitado | Espaço não é `[a-z0-9-]` |
| String 101 chars | ❌ Rejeitado | `@MaxLength(100)` |
| `<script>` | ❌ Rejeitado | Caracteres especiais fora da regex |

## Slugs reservados bloqueados

```
admin, api, www, super-admin, dashboard, login, auth,
health, app, mail, smtp, ftp, dev, stage, staging, test, demo
```

Verificação acontece no `EmpresaService.updateSlug()` **após** normalização com `.toLowerCase().trim()`.

### Slugs não cobertos — análise de risco

| Slug | Risco | Severidade |
|------|-------|-----------|
| `websocket` | Rota interna de WebSocket | Baixo — não é rota HTTP pública |
| `socket.io` | Rota interna | Baixo — contém `.`, regex rejeita |
| `static` | Pasta de assets | Baixo — não há conflito atual |
| `assets` | Pasta de assets | Baixo |
| `favicon` | Arquivo do browser | Baixo |
| `metrics` | Endpoint interno | Baixo — path `/metrics`, não subdomínio |

**Recomendação**: Adicionar `'socket', 'static', 'assets', 'metrics', 'ready', 'live'` à lista futuramente.

## Unicidade e concorrência

### Race condition de slug
**Cenário**: Dois tenants diferentes tentam definir o mesmo slug simultaneamente.
- Ambos passam na validação `RESERVED_SLUGS` e na verificação
- Um deles executa `save()` primeiro — sucesso
- O segundo captura `error.code === '23505'` (PostgreSQL unique violation) → `ConflictException` 409

**Avaliação**: Tratado corretamente pelo constraint do banco. ✅

## Impacto de alteração de slug

### O que muda ao alterar o slug

1. `empresa.slug` no banco de dados
2. `publicUrl` retornada = `https://{novo-slug}.pubsystem.com.br`

### O que NÃO muda automaticamente

- Cookies existentes (a autenticação usa JWT, não subdomínio)
- Links compartilhados com slug antigo (ficam quebrados)
- Cache CDN — se houver cache de subdomínio, pode demorar a propagar

### Proteção no frontend

A página `/dashboard/admin/configuracoes/slug` implementa **double-confirm**: o usuário precisa clicar o botão duas vezes para confirmar a alteração, com alerta visual explícito de impacto.

## Route ordering — bug encontrado e corrigido

**Problema**: `PATCH /empresa/slug` estava declarado APÓS `PATCH /empresa/:id` no controller.

**Risco**: Em Express (usado pelo NestJS), rotas dinâmicas registradas antes de rotas estáticas do mesmo método HTTP capturam a requisição primeiro. Mesmo que NestJS faça re-ordenação interna, declarar estáticos após dinâmicos é ambíguo e proibido em boas práticas.

**Correção aplicada**: `@Get('slug')` e `@Patch('slug')` movidos para ANTES de `@Patch(':id')` no `EmpresaController`.

**Status**: ✅ Corrigido na auditoria
