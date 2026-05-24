# Repository Hygiene e Remoção de Debug Auth

**Data:** 2026-05-24  
**Fase:** A — Segurança imediata (auditoria Go-to-Market)  
**Status:** Concluído

---

## Objetivo

Remover endpoints e métodos de debug do módulo Auth e impedir versionamento de artefatos
sensíveis gerados em runtime (uploads, backups, logs), reduzindo a superfície de ataque
sem alterar nenhum fluxo funcional do sistema.

---

## O que foi removido

### Código de debug

| Item | Arquivo | Motivo |
|------|---------|--------|
| `GET /auth/debug-login` | `backend/src/auth/auth.controller.ts` | Endpoint público que expunha diagnósticos de banco e tenant mesmo com feature flag — rota compilada em produção |
| `AuthService.debugFindSuperAdmin()` | `backend/src/auth/auth.service.ts` | Método morto após remoção do endpoint; expunha busca direta de super admin |
| `AuthService.debugDbCount()` | `backend/src/auth/auth.service.ts` | Método morto após remoção do endpoint; expunha contagem de usuários |
| `NotFoundException` import | `backend/src/auth/auth.controller.ts` | Import usado exclusivamente pelo endpoint removido |

### Artefatos removidos do versionamento (`git rm --cached`)

| Caminho | Tipo | Quantidade |
|---------|------|-----------|
| `backend/public/*.png`, `*.jpg`, `*.jpeg` | Uploads de imagens de runtime | 17 arquivos |
| `backend/backups/*.sql` | Backups de banco de dados | 2 arquivos |
| `backend/logs#*.json` (npm audit) | Logs de auditoria npm | 2 arquivos |

**Total removido do versionamento:** 21 arquivos

---

## O que foi adicionado ao `.gitignore`

Seção adicionada ao `.gitignore` raiz:

```gitignore
# Runtime artifacts — uploads locais, logs e backups gerados em runtime
backend/public/
backend/logs/
backend/logs*
backend/backups/
```

As regras `*.sql`, `*.sql.gz`, `*.dump`, `*.bak`, `backups/` já existiam.

---

## Importante sobre `git rm --cached`

`git rm --cached` **remove o arquivo do índice do Git** (controle de versão), mas **não apaga o
arquivo do disco local**. Os arquivos continuam presentes fisicamente no diretório de trabalho.

**Implicações para ambientes com clone persistente (Oracle VM):**

- Após `git pull` com este commit, os arquivos em `backend/public/`, `backend/backups/` e
  `backend/logs#*.json` **permanecem como `untracked`** no servidor — não são apagados.
- Se o backend servir `backend/public/` como diretório de upload via volume local, esses
  arquivos continuam existindo e acessíveis até limpeza operacional manual.
- Esta fase remove o **risco de versionamento** (dados sensíveis expostos no repositório GitHub).
- **Limpeza física da VM** (remoção dos arquivos do disco do servidor) deve ser feita em fase
  própria de auditoria da VM, com verificação de que o backend não depende desses arquivos
  locais para servir uploads em produção (o sistema usa Google Cloud Storage como fonte primária).

---

## Impacto em produção

| Área | Impacto |
|------|---------|
| Login normal (`POST /auth/login`) | Nenhum — não alterado |
| Refresh token (`POST /auth/refresh`) | Nenhum — não alterado |
| Multi-aba (`sessionStorage`) | Nenhum — não alterado |
| JWT strategy | Nenhum — não alterado |
| Roles e guards | Nenhum — não alterado |
| Banco de dados | Nenhum — nenhuma migration |
| Migrations | Nenhuma criada ou alterada |
| Frontend | Nenhum — não alterado |
| WebSocket | Nenhum — não alterado |
| Pagamentos | Nenhum — não alterado |

---

## Validações realizadas

| Validação | Resultado |
|-----------|-----------|
| `grep -R "debug-login" backend/src` | 0 ocorrências |
| `grep -R "debugFindSuperAdmin\|debugDbCount" backend/src` | 0 ocorrências |
| `git ls-files backend/public/ backend/backups/` | 0 arquivos versionados |
| `git ls-files` filtrando `audit.json` | 0 arquivos versionados |
| `npx tsc --noEmit` | PASS |
| `npx jest --no-coverage` | PASS |

---

## Riscos residuais

- **Arquivos locais como untracked:** Imagens em `backend/public/` e backups SQL em
  `backend/backups/` permanecem no disco da VM Oracle como arquivos não rastreados.
  Não são expostos via GitHub, mas existem fisicamente no servidor.
- **Limpeza da VM:** Deve ser feita em auditoria separada da VM, após confirmar que
  uploads são servidos 100% via Google Cloud Storage em produção.

---

## Próxima fase

**Fase B — Flags perigosas e boot seguro:**
- `SUPER_ADMIN_HARD_DELETE_ENABLED` default `false` em todos os ambientes
- `PUBLIC_COMANDA_TOKEN_SECRET` obrigatório em produção (falha de boot se ausente)
- `.env.example` sem senhas fracas reais
- Atualização de `docs/current/ENV_VARS.md`
