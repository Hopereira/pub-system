# Relatorio Forense - HTTP 400 em PATCH /pedidos/item/:id/retirar no online

**Data:** 2026-06-27  
**Item observado:** `49d6dab0-0264-4a1f-aa81-53e96c834df0`  
**Ambiente:** `https://api.pubsystem.com.br`  
**Status:** Auditoria parcial bloqueada por ausencia de JWT/SSH/DB de producao.

## Escopo

Auditar sem assumir causa e sem implementar nova correcao funcional antes de obter evidencias do ambiente online.

## Evidencias confirmadas

### 1. Estado online publico

| Endpoint | Resultado |
|---|---|
| `GET /health` | 200, `status: ok`, database `up`. |
| `GET /health/ready` | 200, database/redis/bullmq/rls/smtp `up`. |
| `GET /version` | 404, `Cannot GET /version`. |
| `GET /internal/version` | 404, `Cannot GET /internal/version`. |
| `GET /internal/status` | 401, `Token JWT invalido ou expirado`. |
| `GET /health/metrics` | 401, `Token JWT invalido ou expirado`. |
| `GET /super-admin/operations/deploy-status` | 401, `Token JWT invalido ou expirado`. |
| `GET /super-admin/operations/overview` | 401, `Token JWT invalido ou expirado`. |

Conclusao: o backend online esta saudavel, mas nao ha endpoint publico que confirme commit/hash implantado.

### 2. Versao local auditada

Commit local atual:

```text
e60bd5cb6122ffeb2c7bbf99cd2dae9e2e9a7fd8
```

`git status` mostrava alteracao nao relacionada preexistente:

```text
D docs.zip
```

### 3. Endpoints existentes para deploy status

Existe rota:

```text
GET /super-admin/operations/deploy-status
```

Ela le `deploy/releases.json` via `OperationsService`, mas exige JWT de `SUPER_ADMIN`.

Sem token de super-admin ou SSH, nao foi possivel confirmar:

- `activeCommit`
- `activeColor`
- `deployedAt`
- `previousCommit`

## Codigo local auditado

### `retirarItem`

Arquivo:

```text
backend/src/modulos/pedido/pedido.service.ts
```

Pontos que podem retornar 400 no fluxo de retirada no codigo local atual:

| Linha local | Condicao | Codigo/erro esperado |
|---|---|---|
| 1351 | `item.tenantId !== requestTenantId` | `TENANT_MISMATCH` |
| 1365 | item ja `RETIRADO` por outro garcom | `ITEM_ALREADY_TAKEN` |
| 1374 | `item.status !== PRONTO` | `ITEM_NOT_READY` |
| 1419 | sem turno ativo valido | `NO_ACTIVE_SHIFT` |
| 1503 | `affected = 0` e item recarregado virou `RETIRADO` por outro garcom | `ITEM_ALREADY_TAKEN` |
| 1511 | `affected = 0` e item recarregado nao esta mais `PRONTO` | `ITEM_NOT_READY` |
| 1518 | `affected = 0` e tenant diverge | `TENANT_MISMATCH` |
| 1524 | `affected = 0` sem causa especifica detectada | `STALE_READY_ITEM` |

### `GET /pedidos/prontos`

Arquivo:

```text
backend/src/modulos/pedido/pedido.service.ts
```

No codigo local atual, a listagem filtra:

```text
itemPedido.status = PRONTO
itemPedido.retiradoPorGarcomId IS NULL
itemPedido.tenantId = pedido.tenantId OR itemPedido.tenantId IS NULL
```

Portanto, se o online ainda retorna item `PRONTO` com `retiradoPorGarcomId` preenchido, ou item de tenant divergente, o online provavelmente nao esta executando este codigo local.

### Turno

`/turnos/me/status` local usa:

```text
funcionarioId = userId
ativo = true
checkOut IS NULL
```

`retirarItem` local atual tambem usa:

```text
funcionarioId = executorId
ativo = true
checkOut IS NULL
```

Sem JWT, nao foi possivel comparar a resposta online de `/turnos/me/status` com a consulta interna no momento do PATCH.

## O que nao foi possivel provar sem acesso

As etapas abaixo continuam bloqueadas:

1. Capturar o body real do `PATCH /pedidos/item/49d6dab0-0264-4a1f-aa81-53e96c834df0/retirar`.
2. Consultar o banco de producao para o item preso.
3. Consultar turno real do garcom executor.
4. Ler logs estruturados do backend online no momento da falha.
5. Confirmar `activeCommit` pelo endpoint operacional protegido.
6. Executar fluxo novo completo no ambiente online.

## Comandos necessarios para fechar a causa raiz

### Confirmar deploy

Com JWT de `SUPER_ADMIN`:

```bash
curl -sS https://api.pubsystem.com.br/super-admin/operations/deploy-status \
  -H "Authorization: Bearer <SUPER_ADMIN_JWT>"
```

Na VM:

```bash
cat ~/pub-system/deploy/releases.json
cat ~/pub-system/deploy/active-color
docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
```

### Capturar PATCH completo

Com JWT do garcom que reproduz o bug:

```bash
curl -i -sS -X PATCH \
  https://api.pubsystem.com.br/pedidos/item/49d6dab0-0264-4a1f-aa81-53e96c834df0/retirar \
  -H "Authorization: Bearer <GARCOM_JWT>" \
  -H "Content-Type: application/json" \
  --data '{}'
```

Registrar integralmente:

- status
- body
- `message`
- `errorCode`
- `cause`

### Consultar item no banco

Na VM, usando o banco de producao:

```sql
SELECT
  i.id,
  i.status,
  i.tenant_id,
  i.pedido_id,
  i.retirado_por_garcom_id,
  i.garcom_entrega_id,
  i.deixado_por_garcom_id,
  i.pronto_em,
  i.retirado_em,
  i.entregue_em,
  p.tenant_id AS pedido_tenant_id,
  p.status AS pedido_status
FROM itens_pedido i
LEFT JOIN pedidos p ON p.id = i.pedido_id
WHERE i.id = '49d6dab0-0264-4a1f-aa81-53e96c834df0';
```

### Consultar turno do executor

Substituir `<executor_id>` pelo `id` do JWT do garcom:

```sql
SELECT
  id,
  funcionario_id,
  tenant_id,
  ativo,
  check_in,
  check_out
FROM turnos_funcionario
WHERE funcionario_id = '<executor_id>'
ORDER BY check_in DESC
LIMIT 5;
```

### Verificar se o item preso e legado

```sql
SELECT
  now() AS agora,
  pronto_em,
  EXTRACT(EPOCH FROM (now() - pronto_em)) / 60 AS minutos_pronto
FROM itens_pedido
WHERE id = '49d6dab0-0264-4a1f-aa81-53e96c834df0';
```

## Hipoteses permitidas pelos dados atuais

Ainda nao ha causa raiz provada. As possibilidades mais provaveis, a confirmar por evidencia, sao:

1. **Deploy antigo**: o online ainda nao executa o codigo que retorna `errorCode` e filtra `findProntos`.
2. **Sem turno ativo interno**: `/turnos/me/status` e `retirarItem` podem divergir se o online estiver em versao antiga.
3. **Item legado inconsistente**: item `PRONTO` antigo pode ter campos de retirada/tenant inconsistentes.
4. **`affected = 0` no UPDATE atomico**: precisa ser confirmado no log ou via reproducao com body completo.

## Conclusao forense atual

Nao e tecnicamente defensavel declarar a causa raiz sem:

- body completo do PATCH autenticado;
- estado SQL do item;
- estado SQL do turno;
- commit ativo do backend online.

O que esta comprovado e que o online nao expoe versao/commit publicamente e que os endpoints capazes de confirmar deploy exigem JWT. Portanto, a proxima acao forense correta e obter token `SUPER_ADMIN`/`GARCOM` ou acesso SSH/DB, nao alterar regra de negocio novamente.
