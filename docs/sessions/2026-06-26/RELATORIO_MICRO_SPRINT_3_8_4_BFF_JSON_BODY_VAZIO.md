# Relatorio Micro Sprint 3.8.4 - BFF JSON Body Vazio

## Objetivo

Eliminar exclusivamente o erro `Unexpected end of JSON input` no BFF proxy quando uma requisicao chega com `Content-Type: application/json` e body vazio, sem alterar backend, BackupService, controllers, banco, Docker, Nginx, regras de negocio ou fluxo de backup.

## Diagnostico

Arquivo auditado antes da alteracao:

- `frontend/src/app/api/proxy/[...path]/route.ts`

Trecho encontrado:

- arquivo: `frontend/src/app/api/proxy/[...path]/route.ts`
- funcao: `handleProxy`
- linha original: 96
- codigo original: `const jsonBody = await request.json();`

O fluxo era executado para todo metodo diferente de `GET` quando o header `content-type` continha `application/json`.

Metodos declarados no proxy:

- `GET`
- `POST`
- `PUT`
- `PATCH`
- `DELETE`

Rotas de backup que usam o BFF:

- `POST /super-admin/backups/create`
- `POST /super-admin/backups/scan`
- `POST /super-admin/backups/records/:id/validate`
- `POST /super-admin/backups/restore-test/run`
- `GET /super-admin/backups/records`
- `GET /super-admin/backups/events`

## Causa raiz

`request.json()` tenta fazer parse imediato do corpo da requisicao. Quando o header informa `application/json`, mas o corpo esta vazio, o parser lancava `Unexpected end of JSON input` antes de o proxy encaminhar a requisicao ao backend.

## Arquivo alterado

- `frontend/src/app/api/proxy/[...path]/route.ts`

## Linhas alteradas

Linhas atuais:

- 96: leitura defensiva via `request.text()`
- 97: verificacao de body vazio com `rawBody.trim() !== ''`
- 98: `JSON.parse(rawBody)` somente quando existe conteudo
- 99: `JSON.stringify(jsonBody)` preservando o comportamento anterior para JSON valido

## Correcao aplicada

O BFF passou a ler o body JSON como texto antes de fazer parse:

- se o body esta vazio ou contem apenas espacos, `body` permanece `undefined`;
- se existe conteudo, o BFF executa `JSON.parse(rawBody)`;
- JSON valido continua sendo encaminhado como `JSON.stringify(jsonBody)`;
- JSON invalido continua falhando, sem `try/catch` para esconder erro.

Nenhum caminho de multipart foi alterado. O tratamento existente com `request.arrayBuffer()` permanece igual.

## Casos de teste

Comandos executados:

- `npm run lint`
- `npm run typecheck`
- `npm run build`

Validacao HTTP real com `next start` e backend mock local:

- `POST /api/proxy/echo`, `Content-Type: application/json`, body `{}`: HTTP 200, sem erro.
- `POST /api/proxy/echo`, `Content-Type: application/json`, body vazio: HTTP 200, sem `Unexpected end of JSON input`.
- `POST /api/proxy/echo` sem body: HTTP 200.
- `PUT /api/proxy/echo`, JSON vazio: HTTP 200.
- `PATCH /api/proxy/echo`, JSON vazio: HTTP 200.
- `DELETE /api/proxy/echo`, JSON vazio: HTTP 200.
- `GET /api/proxy/echo`: HTTP 200.
- `HEAD /api/proxy/echo`: HTTP 200.
- `OPTIONS /api/proxy/echo`: HTTP 204.
- `POST /api/proxy/super-admin/backups/create`: HTTP 201.
- `POST /api/proxy/super-admin/backups/scan`: HTTP 201.
- `POST /api/proxy/super-admin/backups/records/backup-1/validate`: HTTP 201.
- `POST /api/proxy/super-admin/backups/restore-test/run`: HTTP 201.
- `GET /api/proxy/super-admin/backups/records`: HTTP 200.
- `GET /api/proxy/super-admin/backups/events`: HTTP 200.
- `POST /api/proxy/echo`, `Content-Type: application/json`, body `{`: HTTP 500 com erro de JSON invalido, confirmando que payload quebrado nao foi mascarado.
- `POST /api/proxy/upload`, `Content-Type: multipart/form-data`, payload com arquivo texto: HTTP 200, boundary preservado e conteudo recebido pelo backend mock.

## Regressoes verificadas

- JSON valido continua sendo parseado e serializado como antes.
- JSON vazio nao gera mais excecao de parse.
- POST sem body continua sendo encaminhado.
- PUT, PATCH e DELETE continuam passando pelo mesmo fluxo defensivo.
- GET nao le body, como antes.
- HEAD e OPTIONS responderam corretamente via Next.js em teste HTTP.
- Multipart/FormData/uploads continuam no caminho existente de `request.arrayBuffer()`, sem alteracao, com evidencia HTTP de boundary e conteudo preservados.
- Streams e binarios sem tratamento especifico no proxy nao tiveram comportamento alterado.

## Resultado

Antes:

- `POST` com `Content-Type: application/json` e body vazio falhava no BFF com `Proxy error: Unexpected end of JSON input`.

Depois:

- `POST` com `Content-Type: application/json` e body vazio nao falha no BFF.
- O proxy encaminha a requisicao sem body.
- JSON invalido continua retornando erro.
- Fluxos de backup testados contra backend mock mantiveram os status esperados.

## GO / NO-GO

GO.
