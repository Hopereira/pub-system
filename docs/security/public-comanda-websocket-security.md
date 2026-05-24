# Public Comanda WebSocket — Segurança

**Última atualização:** 2026-05-24  
**Fase:** 13 (implementação) + B (hardening obrigatório)

---

## Visão Geral

O WebSocket público de comanda permite que clientes acompanhem o status da sua comanda
em tempo real sem autenticação de usuário. Protegido por tokens HMAC-SHA256 com escopo
restrito (`public_comanda`) e TTL configurável.

---

## Como funciona

1. Frontend chama `GET /comandas/:id/public` (rota pública)
2. Backend retorna dados da comanda + `wsToken` (HMAC-SHA256)
3. Frontend conecta ao Socket.IO e emite `join_comanda { comandaId, token }`
4. `PedidosGateway` valida o token antes de adicionar o cliente à room
5. Room isolada por tenant: `public_comanda_{tenantId}_{comandaId}`

---

## Secret obrigatório em produção

`PUBLIC_COMANDA_TOKEN_SECRET` é **obrigatório em produção**.

A aplicação **falha no boot** se em `NODE_ENV=production`:
- a variável estiver ausente; ou
- a variável tiver menos de 32 caracteres.

**Duas camadas de proteção:**

| Camada | Onde | Comportamento |
|--------|------|--------------|
| Joi validation | `app.module.ts` | Falha boot com `ValidationError` antes de inicializar módulos |
| Service constructor | `PublicComandaTokenService` | `throw new Error(...)` como defesa em profundidade |

**Em desenvolvimento:** fallback inseguro é usado com `logger.warn` explícito. **Nunca use em produção.**

---

## Gerar o secret

```bash
openssl rand -base64 32
# Resultado (exemplo): vkrLeD1FOr2U4/ZnEFgQ+KoJ/t9UyDLXdYUM1uN6NJ0=
```

Adicionar ao GitHub Secrets:
```
Settings → Secrets and variables → Actions → New repository secret
Nome:  PUBLIC_COMANDA_TOKEN_SECRET
Valor: <resultado do openssl>
```

---

## Variáveis relacionadas

| Variável | Obrigatória | Default | Descrição |
|----------|-------------|---------|-----------|
| `PUBLIC_COMANDA_TOKEN_SECRET` | **Produção** | — | Secret HMAC-SHA256. Mín. 32 chars. |
| `PUBLIC_COMANDA_TOKEN_TTL_MINUTES` | Não | `720` | TTL em minutos (padrão: 12h) |

---

## Isolamento multi-tenant

- Rooms nomeadas `public_comanda_{tenantId}_{comandaId}` — sem cross-tenant leak
- Token inclui `tenantId` no payload assinado
- `PedidosGateway` verifica `comandaId` do token vs parâmetro da requisição
- Token nunca concede acesso administrativo (escopo `public_comanda`)

---

## Arquivos relevantes

- `backend/src/common/public-comanda/public-comanda-token.service.ts`
- `backend/src/common/public-comanda/public-comanda-token.service.spec.ts`
- `backend/src/app.module.ts` (Joi validation)
- `backend/src/modulos/pedido/pedidos.gateway.ts`
