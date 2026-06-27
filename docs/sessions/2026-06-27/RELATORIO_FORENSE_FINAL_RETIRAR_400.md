# Relatorio forense final - HTTP 400 em PATCH /pedidos/item/:id/retirar

Data: 2026-06-27

## Conclusao

O HTTP 400 nao nasce dentro de `PedidoService.retirarItem()`.

A causa raiz comprovada e o `ValidationPipe` global rejeitando o `@Body() dto: RetirarItemDto` antes da execucao do metodo do controller. O DTO `RetirarItemDto` nao possui decorators de `class-validator`; com `forbidUnknownValues: true`, o Nest/class-validator considera o body um valor desconhecido e lanca `BadRequestException`.

Em producao, `disableErrorMessages: true` transforma a resposta interna para:

```json
{"message":"Bad Request","statusCode":400}
```

Depois, o `AllExceptionsFilter` global formata isso como:

```json
{
  "statusCode": 400,
  "timestamp": "...",
  "path": "/pedidos/item/49d6dab0-0264-4a1f-aa81-53e96c834df0/retirar",
  "method": "PATCH",
  "message": "Bad Request"
}
```

Por isso `errorCode` e `cause` nao chegam ao frontend: a excecao nao foi criada por `createRetirarItemBadRequest()` e o fluxo nunca chegou ao service instrumentado.

## Evidencia de reproducao local

Com as mesmas opcoes do `ValidationPipe` de producao:

```js
new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
  forbidUnknownValues: true,
  disableErrorMessages: true,
})
```

Resultado contra `RetirarItemDto`:

```text
ERR {} BadRequestException 400 {"message":"Bad Request","statusCode":400}
ERR {"observacao":"x"} BadRequestException 400 {"message":"Bad Request","statusCode":400}
ERR undefined BadRequestException 400 {"message":"Bad Request","statusCode":400}
```

Com `disableErrorMessages: false`, a causa aparece:

```json
{
  "message": [
    "an unknown value was passed to the validate function"
  ],
  "error": "Bad Request",
  "statusCode": 400
}
```

## Linha onde o 400 nasce

Origem na aplicacao:

- `backend/src/main.ts:119` cria o `ValidationPipe` global.
- `backend/src/main.ts:123` habilita `forbidUnknownValues: true`.
- `backend/src/main.ts:124` habilita `disableErrorMessages: isProduction`.
- `backend/src/modulos/pedido/pedido.controller.ts:283` aplica o body ao tipo `RetirarItemDto`.
- `backend/src/modulos/pedido/dto/retirar-item.dto.ts:3` declara o DTO sem decorators de validacao.

O throw efetivo e interno ao `ValidationPipe` do NestJS/class-validator, antes de entrar no metodo `retirarItem()`.

## Fluxograma da requisicao

1. `PATCH /pedidos/item/:id/retirar`
2. Express/Nest router encontra `PedidoController.retirarItem`.
3. Interceptors globais registrados:
   - `LoggingInterceptor`
   - `TenantInterceptor`
   - `TenantLoggingInterceptor`
4. Guards globais/locais:
   - `CustomThrottlerGuard`
   - `TenantGuard`
   - `TenantRateLimitGuard`
   - `EmployeeSessionGuard` no controller
   - `JwtAuthGuard` na rota
   - `RolesGuard` na rota
5. Pipes:
   - `ParseUUIDPipe` em `@Param('id')`
   - `ValidationPipe` global em `@Body() dto: RetirarItemDto`
6. Falha comprovada no `ValidationPipe` global.
7. `PedidoController.retirarItem()` nao executa.
8. `PedidoService.retirarItem()` nao executa.
9. `pedido_item_retirar_audit` nao executa.
10. `AllExceptionsFilter` formata o `BadRequestException`.

## Controller usado

Existe apenas um endpoint mapeado para a rota auditada:

- `backend/src/modulos/pedido/pedido.controller.ts:254` - `@Patch('item/:id/retirar')`
- `backend/src/modulos/pedido/pedido.controller.ts:281` - metodo `retirarItem`
- `backend/src/modulos/pedido/pedido.controller.ts:286` - delegacao para `pedidoService.retirarItem`

## Guards executados

Possiveis guards na cadeia:

- `CustomThrottlerGuard`: global em `backend/src/app.module.ts:296`; pode retornar 429, nao 400.
- `TenantGuard`: global em `backend/src/common/tenant/tenant.module.ts:97`; pode retornar 403.
- `TenantRateLimitGuard`: global em `backend/src/common/tenant/tenant.module.ts:102`; pode retornar 429.
- `EmployeeSessionGuard`: controller-level em `backend/src/modulos/pedido/pedido.controller.ts:40`; nao retorna 400.
- `JwtAuthGuard`: rota em `backend/src/modulos/pedido/pedido.controller.ts:255`; pode retornar 401.
- `RolesGuard`: rota em `backend/src/modulos/pedido/pedido.controller.ts:255`; pode retornar 403.

Nenhum desses explica o 400 observado com body `message: "Bad Request"`.

## Pipes executados

- `ParseUUIDPipe`: `backend/src/modulos/pedido/pedido.controller.ts:282`; retornaria 400 para UUID invalido. O UUID observado e valido.
- `ValidationPipe` global: `backend/src/main.ts:119`; retorna o 400 comprovado contra `RetirarItemDto`.

## Interceptors executados

- `LoggingInterceptor`: registrado em `backend/src/main.ts:90`.
- `TenantInterceptor`: registrado como `APP_INTERCEPTOR` em `backend/src/common/tenant/tenant.module.ts:87`.
- `TenantLoggingInterceptor`: registrado como `APP_INTERCEPTOR` em `backend/src/common/tenant/tenant.module.ts:92`.

Nao ha evidencia de interceptor transformando esse erro em 400. Eles apenas propagam/logam a excecao.

## Exception filters

- `AllExceptionsFilter`: registrado globalmente em `backend/src/main.ts:97`; e o filtro que monta o formato observado da resposta.
- `SentryExceptionFilter`: registrado como `APP_FILTER` em `backend/src/common/monitoring/sentry.module.ts:112`; delega para `BaseExceptionFilter` e nao e o formato observado.

O formato online confirma que `AllExceptionsFilter` respondeu. Ele nao foi ignorado.

## Throws possiveis em `retirarItem()`

Estes pontos so seriam executados se o `ValidationPipe` deixasse o request chegar ao service:

- `backend/src/modulos/pedido/pedido.service.ts:1342`: `NotFoundException` para item nao encontrado.
- `backend/src/modulos/pedido/pedido.service.ts:1351`: `TENANT_MISMATCH`.
- `backend/src/modulos/pedido/pedido.service.ts:1365`: `ITEM_ALREADY_TAKEN`.
- `backend/src/modulos/pedido/pedido.service.ts:1374`: `ITEM_NOT_READY`.
- `backend/src/modulos/pedido/pedido.service.ts:1387`: `NotFoundException` para garcom nao encontrado.
- `backend/src/modulos/pedido/pedido.service.ts:1419`: `NO_ACTIVE_SHIFT`.
- `backend/src/modulos/pedido/pedido.service.ts:1503`: `ITEM_ALREADY_TAKEN` apos update atomico `affected = 0`.
- `backend/src/modulos/pedido/pedido.service.ts:1511`: `ITEM_NOT_READY` apos recarregar item.
- `backend/src/modulos/pedido/pedido.service.ts:1518`: `TENANT_MISMATCH` apos recarregar item.
- `backend/src/modulos/pedido/pedido.service.ts:1524`: `STALE_READY_ITEM`.

Esses throws nao explicam o resultado atual porque gerariam `errorCode` e `cause`.

## Estado do log estruturado

`pedido_item_retirar_audit` nao aparece porque o fluxo morre antes de `PedidoService.retirarItem()`.

## Causa raiz

`RetirarItemDto` e usado como body validavel, mas nao tem decorators de validacao. Com `forbidUnknownValues: true`, o `ValidationPipe` global rejeita o body antes do controller/service. Em producao, `disableErrorMessages: true` oculta a mensagem real e retorna apenas `Bad Request`.

## Correcao indicada para proxima etapa

Adicionar validacao real ao `RetirarItemDto`, por exemplo `@IsOptional()` e `@IsString()` em `observacao`, ou remover o body tipado da rota se o endpoint nao precisa de payload. Essa correcao deve ser feita em patch separado, apos esta auditoria.
