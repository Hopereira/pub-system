# Auditoria — Sessão Operacional de 8h

## 1. Onde ocorre o check-in

**Endpoint**: `POST /turnos/check-in`  
**Controller**: `TurnoController` (`backend/src/modulos/turno/turno.controller.ts`)  
**Service**: `TurnoService.checkIn()` → `executeCheckIn()`  
**Roles permitidas**: ADMIN, GERENTE, GARCOM, COZINHEIRO, COZINHA, BARTENDER, CAIXA  
**Guard**: `@UseGuards(JwtAuthGuard, RolesGuard)` + `Feature.TURNOS` (plano PRO+)

O `funcionarioId` é extraído do JWT (`req.user.id`) — nunca do body. Isso impede que um funcionário faça check-in por outro.

## 2. Onde fica registrado o horário do check-in

**Entidade**: `TurnoFuncionario` (`turnos_funcionario` no banco)  
**Campo**: `checkIn: Date` (coluna `timestamp NOT NULL`)  
**Campo de controle**: `ativo: boolean` (default `true`)  
**Campo de saída**: `checkOut: Date` (nullable — `null` enquanto ativo)  
**tenantId**: herdado de `TenantAwareEntity` — isolamento multi-tenant garantido  

**Repository**: `TurnoRepository extends BaseTenantRepository<TurnoFuncionario>`  
Método relevante: `findTurnoAtivo(funcionarioId)` — busca `{ ativo: true, checkOut: IsNull() }`

## 3. Cargos operacionais

Já exportados em `cargo.enum.ts`:

```typescript
export const ROLES_OPERACIONAIS = [
  Cargo.CAIXA,
  Cargo.GARCOM,
  Cargo.COZINHEIRO,
  Cargo.COZINHA,   // alias legado
  Cargo.BARTENDER,
];

export const ROLES_GERENCIAIS = [
  Cargo.SUPER_ADMIN,
  Cargo.ADMIN,
  Cargo.GERENTE,
];
```

**Regra de 8h se aplica a**: CAIXA, GARCOM, COZINHEIRO, COZINHA, BARTENDER  
**Regra de 8h NÃO se aplica a**: SUPER_ADMIN, ADMIN, GERENTE

**GERENTE**: pode fazer check-in, mas é classificado como gerencial → **não afetado** pela regra de 8h.

## 4. Como JWT/refresh funciona hoje

### JWT (access token)
- Validade: **1 hora** (`expiresIn: '1h'`)
- Payload: `{ sub, id, email, nome, cargo, role, ambienteId, tenantId }`
- Armazenamento: `sessionStorage.access_token` (isolado por aba) + httpOnly cookie `access_token`
- Renovação: httpOnly cookie `refresh_token`

### Refresh token
- Validade: **7 dias**
- Armazenado no banco (`refresh_tokens` table)
- Renovação rotacional (`ROTATE_REFRESH_TOKEN=true` por default)
- Endpoint: `POST /auth/refresh`
- O frontend usa httpOnly cookie automaticamente (via `credentials: 'include'`)

### Interceptor de 401 no frontend (`api.ts`)
1. Se tem `sessionStorage.access_token`: remove token, redireciona para `/login` (sem refresh — isolamento por aba)
2. Se não tem token de aba: tenta refresh global → se falhar → redireciona para `/login`

## 5. Onde aplicar a regra sem quebrar admins

### Backend: `EmployeeSessionGuard`
- Injeta `Repository<TurnoFuncionario>` direto (raw, sem BaseTenantRepository para evitar dependência de escopo)
- Lógica:
  1. `user.cargo` ∈ ROLES_OPERACIONAIS? Não → passa
  2. Busca turno ativo: `{ funcionarioId: user.id, ativo: true, checkOut: null, tenantId: user.tenantId }`
  3. Sem turno ativo → passa (regra só conta após check-in)
  4. `Date.now() > checkIn + 8h` → throw `UnauthorizedException({ code: 'SESSION_EXPIRED_OPERATIONAL' })`
  5. Caso contrário → passa

### Endpoints a proteger (operacionais)
| Controller | Estratégia |
|------------|-----------|
| `PedidoController` | Guard no nível da classe |
| `ComandaController` | Guard no nível da classe |
| `CaixaController` | Guard no nível da classe |

### Endpoints NÃO protegidos (por design)
| Controller | Razão |
|------------|-------|
| `TurnoController` | check-in e check-out devem funcionar sempre |
| `AuthController` | login, refresh, logout fundamentais |
| `MesaController` | leitura majoritária por ADMIN |
| Todos endpoints SUPER_ADMIN | isolados |
| `HealthController` | público |

## 6. Refresh token + regra de 8h

**Problema**: Refresh token válido por 7 dias pode continuar renovando access tokens para funcionário operacional com sessão de 8h expirada.

**Solução**: Em `RefreshTokenService.refreshAccessToken()`, antes de gerar o novo access token, verificar:
1. Se cargo do funcionário é operacional
2. Se tem turno ativo e `checkIn + 8h < agora`
3. Se sim → throw `UnauthorizedException({ code: 'SESSION_EXPIRED_OPERATIONAL' })`

Isso garante que o refresh também bloqueia, não apenas o guard.

## 7. Estratégia escolhida

**Sem alteração no payload JWT** (sem `operationalSessionExpiresAt`).  
Razão: JWT expira em 1h e é renovado. O estado de check-in pode mudar entre renovações. A fonte da verdade é sempre o banco.

A verificação ocorre:
1. **A cada request** nos endpoints operacionais (via `EmployeeSessionGuard`)
2. **No refresh** (via `RefreshTokenService.refreshAccessToken`)

**Código de erro único**: `SESSION_EXPIRED_OPERATIONAL`  
**HTTP status**: 401 (padrão `UnauthorizedException`)

## 8. Impacto em features existentes

| Feature | Impacto |
|---------|---------|
| Login ADMIN/GERENTE | ✅ Zero impacto |
| SUPER_ADMIN | ✅ Zero impacto |
| WebSocket (`PedidosGateway`) | ✅ Zero impacto — WS usa JWT direto, não passa pelo guard |
| Upload de imagens | ✅ Zero impacto — endpoints de produto/evento não na lista |
| Cardápio público | ✅ Zero impacto — rota pública |
| QR Code comanda | ✅ Zero impacto — rota pública |
| Onboarding | ✅ Zero impacto |
| check-in/check-out | ✅ Zero impacto — TurnoController não protegido |
