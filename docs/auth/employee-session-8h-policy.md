# Política de Sessão Operacional — 8 Horas

## 1. Resumo Executivo

Funcionários operacionais (CAIXA, GARCOM, COZINHEIRO, COZINHA, BARTENDER) têm sessão
de sistema limitada a **8 horas** a partir do horário do check-in do turno.
Após esse período, qualquer operação nos endpoints protegidos é bloqueada e o usuário
é redirecionado para o login.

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

**Lógica:**
1. Cargo não é operacional → passa
2. Sem turno ativo (checkOut IS NULL, ativo=true) → passa
3. `now > checkIn + 8h` → HTTP 401 com `code: SESSION_EXPIRED_OPERATIONAL`
4. Caso contrário → passa

### 4.2 Backend — RefreshTokenService

Antes de gerar novo access token no `POST /auth/refresh`:
1. Se cargo operacional E turno ativo expirado → bloqueia com mesmo código 401
2. Impede que um refresh token válido de 7 dias contorne o limite de 8h

### 4.3 Frontend — Interceptor `api.ts`

Na resposta 401 com `code === 'SESSION_EXPIRED_OPERATIONAL'`:
1. Remove `access_token` do sessionStorage
2. Salva mensagem em `session_expired_message` no sessionStorage
3. Redireciona para `/login`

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
  → EmployeeSessionGuard ❌ → 401 SESSION_EXPIRED_OPERATIONAL
  → Frontend intercepta → limpa token → salva mensagem
  → Redireciona para /login
  → Tela de login exibe: "Sua sessão de trabalho expirou após 8 horas. Faça login novamente."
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
