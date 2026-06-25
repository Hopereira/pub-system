# ADR: Capabilities como Fonte de Verdade para Permissões

**ID:** ADR-2026-06-19-001  
**Data:** 2026-06-19  
**Status:** Aceito  
**Sprint:** 2.0 — Auditoria Completa de Capabilities  
**Autores:** Auditoria técnica do sistema de permissões  
**Revisores:** —

---

## Contexto

O Pub System utilizou historicamente um modelo de controle de acesso baseado em **Roles** (cargos): o decorator `@Roles(Cargo.ADMIN, Cargo.GERENTE)` em cada endpoint define quem pode acessar o quê.

Esse modelo é funcional, mas apresenta um problema estrutural à medida que o sistema cresce:

1. **Proliferação de roles no código:** novos cargos exigem alterações nos controllers.
2. **Falta de vocabulário atômico:** não há linguagem formal para descrever "o que um role pode fazer". A pergunta "GERENTE pode criar produtos?" exige inspecionar o código diretamente.
3. **Documentação desacoplada do código:** `PERMISSOES.md` e `API.md` divergiram do backend em múltiplas oportunidades (detectadas nas Sprints 1.3, 1.5, 1.6).
4. **Impossibilidade de auditoria semântica:** sem uma lista canônica de capabilities, é impossível saber quais ações existem no sistema, quais estão cobertas por testes, ou quais têm representação na UI.

A Sprint 2.0 realizou a primeira auditoria completa dos controllers e produziu o documento `docs/current/CAPABILITIES.md` — o mapa completo de ações atômicas do sistema.

---

## Decisão

**Adotamos capabilities como a camada semântica oficial entre roles e endpoints.**

### O que isso significa

1. **Uma capability é uma ação atômica** sobre um recurso, expressa como `dominio.acao`:
   - `produto.create` — criação de produto
   - `pedido.item.retirar` — garçom retira item do ambiente
   - `caixa.auditoria` — auditoria financeira de caixa

2. **O documento `docs/current/CAPABILITIES.md` é a fonte de verdade** para:
   - quais capabilities existem no sistema
   - quais roles têm acesso a cada capability
   - quais capabilities têm cobertura de testes
   - quais capabilities têm representação na UI

3. **O código (`@Roles(...)` nos controllers) é a implementação** das capabilities — qualquer divergência entre o documento e o código deve ser corrigida no código.

4. **Este documento deve ser atualizado** a cada sprint que modifique endpoints, roles, ou guards.

### O que isso **não** significa

- **Não criamos uma entidade `Capability` no banco de dados.** O sistema continua funcionando com `@Roles` decorators.
- **Não alteramos nenhum guard ou decorator.** A implementação existente permanece intacta.
- **Não criamos um sistema de RBAC dinâmico.** Capabilities são estáticas, definidas no código.
- **Este ADR é de auditoria e documentação.** Nenhuma alteração de comportamento foi feita na Sprint 2.0.

---

## Alternativas Consideradas

### Alternativa A: Continuar com documentação ad-hoc por role

Manter `PERMISSOES.md` como lista de permissões por role, sem mapeamento para endpoints.

**Rejeitada porque:** já provou ser insuficiente — divergências detectadas em 3 sprints consecutivas (1.3, 1.5, 1.6). Não responde perguntas como "quantas actions o sistema tem?" ou "quais estão sem teste?".

### Alternativa B: Implementar RBAC dinâmico com banco de dados

Criar tabelas `capability`, `role_capability`, e verificar permissions em runtime.

**Adiada porque:** alto custo de implementação. O mapeamento de capabilities de forma documental é o passo anterior necessário antes de qualquer implementação dinâmica. Este ADR prepara o terreno para que essa decisão futura seja tomada com base em dados concretos.

### Alternativa C: Usar guards baseados em capabilities (capability-based guards)

Criar um `@RequireCapability('produto.create')` que consulta o mapeamento role→capability.

**Adiada:** consequência natural da Alternativa B. Possível em sprints futuras com base na matriz deste documento.

---

## Consequências

### Positivas

1. **Vocabulário comum:** toda a equipe fala a mesma língua ao discutir permissões.
2. **Auditabilidade:** é possível responder perguntas como "quais capabilities GERENTE tem?" sem inspecionar código.
3. **Base para evolução RBAC:** a matriz de capabilities é o artefato de entrada necessário para qualquer sistema de permissões mais sofisticado.
4. **Divergências visíveis:** ao manter o documento atualizado, divergências entre intenção e implementação ficam explícitas (ver seção 4 do `CAPABILITIES.md`).

### Negativas / Riscos

1. **Custo de manutenção:** o documento precisa ser atualizado manualmente a cada mudança de endpoint ou role. Se não houver disciplina, voltará a divergir do código.
2. **Duplicação de informação:** capabilities são inferidas dos decorators — não são artefatos de primeira classe no código. Isso cria dois artefatos que precisam estar em sincronia.

### Mitigação

- Incluir "atualizar CAPABILITIES.md" como item obrigatório em PRs que modificam controllers, guards ou roles.
- Executar auditoria de capabilities a cada ciclo de sprints maior (ex: a cada 5 sprints).

---

## Capabilities mapeadas: resumo quantitativo

| Domínio | Capabilities públicas | Capabilities autenticadas | Total |
|---|:---:|:---:|:---:|
| Produto | 1 | 5 | 6 |
| Mesa | 1 | 9 | 10 |
| Pedido | 1 | 11 | 12 |
| Comanda | 6 | 8 | 14 |
| Caixa | 0 | 14 | 14 |
| Analytics (avançado) | 0 | 7 | 7 |
| Funcionário | 2 | 10 | 12 |
| Turno | 0 | 7 | 7 |
| Ambiente | 0 | 5 | 5 |
| Cliente | 3 | 4 | 7 |
| Empresa | 0 | 5 | 5 |
| Evento | 2 | 6 | 8 |
| Suporte | 0 | 7 | 7 |
| Avaliação | 1 | 3 | 4 |
| Medalha | 0 | 3 | 3 |
| Ponto de Entrega | 1 | 9 | 10 |
| Página de Evento | 2 | 6 | 8 |
| Auditoria | 0 | 6 | 6 |
| Configurações Tenant | 0 | 3 | 3 |
| **Total** | **20** | **128** | **148** |

> **148 capabilities mapeadas** no total. Deste total, **20 são públicas** (sem autenticação) e **128 são protegidas** (requerem JWT, com ou sem restrição de role).

---

## Divergências identificadas na auditoria

Seis divergências foram formalmente documentadas em `CAPABILITIES.md` seção 4. Nenhuma foi corrigida nesta sprint (Sprint 2.0 é estritamente de auditoria).

As mais críticas para ação futura:

| Prioridade | Divergência | Ação Futura |
|---|---|---|
| 🔴 Alto | `AuditController` sem `@Roles` — qualquer autenticado lê logs | Adicionar `@Roles(ADMIN, GERENTE)` |
| 🟡 Médio | `GERENTE` não pode listar ambientes | Adicionar GERENTE em `GET /ambientes` |
| 🟡 Médio | `GET /caixa/aberto` exclui GERENTE na sobrescrita de roles | Verificar e corrigir se necessário |

---

## Referências

- `docs/current/CAPABILITIES.md` — documento oficial de capabilities (gerado nesta sprint)
- `docs/current/PERMISSOES.md` — matriz de permissões por role (atualizada na Sprint 1.6)
- `docs/adr/2026-06-19-gerente-supervisor-operacional.md` — persona GERENTE
- `docs/adr/2026-06-19-super-admin-plataforma.md` — persona SUPER_ADMIN
- `docs/adr/2026-06-19-bartender-subtipo-preparo.md` — persona BARTENDER
- `backend/src/auth/guards/roles.guard.ts` — implementação do guard de roles
- `backend/src/auth/decorators/roles.decorator.ts` — decorator `@Roles`
