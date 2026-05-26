# Relatório de Sessão: Fase I2 — Onboarding e Ativação Automática de Funcionários

**Data:** 26/05/2026  
**Fase:** I2 — Correções Operacionais: Onboarding e Auto-ativação  
**Status:** ✅ CONCLUÍDO  
**Commits:** `e1ac2da0` (backend) + `a5ecdcfc` (frontend)

---

## 1. Resumo Executivo

Implementação completa das regras de negócio I2:
1. **Onboarding corrigido:** Primeiro ambiente do tenant obrigatoriamente tipo PREPARO (Cozinha/Bar)
2. **Auto-ativação de funcionários:** Status atualizado para ATIVO automaticamente no login com emissão de eventos WebSocket em tempo real

---

## 2. Itens Implementados

### 2.1 Backend

| Item | Arquivo | Descrição |
|------|---------|-----------|
| Validação 1º ambiente | `ambiente.service.ts:76-94` | Lança `BadRequestException` se 1º ambiente ≠ PREPARO |
| Testes validação | `ambiente.service.spec.ts:325-406` | 3 testes: erro se ATENDIMENTO, sucesso se PREPARO, sucesso 2º ambiente |
| Entity Funcionario | `funcionario.entity.ts:70-81` | Campos: `terminalOnline`, `ultimoLoginAt`, `ultimoTerminal` |
| WebSocket Gateway | `funcionarios.gateway.ts` | Namespace `/funcionarios`, eventos: `funcionario.online`, `funcionario.offline`, `funcionarios.atualizados` |
| Módulo Funcionário | `funcionario.module.ts:15` | Registrado `FuncionariosGateway` e `JwtService` nos providers |
| AuthService Login | `auth.service.ts:145-217` | Auto-ativação: atualiza status, terminal, emite WebSocket |
| FuncionarioService | `funcionario.service.ts:301-334` | Método `atualizarStatusLogin()` para persistir dados de login |
| Enum Status | `funcionario-status.enum.ts:4-5` | Adicionados `PENDENTE` e `FERIAS` |

### 2.2 Frontend

| Item | Arquivo | Descrição |
|------|---------|-----------|
| Modal Ambiente | `ambientes/page.tsx:81-92` | Força tipo PREPARO quando não há ambientes |
| Select travado | `ambientes/page.tsx:219-220` | `disabled={ambientes.length === 0 && !editingAmbiente}` |
| Tooltip I2 | `ambientes/page.tsx:232-240` | Explicação obrigatoriedade 1º ambiente PREPARO |
| Checklist Onboarding | `useTenantSetupChecklist.ts:66-106` | Nova ordem: empresa → ambiente_preparo → funcionário → ambiente_atendimento → mesa → produto → teste_login |
| Verificação tipos | `useTenantSetupChecklist.ts:199-210` | Lógica verifica `temPreparo` e `temAtendimento` |
| Ícones novos | `TenantSetupChecklist.tsx:36-41` | Mapeamentos para `ambiente_preparo`, `ambiente_atendimento`, `teste_login` |
| WebSocket Funcionários | `FuncionarioPageClient.tsx:72-142` | Namespace `/funcionarios`, eventos online/offline, polling fallback 30s |
| Toast notificações | `FuncionarioPageClient.tsx:97-112` | Notificações visuais quando funcionário entra/sai |

---

## 3. Regras de Negócio Implementadas

### R1: Primeiro Ambiente = PREPARO
```typescript
// backend/src/modulos/ambiente/ambiente.service.ts
const ambientesCount = await this.ambienteRepository.count({ where: { tenantId } });
if (ambientesCount === 0 && createAmbienteDto.tipo !== TipoAmbiente.PREPARO) {
  throw new BadRequestException(
    'O primeiro ambiente do estabelecimento deve ser de tipo PREPARO (Cozinha ou Bar).'
  );
}
```

### R2: Auto-ativação no Login
```typescript
// backend/src/auth/auth.service.ts
const precisaAtivacao = user.status === FuncionarioStatus.PENDENTE || user.status === FuncionarioStatus.INATIVO;

if (precisaAtivacao || !user.terminalOnline || user.ultimoTerminal !== terminal) {
  funcionarioAtualizado = await this.funcionarioService.atualizarStatusLogin(
    user.id,
    {
      status: FuncionarioStatus.ATIVO,
      terminalOnline: true,
      ultimoLoginAt: new Date(),
      ultimoTerminal: terminal,
    }
  );
  
  // Emitir evento WebSocket
  this.funcionariosGateway.emitFuncionarioOnline({...}, tenantId);
  this.funcionariosGateway.registrarFuncionarioOnline(user.id);
}
```

### R3: WebSocket Tempo Real
- **Namespace:** `/funcionarios`
- **Eventos Emitidos:**
  - `funcionario.online` — quando funcionário faz login
  - `funcionario.offline` — quando funcionário faz logout ou desconecta (após 30s grace period)
  - `funcionarios.atualizados` — atualização geral da lista
- **Isolamento:** Por tenant (room `tenant_{tenant_id}`)

---

## 4. Testes

### 4.1 Backend
```bash
cd backend && npm test
# Resultado: 1007/1007 testes passando
```

Testes específicos I2:
- `ambiente.service.spec.ts` — 3 testes de validação do primeiro ambiente

### 4.2 Frontend
```bash
cd frontend && npm run build
# Resultado: Build successful (prerendered 80+ routes)
```

---

## 5. Fluxo de Onboarding Atualizado

```
┌─────────────────────────────────────────────────────────────┐
│  NOVO TENANT                                                │
└──────────────┬──────────────────────────────────────────────┘
               │
               ▼
┌──────────────────────────────┐
│  1. Dados da Empresa         │ ← checklist: empresa
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│  2. Ambiente PREPARO         │ ← checklist: ambiente_preparo
│     (Cozinha/Bar)            │ ← OBRIGATÓRIO 1º ambiente
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│  3. Criar Funcionários       │ ← checklist: funcionario
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│  4. Ambiente ATENDIMENTO     │ ← checklist: ambiente_atendimento
│     (Salão/Varanda)          │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│  5. Mesas no Salão           │ ← checklist: mesa
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│  6. Produtos no Cardápio     │ ← checklist: produto
│     (vinculados à Cozinha)   │
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────┐
│  7. Testar Login             │ ← checklist: teste_login
│     (verifica auto-ativação) │
└───────────────────────────────┘
```

---

## 6. APIs e Eventos

### WebSocket — Conexão
```javascript
const socket = io(`${API_URL}/funcionarios`, {
  auth: { token },
  transports: ['websocket', 'polling'],
});
```

### Eventos Cliente → Servidor
| Evento | Payload | Descrição |
|--------|---------|-----------|
| `funcionario.registrar_online` | `{ funcionarioId: string }` | Registra que funcionário está online |

### Eventos Servidor → Cliente
| Evento | Payload | Descrição |
|--------|---------|-----------|
| `funcionario.online` | `{ funcionarioId, nome, cargo, terminal, timestamp }` | Funcionário fez login |
| `funcionario.offline` | `{ funcionarioId, nome, cargo, timestamp }` | Funcionário saiu |
| `funcionarios.atualizados` | `{ timestamp }` | Lista geral atualizada |

### REST — Login (Response)
```json
{
  "access_token": "...",
  "refresh_token": "...",
  "user": {
    "id": "...",
    "nome": "...",
    "email": "...",
    "cargo": "...",
    "terminalOnline": true,
    "ultimoTerminal": "WEB"
  }
}
```

---

## 7. Validações Implementadas

### Backend
- ✅ 1º ambiente deve ser PREPARO (400 Bad Request se ATENDIMENTO)
- ✅ Auto-ativação de funcionários PENDENTE/INATIVO → ATIVO no login
- ✅ Atualização campos terminalOnline, ultimoLoginAt, ultimoTerminal
- ✅ Emissão WebSocket apenas para tenant do funcionário
- ✅ Grace period 30s antes de marcar offline

### Frontend
- ✅ Select tipo travado quando não há ambientes
- ✅ Tooltip explicativo obrigatoriedade
- ✅ Checklist com nova ordem I2
- ✅ Verificação automática de tipos de ambiente
- ✅ WebSocket com polling fallback (30s)
- ✅ Toast notifications online/offline

---

## 8. Arquivos Modificados

### Backend (8 arquivos)
```
backend/src/modulos/ambiente/ambiente.service.ts
backend/src/modulos/ambiente/ambiente.service.spec.ts
backend/src/modulos/funcionario/entities/funcionario.entity.ts
backend/src/modulos/funcionario/funcionarios.gateway.ts (novo)
backend/src/modulos/funcionario/funcionario.module.ts
backend/src/modulos/funcionario/funcionario.service.ts
backend/src/modulos/funcionario/enums/funcionario-status.enum.ts
backend/src/auth/auth.service.ts
```

### Frontend (4 arquivos)
```
frontend/src/app/(protected)/dashboard/admin/ambientes/page.tsx
frontend/src/hooks/useTenantSetupChecklist.ts
frontend/src/components/help/TenantSetupChecklist.tsx
frontend/src/components/funcionarios/FuncionarioPageClient.tsx
```

---

## 9. Próximos Passos (Opcional)

- [ ] Adicionar indicador visual "online" na tabela de funcionários
- [ ] Criar filtros por status online/offline
- [ ] Implementar relatório de "quem estava online quando"
- [ ] Adicionar testes E2E para fluxo de onboarding completo

---

## 10. Referências

- História Técnica: `HISTORIA_TECNICA_ONBOARDING_E_ATIVACAO_FUNCIONARIO.md`
- Convenções: `../CONVENCAO.md`
- Fase Anterior (I1): `../2026-05-25/RELATORIO_SESSAO_FASE_I1_CORRECOES_OPERACIONAIS.md`

---

**Assinatura:** Cascade AI  
**Data:** 26/05/2026
