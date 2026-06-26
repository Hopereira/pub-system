# Relatório Gate Final Backup RC1 — GO / NO-GO

**Data:** 2026-06-26  
**Categoria:** [P0] [RELEASE GATE] [BACKUP] [PRODUÇÃO] [SEM NOVAS FEATURES]  
**Resultado:** NO-GO

---

## Objetivo

Responder se o módulo de Backup voltou a funcionar ponta a ponta após a correção mínima de infraestrutura da Sprint 3.8.3.

---

## Infraestrutura

**Resultado:** FAIL

Evidências:

- `curl https://api.pubsystem.com.br/health` respondeu `HTTP/1.1 200 OK`.
- Body retornado:

```json
{"status":"ok","info":{"database":{"status":"up"}},"error":{},"details":{"database":{"status":"up"}}}
```

Falha de comprovação:

- `docker ps` local não pôde ser validado porque o Docker daemon local não está disponível:

```text
failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine
```

Sem acesso SSH/VM neste gate, não foi possível confirmar `backend UP`, `frontend UP`, `postgres UP` e `redis UP` por `docker ps` em produção.

---

## Autenticação Super Admin

**Resultado:** PASS

Evidências:

- Credenciais reais não estão no repositório, conforme `docs/operacao/acessos.md`.
- Tentativa inicial com credencial padrão documentada `admin@admin.com / admin123` retornou:

```text
HTTP/1.1 401 Unauthorized
Credenciais inválidas. Verifique seu email e senha.
```

- Credencial informada posteriormente pelo operador (`superadmin@pubsystem.com.br`) autenticou pelo BFF:

```text
POST https://www.pubsystem.com.br/api/auth/login
HTTP/1.1 201 Created
user.cargo = SUPER_ADMIN
```

Tokens/cookies não foram registrados neste relatório.

---

## Teste funcional

Todos os testes abaixo foram executados via BFF:

```text
https://www.pubsystem.com.br/api/proxy/...
```

| Etapa | Resultado | Evidência |
|---|---|---|
| Create | PASS com ressalva | `POST /super-admin/backups/create` sem `Content-Type` retornou `201` em `7819ms` |
| Scan | PASS | `POST /super-admin/backups/scan` retornou `201` em `2129ms` |
| Validate | PASS | `POST /super-admin/backups/records/:id/validate` retornou `201` em `279ms`, `integrityStatus=valid` |
| Records | PASS | `GET /super-admin/backups/records?limit=20` retornou `200`; registro criado encontrado |
| Events | PASS | `GET /super-admin/backups/events?limit=20` retornou `200`; evento relacionado encontrado |
| Restore Test | PASS | `POST /super-admin/backups/restore-test/run` retornou `201` em `5261ms`, `status=passed` |

Backup criado:

```text
backup_pubsystem_2026-06-26T17-04-22-567Z.sql.gz
size=202947 bytes
recordId=24ab9c93-791b-4425-8cef-f487b37c481c
recordStatus=ok
```

Ressalva crítica:

- `POST /api/proxy/super-admin/backups/create` com `Content-Type: application/json` e corpo vazio retornou:

```json
{"statusCode":500,"message":"Proxy error: Unexpected end of JSON input","timeout":false}
```

Essa variante ainda produz `Proxy error`, embora o POST sem `Content-Type` tenha criado o backup com sucesso.

---

## Console

**Resultado:** FAIL

Não foi possível abrir sessão autenticada no painel com DevTools a partir deste ambiente. As chamadas BFF automatizadas não retornaram `Proxy error`, `fetch failed`, `AbortError` ou `ECONNRESET`, exceto a variante de POST JSON vazio descrita acima.

Itens não comprovados:

- ausência de `Proxy error`;
- ausência de `fetch failed`;
- ausência de `500`;
- ausência de `AbortError`;
- ausência de `ECONNRESET`.

---

## Backend logs

**Resultado:** FAIL

Não foi possível coletar logs do backend de produção sem acesso à VM/Docker remoto.

Itens não comprovados:

- ausência de `Unhandled Exception`;
- ausência de `OOMKilled`;
- ausência de `ETIMEDOUT`;
- ausência de `ECONNRESET`;
- ausência de `AbortError`;
- ausência de `Fatal`.

---

## Arquivo físico

**Resultado:** FAIL

Foi possível criar backup pelo endpoint, mas não foi possível inspecionar fisicamente `/backups` na VM sem acesso SSH/Docker remoto.

| Campo | Valor |
|---|---|
| Nome | `backup_pubsystem_2026-06-26T17-04-22-567Z.sql.gz` |
| Tamanho | `202947` bytes via resposta do endpoint |
| Data | `2026-06-26`, inferida pelo nome e execução |

Status físico em `/backups`: não comprovado por `ls`/Docker/SSH.

---

## Persistência

**Resultado:** PASS

Comprovado via API/BFF:

- registro criado em `backup_records`;
- evento criado em `backup_validation_events`;
- status final `ok`;
- último backup no status final igual ao backup recém-criado.

---

## Tempos

| Operação | Tempo |
|---|---:|
| Create | 7819ms |
| Scan | 2129ms |
| Validate | 279ms |
| Restore Test | 5261ms |

Nenhuma das operações medidas excedeu timeout.

---

## Valores agregados

Comprovados via API/BFF:

- Histórico;
- Eventos;
- Scan;
- Validate;
- Restore Test;
- Retenção;
- Auditoria;
- Painel;
- Segurança Super Admin.

Evidências adicionais:

- Retenção preview: `POST /super-admin/backups/cleanup/preview` retornou `201` em `319ms`, `quantidade=0`, sem erro.
- Auditoria: `GET /super-admin/audit-logs?limit=10` retornou `200` em `209ms`, com itens.
- Segurança Super Admin: login autenticado com `cargo=SUPER_ADMIN`; endpoints protegidos aceitaram a sessão.
- Painel: não comprovado visualmente por browser/DevTools; comprovado parcialmente pela camada BFF usada pelo painel.

---

## Resultado obrigatório

| Item | Resultado |
|---|---|
| Infraestrutura | FAIL |
| Create | PASS com ressalva |
| Scan | PASS |
| Validate | PASS |
| Records | PASS |
| Events | PASS |
| Restore Test | PASS |
| Arquivo criado | SIM via endpoint / NÃO comprovado fisicamente em `/backups` |
| Registro criado | SIM |
| Evento criado | SIM |
| Console limpo | NÃO |
| Logs limpos | NÃO |

---

## Decisão Final

```text
NO-GO
```

---

## Motivo do NO-GO

O health público está saudável e o fluxo funcional principal via BFF passou: create, scan, validate, records, events, restore test, retenção preview e auditoria.

Mesmo assim, o critério de sucesso exige comprovar também:

1. `docker ps`/estado dos containers.
2. Console DevTools limpo no browser.
3. Logs backend limpos.
4. Arquivo físico presente em `/backups` por inspeção direta.
5. Ausência total de `Proxy error`.

Essas evidências não foram obtidas a partir deste ambiente. Além disso, uma variante de POST sem body com `Content-Type: application/json` ainda retorna `Proxy error: Unexpected end of JSON input`.

Pelo critério definido, ausência de comprovação completa e presença de uma variante `Proxy error` equivalem a NO-GO. Nenhum commit, push ou deploy deve ser autorizado por este gate.
