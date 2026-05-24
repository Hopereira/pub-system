> ⚠️ **Documento histórico — arquivado em 2026-05-24.**  
> Endpoint de diagnóstico desabilitado por feature flag. Preservado para rastreabilidade.

# Endpoint de Diagnóstico — GET /auth/debug-login

## Status

**Desabilitado por padrão** — protegido por feature flag `AUTH_DEBUG_LOGIN_ENABLED`.

## Contexto

Endpoint criado para diagnosticar timeouts no login em produção (Cloudflare + Nginx + PostgreSQL). Executa 3 passos e retorna tempos de latência por etapa, sem necessidade de autenticação.

### Por que é um risco

- **Sem autenticação** — qualquer pessoa pode chamar `GET /auth/debug-login`.
- **Revela informações internas** — expõe se um super admin com email específico existe, resultado de queries ao banco, e latências de cada subsistema.
- **Superfície de ataque** — pode ser usado para timing attacks ou enumeração de usuários.

## Comportamento por configuração

| `AUTH_DEBUG_LOGIN_ENABLED` | Resultado da chamada |
|----------------------------|----------------------|
| não definida (padrão)      | `404 Not Found`      |
| `false`                    | `404 Not Found`      |
| `true`                     | Executa e retorna diagnóstico |

## Como habilitar (somente desenvolvimento/diagnóstico)

```bash
# .env (NUNCA em produção de forma permanente)
AUTH_DEBUG_LOGIN_ENABLED=true
```

Reiniciar o backend após a mudança. **Desabilitar imediatamente após o diagnóstico.**

## Plano de remoção

O endpoint `GET /auth/debug-login` deve ser removido completamente na próxima janela de manutenção em que o timeout não for mais um risco ativo. A feature flag é uma mitigação de curto prazo.

**Tarefa de remoção:** Excluir o método `debugLogin()` do `auth.controller.ts` e remover `AUTH_DEBUG_LOGIN_ENABLED` do `.env.example`.

## Arquivos afetados

| Arquivo | Alteração |
|---------|-----------|
| `backend/src/auth/auth.controller.ts` | Guard adicionado — retorna `NotFoundException` quando flag está off |
| `backend/.env.example` | Variável `AUTH_DEBUG_LOGIN_ENABLED` documentada (comentada por padrão) |

## Histórico

| Data | Ação |
|------|------|
| 2026-05-09 | Feature flag adicionada — endpoint protegido por `AUTH_DEBUG_LOGIN_ENABLED=false` |
