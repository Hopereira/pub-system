# Relatório de Sessão — Fases F1/F2/F3: Auditoria e Limpeza da VM Oracle

**Data:** 2026-05-24  
**Tipo:** Operação em produção — somente leitura (F1/F2) + limpeza controlada (F3)  
**VM:** Oracle Cloud — `ubuntu@134.65.248.235`  
**Resultado:** ✅ Concluído com sucesso

---

## F1 — Auditoria Completa (somente leitura)

### Achados principais

| Área | Resultado |
|---|---|
| Disco | 39G / 145G usados (27%) — saudável |
| RAM | 957 MB total, 582 MB usados, **424 MB swap** — pressão leve |
| CPU | Load 0.88 — saudável |
| Uptime | 164 dias |
| Backend | `pub-backend` healthy, respondendo `/health` |
| Banco | 31 migrations, última `CreatePaymentConfigsAndHomologationStatus1749100000000` |
| Nginx | No host (não container) — configurado corretamente |
| Backups | Automático diário válido (`backup_2026-05-24.sql` 552 KB) |
| journald | **843 MB** — sem limite configurado |
| Container parado | `sweet_ride` — resíduo de build (exited, falhou) |
| Docker build cache | **2.196 GB** reclaimáveis |
| Imagens não usadas | `pub-system-backend:latest` + imagem sem tag (639 MB) |
| Redis exposto | `0.0.0.0:6379` — sem autenticação |
| Postgres exposto | `0.0.0.0:5432` — acessível externamente |
| Backend exposto | `0.0.0.0:3000` — fora do Nginx |
| PM2 | Daemon ativo, lista vazia — legado sem uso |
| `gcs-credentials.json` | Em `~/pub-system/` — em uso via volume Docker `:ro`, no `.gitignore` |
| Clientes órfãos | **10 clientes com `tenant_id IS NULL`** |
| Backup manual | `backup_pre_fase15.5_.sql` — **98 bytes** — falhou |
| Resíduos no `~/` | ~33 MB de scripts, instaladores e dumps antigos |

---

## F2 — Plano de Limpeza (nenhum comando executado)

### Classificação de riscos

| Risco | Severidade | Plano |
|---|---|---|
| Portas 3000/5432 públicas | 🟡 Média | Fechar na Oracle Security List |
| journald 843 MB | 🟡 Média | Limitar a 200 MB |
| Container parado `sweet_ride` | 🟢 Baixo | `docker rm sweet_ride` |
| Build cache 2.2 GB | 🟢 Baixo | `docker builder prune -f` |
| PM2 legado | 🟡 Média | `pm2 kill` após confirmar que lista está vazia |
| Resíduos no `~/` | 🟢 Baixo | Mover para quarentena |
| `gcs-credentials.json` | 🟡 Média | Mover para `~/.secrets/` em janela dedicada (F3-B) |
| 10 clientes órfãos | 🟢 Baixo | Fase G separada |

---

## F3 — Execução Controlada

### Ações executadas (em ordem)

| Ordem | Ação | Resultado |
|---|---|---|
| 1 | Health inicial | ✅ `/health` OK, `/login` 200, `socket.io` 200 |
| 2 | Confirmar backup automático | ✅ `backup_2026-05-24.sql` 552 KB — válido |
| 3 | Criar backup manual | ✅ `pre-vm-cleanup-20260524-.sql` 551 KB |
| 4 | Remover container `sweet_ride` | ✅ Removido (`ID=0d18fde2f9c2`) |
| 5 | Remover imagem `pub-system-backend:latest` | ✅ Removida + layers deletadas |
| 6 | Remover imagem sem tag `c76af85bb2bb` | ✅ Removida |
| 7 | Volume anônimo `6b0d260...` | ⚠️ **NÃO removido** — identificado como volume de dados do Redis (`/data`) |
| 8 | `docker builder prune -f` | ✅ **2.196 GB recuperados** |
| 9 | `pm2 kill` | ✅ Daemon encerrado — backend Docker intacto |
| 10 | journald limitado a 200 MB | ✅ `SystemMaxUse=200M` + `SystemKeepFree=500M` |
| 11 | Arquivos legados → quarentena | ✅ 14+ arquivos em `~/archive-before-cleanup/2026-05-vm-cleanup/` |
| 12 | Oracle Security List | ✅ Portas 3000, 3001, 5432 fechadas (6379 já estava fechada) |
| 13 | Health final | ✅ Tudo OK |

### Correção de inventário (descoberta na F3)

O volume anônimo `6b0d260...` foi classificado na F2 como "órfão do `sweet_ride`".  
Na F3, ao tentar remover, o Docker informou que estava em uso pelo `pub-redis`.  
`docker inspect pub-redis` confirmou: é o volume `/data` do Redis — **crítico, não remover**.

---

## Comparativo Antes / Depois

| Item | Antes | Depois |
|---|---|---|
| Disco `/dev/sda1` | 39G / 145G (27%) | **35G / 145G (25%)** |
| RAM usada | 582 MB (swap 424 MB) | 605 MB (swap 387 MB) |
| Docker build cache | 2.196 GB | **0 B** |
| Imagens Docker | 6 (1.0 GB) | **4 (829 MB)** |
| Containers | 4 (1 parado) | **3 (todos healthy/running)** |
| journald | 843 MB sem limite | **166 MB com limite 200 MB** |
| PM2 daemon | Ativo (lista vazia) | **Encerrado** |
| Porta 3000 pública | ⚠️ Aberta | 🔒 Fechada |
| Porta 3001 pública | ⚠️ Aberta | 🔒 Fechada |
| Porta 5432 pública | ⚠️ Aberta | 🔒 Fechada |
| Espaço recuperado total | — | **~4 GB** |

---

## Validações finais

| Check | Resultado |
|---|---|
| `https://api.pubsystem.com.br/health` | ✅ `{"status":"ok","database":{"status":"up"}}` |
| `https://www.pubsystem.com.br/login` | ✅ HTTP 200 |
| `https://www.pubsystem.com.br/status` | ✅ HTTP 200 |
| `https://api.pubsystem.com.br/socket.io` polling | ✅ HTTP 200 |
| Dashboard Super Admin | ✅ Carregando — 11 empresas |
| `Test-NetConnection :3000` | ✅ False |
| `Test-NetConnection :5432` | ✅ False |
| `Test-NetConnection :6379` | ✅ False |
| `Test-NetConnection :443` | ✅ True |

---

## Pendências abertas

| Pendência | Fase | Descrição |
|---|---|---|
| `gcs-credentials.json` | F3-B | Em `~/pub-system/` — em uso via `docker-compose.micro.yml` como volume `:ro`. Mover para `~/.secrets/pub-system/` em janela dedicada com update do Compose. |
| 10 clientes `tenant_id IS NULL` | G | Dados históricos. Investigar origem, corrigir com backup e auditoria de impacto. |
| Volume Redis anônimo | Futura | Sem nome (`6b0d260...`). Criar volume nomeado no próximo recreate do container `pub-redis`. |
| `~/resize_disk.sh`, `~/inspect_provisioning.sh` | Futura | Avaliar se são runbooks úteis. |
| `~/patch/` (diretório) | Futura | Inspecionar conteúdo antes de mover. |

---

## Arquivos movidos para quarentena

Local: `~/archive-before-cleanup/2026-05-vm-cleanup/`

| Arquivo | Tamanho | Motivo |
|---|---|---|
| `cloudflared.deb` | 20 MB | Instalador já usado (Dez 2025) |
| `repo.bundle` | 13 MB | Bundle git de migração antigo |
| `backup_final_vm.sql` | 167 KB | Dump de migração (Mar 2026) |
| `backup_neon.dump` | 115 KB | Dump de migração Neon (Mar 2026) |
| `avaliacao.service.patched.js` | 7.6 KB | Patch legado aplicado |
| `public-registration.controller.js` | 9.3 KB | Patch legado aplicado |
| `public-registration.patched.js` | 9.3 KB | Patch legado aplicado |
| `fix_avaliacao.py` | 8.4 KB | Script de patch legado |
| `patch_urllogin.py` / `patch_urllogin2.py` | ~1.5 KB | Scripts de patch legados |
| `patch_cnpj_check.py` | 2.4 KB | Script de patch legado |
| `check_constraint.sh` / `drop_cnpj_unique.sh` | <1 KB | Scripts de patch legados |
| `cd`, `docker`, `git` | 0 bytes | Arquivos fantasma (comandos digitados errado) |

---

## Próximas fases

| Fase | Descrição |
|---|---|
| **F3-B** | Mover `gcs-credentials.json` para `~/.secrets/pub-system/` — atualizar `docker-compose.micro.yml` e recriar container com janela de manutenção |
| **G** | Saneamento dos 10 clientes com `tenant_id IS NULL` |
