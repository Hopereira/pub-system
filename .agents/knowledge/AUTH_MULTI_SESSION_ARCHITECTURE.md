# Auth Multi-Session Architecture

Fato consolidado em 2026-08-10.

## Regra

O PubSystem preserva isolamento por aba usando:

```text
sessionStorage['access_token']
```

O frontend deve enviar:

```text
Authorization: Bearer <access_token>
```

O refresh token httpOnly e compartilhado entre abas e nao deve restaurar automaticamente uma aba vazia como outro usuario.

## Evidencia de codigo

Em `origin/main`:

- `frontend/src/context/AuthContext.tsx` restaura sessao pelo `sessionStorage` da aba e nao chama refresh automaticamente quando nao ha token isolado.
- `frontend/src/services/api.ts` prioriza Bearer do `sessionStorage` e bloqueia refresh global quando a aba nao possui token proprio.

## Regra operacional

Nao alterar esse modelo sem playbook `.agents/playbooks/auth/MULTI_SESSION_REGRESSION.md`.
