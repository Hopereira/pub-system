# História Técnica: Onboarding de Tenant + Auto-ativação de Funcionário

**Data:** 2026-05-26  
**Tipo:** Feature — Novos comportamentos de onboarding e UX em tempo real  
**Status:** Especificação pronta para implementação  
**Relacionado:** Fluxo de criação de tenant, Terminal de Caixa, Gestão de Pedidos

---

## 1. Resumo Executivo

Duas regras de negócio fundamentais para novos tenants no Pub System:

| # | Regra | Impacto | Onde implementar |
|---|---|---|---|
| 1 | **1º ambiente obrigatoriamente "Preparo"** | Evita KDS vazio e pedidos sem destino | Frontend onboarding + backend validação |
| 2 | **Funcionário ativa automaticamente no login** | Sem F5, gestor vê online em tempo real | Backend login + WebSocket + frontend gestão |

---

## 2. Regra 1: Onboarding — 1º Ambiente = Preparo

### 2.1 Comportamento esperado

**Fluxo correto de criação de tenant:**

```
1º Ambiente: Cozinha/Bar   → Tipo: PREPARO  (obrigatório primeiro)
2º Ambiente: Salão         → Tipo: ATENDIMENTO (após ter preparo)
3º Mesa no Salão
4º Produtos no cardápio
5º Funcionários (operacionais: GARCOM, COZINHEIRO, etc.)
```

### 2.2 Checklist de onboarding (nova ordem)

| Ordem | Checklist item | Tipo | Validação |
|---|---|---|---|
| 1 | Preencher dados da empresa | Dados | Campos obrigatórios preenchidos |
| 2 | **Criar ambiente de Preparo: Cozinha/Bar** | Ambiente | Tipo fixo como `PREPARO`, não editável |
| 3 | Criar pelo menos 1 funcionário | Pessoas | Mínimo 1 com cargo operacional |
| 4 | **Criar ambiente de Atendimento: Salão** | Ambiente | Tipo fixo como `ATENDIMENTO`, aparece só após passo 2 |
| 5 | Criar pelo menos 1 mesa no Salão | Mesas | FK para ambiente tipo `ATENDIMENTO` |
| 6 | Criar pelo menos 1 produto no cardápio | Produtos | Produto com categoria e preço |
| 7 | **Testar login do funcionário e verificar auto-ativação do terminal** | Teste E2E | Funcionário aparece "online" sem F5 |

### 2.3 Validações no sistema

#### Frontend — Modal "Adicionar Ambiente" (primeira vez)

```typescript
// Pseudocódigo do comportamento
const ambientesDoTenant = await fetchAmbientes();
const ehPrimeiroAmbiente = ambientesDoTenant.length === 0;

<ModalAdicionarAmbiente
  tipoBloqueado={ehPrimeiroAmbiente ? 'PREPARO' : undefined}
  tooltip={ehPrimeiroAmbiente ? 
    "Todo estabelecimento precisa de pelo menos 1 ambiente de preparo para receber pedidos. Crie a Cozinha ou Bar primeiro." 
    : undefined
  }
/>
```

**Comportamento visual:**
- Dropdown "Tipo" desabilitado quando `ehPrimeiroAmbiente`
- Tooltip hover no campo explicando o porquê
- Botão "Salvar" habilitado apenas com nome preenchido

#### Backend — POST /ambientes (validação extra)

```typescript
// ambiente.service.ts — método create()
async create(dto: CreateAmbienteDto, tenantId: string) {
  const ambientesExistentes = await this.ambienteRepository.count({ 
    where: { tenantId } 
  });
  
  // Regra: 1º ambiente deve ser PREPARO
  if (ambientesExistentes === 0 && dto.tipo !== TipoAmbiente.PREPARO) {
    throw new BadRequestException(
      'O primeiro ambiente do estabelecimento deve ser de tipo PREPARO (Cozinha ou Bar).'
    );
  }
  
  // Regra: 2º ambiente em diante pode ser qualquer tipo
  // (exceto se tentar criar segundo PREPARO — isso é permitido, não há restrição)
  
  return this.ambienteRepository.create({ ...dto, tenantId });
}
```

#### Mensagens de erro e tooltips

| Contexto | Texto |
|---|---|
| **Tooltip no campo Tipo (1º ambiente)** | "Todo estabelecimento precisa de pelo menos 1 ambiente de preparo para receber pedidos. Crie a Cozinha ou Bar primeiro." |
| **Erro backend (tentativa de burlar)** | "O primeiro ambiente do estabelecimento deve ser de tipo PREPARO (Cozinha ou Bar)." |
| **Label no checklist** | "Criar ambiente de Preparo: Cozinha/Bar" (em vez de "Criar pelo menos 1 ambiente") |
| **Label passo 4** | "Criar ambiente de Atendimento: Salão" |

---

## 3. Regra 2: Auto-ativação no Login do Funcionário

### 3.1 Comportamento esperado

**Cenário:** Funcionário operacional (GARCOM, COZINHEIRO, CAIXA) faz login no sistema.

**Antes (problema):**
```
1. Funcionário loga → Status no banco: INATIVO ou PENDENTE
2. Gerente precisa abrir "Gestão de Funcionários" e clicar "Ativar" manualmente
3. Ou dar F5 na página para ver se atualizou
```

**Depois (esperado):**
```
1. Funcionário loga → Backend marca: `status: ATIVO`, `terminal: ONLINE`
2. Backend emite evento WebSocket: `funcionario.online`
3. Frontend gestão recebe → Atualiza lista na hora (sem F5)
4. Terminal aberto → Fetch inicial já traz funcionário como "ativo"
```

### 3.2 Estados do funcionário

```typescript
enum FuncionarioStatus {
  PENDENTE = 'PENDENTE',    // Criado, nunca logou
  ATIVO = 'ATIVO',          // Logou ao menos 1x, pode operar
  INATIVO = 'INATIVO',      // Desativado manualmente (bloqueado)
  FERIAS = 'FERIAS',        // Indisponível temporariamente
}

// Novo campo sugerido (se não existir)
interface Funcionario {
  id: string;
  status: FuncionarioStatus;
  terminalOnline?: boolean;      // true quando logado em algum terminal
  ultimoLoginAt?: Date;        // timestamp do último login
  ultimoTerminal?: string;      // 'CAIXA', 'COZINHA', 'GARCOM_APP', etc.
}
```

### 3.3 Pontos técnicos de implementação

#### Backend — Auth/Login (alterar)

**Arquivo:** `backend/src/auth/auth.service.ts` ou `backend/src/modulos/funcionario/funcionario.service.ts`

```typescript
async login(loginDto: LoginDto) {
  // ... validação de credenciais ...
  
  const funcionario = await this.funcionarioRepository.findOne({ 
    where: { email: loginDto.email }
  });
  
  // 1. Atualiza status para ATIVO se estiver PENDENTE
  if (funcionario.status === FuncionarioStatus.PENDENTE) {
    funcionario.status = FuncionarioStatus.ATIVO;
  }
  
  // 2. Marca terminal como online
  funcionario.terminalOnline = true;
  funcionario.ultimoLoginAt = new Date();
  funcionario.ultimoTerminal = this.detectarTerminal(loginDto.userAgent);
  
  await this.funcionarioRepository.save(funcionario);
  
  // 3. Emite evento WebSocket para gestores
  this.funcionariosGateway.emitirFuncionarioOnline({
    funcionarioId: funcionario.id,
    nome: funcionario.nome,
    cargo: funcionario.cargo,
    terminal: funcionario.ultimoTerminal,
    timestamp: funcionario.ultimoLoginAt,
  });
  
  return { accessToken, funcionario };
}
```

#### Backend — WebSocket Gateway (novo ou estender)

**Arquivo:** `backend/src/modulos/funcionario/funcionarios.gateway.ts` (criar se não existir)

```typescript
@WebSocketGateway({ namespace: 'funcionarios' })
export class FuncionariosGateway {
  @WebSocketServer()
  server: Server;
  
  // Evento: funcionário ficou online
  emitirFuncionarioOnline(payload: FuncionarioOnlineEvent) {
    this.server.emit('funcionario.online', payload);
  }
  
  // Evento: funcionário fez logout ou perdeu conexão
  emitirFuncionarioOffline(funcionarioId: string) {
    this.server.emit('funcionario.offline', { funcionarioId, timestamp: new Date() });
  }
  
  // Sala específica por tenant (isolar por tenant)
  entrarSalaTenant(socket: Socket, tenantId: string) {
    socket.join(`tenant:${tenantId}`);
  }
}
```

#### Frontend — Tela de Gestão (listener)

**Arquivo:** `frontend/src/app/(protected)/gestao/funcionarios/page.tsx` ou similar

```typescript
useEffect(() => {
  // Conectar ao namespace de funcionários
  const socket = io('/funcionarios', {
    transports: ['websocket', 'polling'],
  });
  
  // Entrar na sala do tenant atual
  socket.emit('join-tenant', tenantId);
  
  // Listener: funcionário ficou online
  socket.on('funcionario.online', (data) => {
    setFuncionariosAtivos(prev => [...prev, data]);
    toast.info(`${data.nome} entrou no terminal ${data.terminal}`);
  });
  
  // Listener: funcionário saiu
  socket.on('funcionario.offline', (data) => {
    setFuncionariosAtivos(prev => prev.filter(f => f.id !== data.funcionarioId));
  });
  
  // Fetch inicial (fallback/concorrência)
  fetchFuncionariosAtivos();
  
  return () => socket.disconnect();
}, [tenantId]);
```

#### Frontend — Polling de fallback

**Apenas na tela de gestão, se WebSocket falhar:**

```typescript
useEffect(() => {
  if (!socketConnected) {
    // Polling de 10s só quando socket offline
    const interval = setInterval(fetchFuncionariosAtivos, 10000);
    return () => clearInterval(interval);
  }
}, [socketConnected]);
```

### 3.4 Logout / Perda de conexão

**Cenário:** Funcionário fecha o navegador, dá logout, ou perde internet.

**Implementação:**

```typescript
// No gateway, detectar desconexão
@SubscribeMessage('disconnect')
handleDisconnect(socket: Socket) {
  const funcionarioId = socket.data.funcionarioId;
  if (funcionarioId) {
    // Não marca imediatamente como offline — pode ser reconexão rápida
    // Aguardar 30s e verificar se reconectou
    setTimeout(async () => {
      const reconectado = await this.verificarReconexao(funcionarioId);
      if (!reconectado) {
        await this.funcionarioRepository.update(funcionarioId, {
          terminalOnline: false,
        });
        this.emitirFuncionarioOffline(funcionarioId);
      }
    }, 30000);
  }
}
```

---

## 4. Critérios de Aceite (para QA/Dev)

### 4.1 Regra 1 — Onboarding Preparo Primeiro

| ID | Critério | Como testar |
|---|---|---|
| R1.1 | Tenant novo sem ambientes → modal 1º ambiente trava tipo em "Preparo" | Criar tenant, ir em Ambientes, clicar "Adicionar" — verificar dropdown desabilitado |
| R1.2 | Tooltip explicativo aparece no hover do campo bloqueado | Hover no campo Tipo — verificar texto do tooltip |
| R1.3 | Tentativa de burlar via API (POST /ambientes com tipo ATENDIMENTO em tenant vazio) retorna 400 | Chamada curl direta com `tipo: "ATENDIMENTO"` — esperar `400 Bad Request` |
| R1.4 | Após criar 1º ambiente Preparo, segundo ambiente permite qualquer tipo | Criar Cozinha, depois tentar criar Salão — deve permitir |
| R1.5 | Checklist de onboarding mostra passos na ordem correta e com labels específicos | Verificar texto: "Criar ambiente de Preparo: Cozinha/Bar" |

### 4.2 Regra 2 — Auto-ativação no Login

| ID | Critério | Como testar |
|---|---|---|
| R2.1 | Funcionário criado (status PENDENTE) faz login → status vira ATIVO | Criar funcionário, verificar status=PENDENTE no banco, logar, verificar status=ATIVO |
| R2.2 | Ao logar, evento WebSocket `funcionario.online` é emitido | Abrir tela de gestão em outro navegador, logar como funcionário, verificar se gestão recebeu evento |
| R2.3 | Tela de gestão atualiza lista sem F5 | Verificar DOM — nome do funcionário aparece na lista "Online" automaticamente |
| R2.4 | Terminal de Caixa faz fetch inicial de funcionários ativos | Abrir /caixa/terminal — verificar se lista de operadores já vem preenchida |
| R2.5 | Se WebSocket cair, polling de 10s mantém dados atualizados | Matar conection WS, verificar se requisição a cada 10s ocorre |
| R2.6 | Logout marca funcionário como offline após 30s | Dar logout, aguardar 30s, verificar se status sumiu da lista "Online" |

---

## 5. Arquivos a Alterar (Checklist de Implementação)

### Backend

| Arquivo | Mudança |
|---|---|
| `backend/src/modulos/ambiente/ambiente.service.ts` | Validar 1º ambiente = PREPARO |
| `backend/src/modulos/ambiente/dto/create-ambiente.dto.ts` | Garantir que `tipo` é enum válido |
| `backend/src/auth/auth.service.ts` | Atualizar status no login |
| `backend/src/modulos/funcionario/funcionario.service.ts` | Método auxiliar `ativarFuncionario()` |
| `backend/src/modulos/funcionario/entities/funcionario.entity.ts` | Adicionar `terminalOnline?: boolean`, `ultimoLoginAt?: Date`, `ultimoTerminal?: string` |
| `backend/src/modulos/funcionario/funcionarios.gateway.ts` | Criar gateway WebSocket (novo arquivo) |
| `backend/src/modulos/funcionario/funcionario.module.ts` | Registrar gateway no providers |

### Frontend

| Arquivo | Mudança |
|---|---|
| `frontend/src/components/ambiente/ModalAdicionarAmbiente.tsx` | Props `tipoBloqueado` e `tooltip` |
| `frontend/src/app/(protected)/ambientes/page.tsx` | Passar props baseado em `ambientes.length === 0` |
| `frontend/src/app/(protected)/onboarding/page.tsx` ou `checklist/page.tsx` | Reordenar e renomear itens do checklist |
| `frontend/src/app/(protected)/gestao/funcionarios/page.tsx` | Listener WebSocket + polling fallback |
| `frontend/src/context/SocketContext.tsx` ou similar | Adicionar namespace `/funcionarios` |
| `frontend/src/app/(protected)/caixa/terminal/page.tsx` | Fetch inicial de funcionários ativos |
| `frontend/src/app/(protected)/cozinha/page.tsx` | Fetch inicial de funcionários ativos |

---

## 6. Impacto em Telas Existentes

| Tela | Mudança comportamental |
|---|---|
| **Gestão de Ambientes** | Modal 1º ambiente com tipo travado |
| **Onboarding / Tela de Ensino** | Nova ordem de checklist, novos labels |
| **Gestão de Funcionários** | Lista "Online" atualiza em tempo real |
| **Terminal de Caixa** | Ao abrir, já mostra funcionários online |
| **KDS / Gestão de Pedidos** | Ao abrir, já mostra funcionários online |
| **Dashboard Gerencial** | Badge "online" ao vivo nos cards de funcionário |

---

## 7. Notas para o Dev

1. **Não quebrar dados existentes:** A regra do 1º ambiente Preparo só aplica a tenants **novos** (zero ambientes). Tenants existentes não devem ser afetados.

2. **WebSocket — concorrência:** Quando implementar o gateway, lembrar de filtrar por `tenantId` na sala. Gerentes só veem funcionários do seu tenant.

3. **Escalabilidade:** Se houver muitos funcionários online (100+), considerar usar Redis Adapter para WebSocket em múltiplas instâncias do backend.

4. **Fallback obrigatório:** WebSocket pode falhar (firewall, proxy corporativo). O polling de 10s é obrigatório para manter UX funcionando.

5. **Testes:** Criar teste E2E com Cypress/Playwright simulando 2 browsers — um loga, outro vê atualização.

---

## 8. Histórico de Mudanças desta Especificação

| Data | Versão | Autor | Mudança |
|---|---|---|---|
| 2026-05-26 | 1.0 | — | Especificação inicial criada com base em requisitos de operação |

---

## Anexos

### A. Diagrama de sequência — Login com auto-ativação

```mermaid
sequenceDiagram
    participant F as Funcionário (Browser)
    participant B as Backend (NestJS)
    participant DB as PostgreSQL
    participant WS as WebSocket Gateway
    participant G as Gestor (Browser)

    F->>B: POST /auth/login
    B->>DB: SELECT funcionario
    B->>DB: UPDATE status=ATIVO, terminalOnline=true
    B->>WS: emit('funcionario.online', {...})
    B->>F: { accessToken, funcionario }
    WS->>G: evento funcionario.online
    G->>G: Atualiza lista "Online"
```

### B. Diagrama de estado — Funcionário

```
[PENDENTE] --login--> [ATIVO/terminalOnline=true]
[ATIVO] --logout--> [ATIVO/terminalOnline=false]
[ATIVO] --disconnect 30s--> [ATIVO/terminalOnline=false]
[ATIVO] --admin desativa--> [INATIVO]
```
