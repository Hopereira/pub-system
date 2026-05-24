# Relatório — Fase A Repository Hygiene e Debug Auth

**Data:** 2026-05-24  
**Fase:** A — Segurança imediata (auditoria Go-to-Market)

---

## Objetivo

Remover exposição de debug auth (`GET /auth/debug-login`, métodos `debugFindSuperAdmin`,
`debugDbCount`) e artefatos sensíveis versionados no repositório, sem alterar nenhum
fluxo funcional do sistema.

---

## Arquivos alterados

| Arquivo | Tipo de mudança | Justificativa |
|---------|----------------|---------------|
| `backend/src/auth/auth.controller.ts` | Remoção de endpoint e import | `GET /auth/debug-login` removido; `NotFoundException` removido (não mais usado) |
| `backend/src/auth/auth.service.ts` | Remoção de métodos | `debugFindSuperAdmin` e `debugDbCount` removidos completamente |
| `.gitignore` | Adição de regras | `backend/public/`, `backend/logs/`, `backend/logs*`, `backend/backups/` adicionados explicitamente |
| `docs/current/SEGURANCA.md` | Adição de seção | Documentada remoção do debug auth |
| `docs/current/TROUBLESHOOTING.md` | Adição de seção | Guia de diagnóstico de login sem debug endpoint |
| `docs/security/repository-hygiene-and-debug-removal.md` | Criação | Documento de segurança da Fase A |

---

## Artefatos removidos do versionamento

Usando `git rm --cached` (arquivos locais preservados no disco):

| Conjunto | Arquivos |
|----------|---------|
| `backend/public/` | 17 imagens de upload (PNG, JPG, JPEG) |
| `backend/backups/` | 2 arquivos SQL de backup de banco |
| `backend/logs#*.json` | 2 arquivos de audit log do npm |

**Total:** 21 arquivos removidos do índice Git.

---

## O que não foi alterado

- Fluxo de login (`POST /auth/login`)
- Refresh token (`POST /auth/refresh`)
- Multi-aba (`sessionStorage['access_token']`)
- JWT strategy e guards
- Banco de dados e migrations
- Frontend
- WebSocket, pagamentos, suporte, leads

---

## Validações

| Teste | Resultado |
|-------|-----------|
| `grep -R "debug-login" backend/src` | ✅ 0 ocorrências |
| `grep -R "debugFindSuperAdmin\|debugDbCount" backend/src` | ✅ 0 ocorrências |
| `git ls-files backend/public/ backend/backups/` | ✅ 0 arquivos |
| `git ls-files` filtrando `audit.json` | ✅ 0 arquivos |
| `npx tsc --noEmit` | ✅ PASS |
| `npx jest --no-coverage` | ✅ PASS |

---

## Riscos residuais

- Arquivos em `backend/public/` e `backend/backups/` continuam como `untracked` no disco da VM
  Oracle após o pull — não expostos no GitHub, mas existem fisicamente.
- Limpeza física da VM deve ser feita em auditoria separada, após confirmar que uploads
  em produção são 100% via Google Cloud Storage.

---

## Próxima fase

**Fase B — Flags perigosas e boot seguro:**
1. `SUPER_ADMIN_HARD_DELETE_ENABLED` default `false` em todos os ambientes
2. `PUBLIC_COMANDA_TOKEN_SECRET` obrigatório em produção (falha de boot se ausente)
3. Verificar validação em `app.module.ts`, `config validation` ou `main.ts`
4. `.env.example` sem senhas fracas reais
5. Atualizar `docs/current/ENV_VARS.md`
6. Criar relatório da fase
