# Política de Sessão Operacional — 8 Horas

> ⚠️ **DOCUMENTAÇÃO ATUALIZADA em 2026-05-23 (Fase 9/11)**
> O comportamento anterior (logout após 8h) foi **corrigido**. Ver seção "Comportamento Correto".

## 1. Resumo Executivo

Funcionários operacionais (CAIXA, GARCOM, COZINHEIRO, COZINHA, BARTENDER) têm **turno de trabalho**
limitado a **8 horas** a partir do check-in.
Após esse período, o **turno é encerrado automaticamente** (`checkOut` preenchido, `ativo=false`).

**O funcionário permanece logado no sistema.** Apenas o turno de trabalho é encerrado.
Para voltar a trabalhar, basta fazer um novo check-in.

### ❌ Comportamento Antigo (INCORRETO — corrigido em 2026-05-16)
- Após 8h de check-in → HTTP 401 `SESSION_EXPIRED_OPERATIONAL`
- Frontend ao receber 401 → logout forçado do sistema
- **Bug real identificado:** GARCOM do `pub-demo` com turno aberto há 6 dias causava logout imediato após login

### ✅ Comportamento Correto (ATUAL)
- Após 8h de check-in → `EmployeeSessionGuard` encerra o turno no banco e retorna `true` (permite a requisição continuar)
- Funcionário continua logado
- Para fazer novo pedido → fazer check-in de novo turno
- Sem logout, sem 401, sem interrupção da sessão HTTP

## 2. Escopo

| Role | Afetado? |
|------|---------|
| SUPER_ADMIN | ❌ Não |
| ADMIN | ❌ Não |
| GERENTE | ❌ Não |
| GARCOM | ✅ Sim |
| COZINHEIRO | ✅ Sim |
| COZINHA (alias) | ✅ Sim |
| CAIXA | ✅ Sim |
| BARTENDER | ✅ Sim |

## 3. Fonte da Verdade

O timer de 8h começa no campo `checkIn` da entidade `TurnoFuncionario` (tabela `turnos_funcionario`).  
Se o funcionário não fez check-in, a regra **não se aplica** — não há timer sem turno ativo.

## 4. Pontos de Aplicação

### 4.1 Backend — EmployeeSessionGuard

Aplicado nos controllers:

- `POST /pedidos` e todos os sub-endpoints (GARCOM, COZINHEIRO, BARTENDER, CAIXA)
- `GET|PATCH /comandas` e sub-endpoints (GARCOM, CAIXA)
- `POST|GET /caixa/*` (CAIXA)

**Lógica atual (pós-Fase 9):**
1. Cargo não é operacional → passa
2. Sem turno ativo (checkOut IS NULL, ativo=true) → passa
3. `now > checkIn + 8h` → **checkout automático** (`checkOut=now`, `ativo=false`) → retorna `true` (permite requisição)
4. Caso contrário → passa

> O guard **nunca** lança 401 por turno expirado. Apenas encerra o turno silenciosamente.

### 4.2 Backend — RefreshTokenService

O bloqueio de refresh por sessão expirada foi **removido** (Fase 9).
O refresh token continua funcionando normalmente para todos os cargos.
O limite de 8h é do **turno** (entidade `TurnoFuncionario`), não da sessão HTTP.

### 4.3 Frontend — Interceptor `api.ts`

O tratamento de `SESSION_EXPIRED_OPERATIONAL` foi **removido** (Fase 9).
O interceptor não força logout ao receber 401 genérico relacionado a turno.

O campo `session_expired_message` ainda existe no sessionStorage mas é usado apenas para mensagens explícitas de logout, não para expiração de turno.

### 4.4 Frontend — Página de Login

Ao carregar, verifica `session_expired_message` no sessionStorage:
1. Se presente: exibe banner âmbar com ícone de relógio e a mensagem
2. Remove a chave do sessionStorage imediatamente

## 5. Fluxo Completo

```
Funcionário logado (GARCOM, 7h45min de turno)
  → faz request para POST /pedidos
  → JwtAuthGuard ✅ (JWT ainda válido)
  → RolesGuard ✅ (GARCOM tem permissão)
  → EmployeeSessionGuard ✅ (7h45min < 8h)
  → Pedido criado

Funcionário logado (GARCOM, 8h15min de turno)
  → faz request para POST /pedidos
  → JwtAuthGuard ✅ (JWT ainda válido, renova cada 1h)
  → RolesGuard ✅
  → EmployeeSessionGuard ✅ → turno encerrado (checkOut=now, ativo=false) → retorna true
  → Pedido processado normalmente
  → Funcionário continua logado — apenas o turno foi encerrado
  → Para fazer novo pedido no dia seguinte → fazer check-in de novo turno
```

## 6. Reinício de Sessão

Após expirar, o funcionário pode:
1. Fazer login novamente
2. Fazer check-in de um novo turno
3. O novo check-in reinicia o timer de 8h

O login e o check-in **não** são bloqueados pelo `EmployeeSessionGuard`
(TurnoController não está na lista de endpoints protegidos).

## 7. Logs de Auditoria

Cada sessão bloqueada gera um log `WARN` seguro no backend:

```
🔒 Sessão operacional expirada | funcionarioId=... | cargo=GARCOM | tenantId=... | checkIn=... | expiresAt=...
```

No refresh bloqueado:

```
🔒 Refresh bloqueado — sessão operacional expirada | funcionario=... | cargo=... | checkIn=...
```

Nenhuma informação sensível (senha, nome, email) é incluída nos logs.

## 8. Isolamento Multi-Tenant

O guard usa `tenantId` do JWT para filtrar o turno ativo:
```typescript
{ funcionarioId: user.id, ativo: true, checkOut: IsNull(), tenantId: user.tenantId }
```

Funcionários de tenants diferentes nunca se interferem.

## 9. Compatibilidade e Não-Regressão

| Aspecto | Garantia |
|---------|---------|
| Login | Não afetado |
| Refresh token (admin/gerente) | Não afetado |
| WebSocket (PedidosGateway) | Não afetado — WS não passa pelo guard |
| Endpoints públicos (comanda QR, landing page) | Não afetados |
| Cardápio público | Não afetado |
| SUPER_ADMIN e ADMIN | Zero impacto |
| Schema/migrations | Nenhuma alteração |

## 10. Arquivos Implementados

### Criados
- `backend/src/auth/helpers/employee-session.helper.ts` — funções puras
- `backend/src/auth/helpers/employee-session.helper.spec.ts` — 8 testes unitários
- `backend/src/auth/guards/employee-session.guard.ts` — guard principal
- `backend/src/auth/guards/employee-session.guard.spec.ts` — 11 testes unitários

### Modificados
- `backend/src/auth/auth.module.ts` — registra e exporta guard + TurnoFuncionario
- `backend/src/auth/refresh-token.service.ts` — verifica sessão no refresh
- `backend/src/modulos/pedido/pedido.module.ts` — importa AuthModule
- `backend/src/modulos/pedido/pedido.controller.ts` — guard na classe
- `backend/src/modulos/comanda/comanda.module.ts` — importa AuthModule + TurnoFuncionario
- `backend/src/modulos/comanda/comanda.controller.ts` — guard na classe
- `backend/src/modulos/caixa/caixa.module.ts` — importa AuthModule
- `backend/src/modulos/caixa/caixa.controller.ts` — guard na classe
- `frontend/src/services/api.ts` — detecta SESSION_EXPIRED_OPERATIONAL
- `frontend/src/app/(auth)/login/page.tsx` — exibe banner de sessão expirada

## 11. Validação

| Verificação | Resultado |
|-------------|-----------|
| Backend TSC | ✅ 0 erros |
| Frontend TSC | ✅ 0 erros |
| Testes unitários (novos) | ✅ 25/25 passando |
| Suite completa | ✅ 407/407 passando |
