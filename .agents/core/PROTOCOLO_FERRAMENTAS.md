# Protocolo de Ferramentas para Agentes do PubSystem

Documento permanente para definir o papel das ferramentas de IA, busca, análise, testes e inspeção.

O objetivo é impedir que qualquer agente trate ferramenta auxiliar, memória, documentação ou impressão visual como fonte absoluta da verdade.

## Regra Fundamental

A verdade operacional do PubSystem resulta do cruzamento:

```text
documentação
+ código atual
+ testes
+ E2E
+ runtime
+ produção
```

Quando as fontes divergem, registrar a divergência e aplicar a regra mais restritiva.

## Hierarquia Oficial de Evidência

A autoridade depende da pergunta.

Exemplos:

- Para “qual é a API oficial do Playwright?”, Context7 ou a documentação oficial pode superar o código do PubSystem.
- Para “o PubSystem usa corretamente Playwright?”, a evidência necessária é código/teste/runtime do PubSystem.
- Para “o serviço funciona em produção?”, runtime e jornada real superam documentação, memória e CI.

| Nível | Fonte | Uso |
|---|---|---|
| 1 | Runtime/produção diretamente observado | Maior autoridade quando observado de forma segura e read-only ou durante operação autorizada. |
| 2 | E2E reproduzível, especialmente Playwright | Prova jornada real com ações e resultado verificável. |
| 3 | Integration test | Prova integração entre componentes reais. |
| 4 | Unit test | Prova comportamento local de unidade. |
| 5 | Código atual de `origin/main` | Fonte versionada do que será ou foi integrado. |
| 6 | Graphify / Serena | Evidência estrutural e semântica. Não substitui código/teste/runtime. |
| 7 | Context7 | Fonte oficial atual para bibliotecas externas. Não prova implementação local. |
| 8 | Documentação atual PubSystem | Hipóteses, decisões e estado declarado. Deve ser confrontada. |
| 9 | Codebase Memory | Contexto histórico e decisões anteriores. Deve ser confirmado no código atual. |
| 10 | Documentação histórica | Útil para investigação; não é prova do estado atual. |

## Status Padronizados

Use exatamente estes status em auditorias e certificações:

```text
✅ COMPROVADO FUNCIONANDO
IMPLEMENTADO, NÃO COMPROVADO EM PRODUÇÃO
PARCIAL
MOCK / PLACEHOLDER / STUB
COMPROVADO QUEBRADO
⚫ DOCUMENTADO, NÃO ENCONTRADO
BACKEND SEM FRONTEND
FRONTEND SEM BACKEND REAL
⚪ NÃO COMPROVADO
```

Não usar “100%”, “pronto”, “estável” ou “certificado” sem evidência compatível.

## Codex

Usar para:

- coordenar investigação;
- ler documentação;
- navegar no repositório;
- editar código/documentação quando autorizado;
- executar testes;
- analisar diffs;
- produzir relatórios;
- preparar commits/PRs quando autorizado.

Não pode ser usado como evidência:

```text
Codex acha que funciona
```

Codex é operador/orquestrador, não fonte da verdade.

## Disponibilidade de Ferramentas

Toda ferramenta mencionada neste protocolo deve ser classificada no início da tarefa, quando relevante:

```text
DISPONÍVEL
NÃO DISPONÍVEL
NÃO VERIFICADO
```

Uma IA futura não deve inventar execução de uma ferramenta apenas porque ela está documentada. Antes de usá-la, verificar disponibilidade real no ambiente atual. Se não estiver disponível, usar alternativa prevista ou registrar:

```text
NÃO EXECUTADO
```

## Codebase Memory

Usar para:

- recuperar decisões anteriores;
- encontrar contexto histórico;
- localizar razões de decisões arquiteturais;
- recuperar bugs já investigados.

Regra:

```text
Codebase Memory ≠ fonte final da verdade
```

Toda informação recuperada deve ser confirmada no código atual, em testes, ou em produção quando aplicável.

Memória recuperada deve registrar origem/data quando disponível. Se uma decisão histórica divergir de `origin/main`, classificar:

```text
MEMÓRIA HISTÓRICA — NÃO APLICÁVEL AO ESTADO ATUAL
```

## Graphify

Usar para:

- mapa de dependências;
- arquitetura;
- fluxo entre módulos;
- impacto de alteração;
- frontend → backend;
- controllers → services → repositories;
- referências cruzadas.

Regra crítica:

- nunca tratar Graphify antigo como representação garantida do código atual;
- confirmar se `graphify-out/graph.json` existe e sobre qual baseline foi gerado quando isso for relevante;
- registrar SHA, branch e data do grafo em auditorias;
- artefato Graphify sem commit SHA, branch e data não pode receber status de mapa atual da aplicação;
- se o grafo foi gerado sobre branch divergente, regenerar sobre baseline limpo antes de auditoria importante;
- dirty files em `graphify-out/` não são, sozinhos, motivo para ignorar a ferramenta.

## Serena

Usar para:

- localizar símbolos;
- localizar referências;
- callers/callees;
- navegar semanticamente;
- investigar controllers/services;
- encontrar decorators;
- identificar uso de repositories;
- realizar alterações pequenas e precisas quando autorizado.

Preferência:

```text
Serena > busca textual indiscriminada
```

quando o símbolo ou arquivo de código for conhecido.

## Context7

Usar para consultar documentação oficial atual de:

- Next.js;
- React;
- NestJS;
- TypeORM;
- PostgreSQL;
- Redis;
- BullMQ;
- Socket.IO;
- Axios;
- Playwright;
- Docker;
- bibliotecas relevantes.

Obrigatório quando o comportamento depender de:

- versão específica;
- configuração;
- API externa;
- comportamento de framework;
- mudança recente de biblioteca.

Context7 pode ser autoridade sobre a biblioteca. Não prova que o PubSystem implementou corretamente aquela biblioteca.

## Playwright

Usar para provar jornadas reais:

- login;
- permissões;
- personas;
- multi-sessão;
- reload;
- navegação;
- formulários;
- operações;
- erros;
- loading;
- empty states;
- planos;
- FeatureGate;
- jornadas públicas;
- WebSocket quando observável;
- responsividade básica;
- smoke de frontend.

Regra:

```text
Página carregou ≠ jornada funciona
```

Playwright deve testar ações e resultados.

Registrar sempre o ambiente da execução:

```text
local
CI
staging
produção controlada
```

Playwright local não prova jornada de produção. Para declarar produção comprovada, usar produção controlada autorizada ou evidência operacional equivalente.

## OmniParser

Usar para inspeção visual:

- componentes invisíveis;
- overflow;
- modal cortado;
- texto sobreposto;
- elementos fora da viewport;
- hierarquia visual;
- inconsistências perceptíveis.

Não pode concluir:

```text
backend funciona
analytics está correto
billing está correto
```

apenas porque o valor aparece na tela.

Toda evidência visual deve registrar:

- rota/superfície;
- viewport, por exemplo `390x844`, `768x1024`, `1366x768`, `1440x900`;
- estado da tela;
- ambiente.

Captura visual sem viewport e contexto da rota é evidência incompleta.

## UI UX Pro Max

Usar para:

- UX profissional;
- hierarquia;
- arquitetura da informação;
- consistência;
- densidade;
- feedback ao usuário;
- clareza;
- experiência por persona;
- desktop/mobile.

Prioridade: usar depois de a jornada estar funcionalmente comprovada.

Ao registrar evidência visual/UX, incluir viewport, persona, rota e estado testado.

## Impeccable

Preservar as regras do skill local.

Antes de usar comando do skill:

```bash
node .agents/skills/impeccable/scripts/context.mjs
```

Depois ler a documentação específica.

Ordem recomendada:

```text
audit
↓
harden
↓
adapt
↓
critique
↓
optimize
↓
polish
```

Não usar `delight`, `animate`, `overdrive` ou similares antes de fechar riscos funcionais prioritários.

## Fluxo Padrão de Microsprint

```text
STATUS
  ↓
.agents
  ↓
baseline Git
  ↓
Codebase Memory
  ↓
Graphify
  ↓
Serena
  ↓
Context7 quando necessário
  ↓
código real
  ↓
análise ponta a ponta
  ↓
menor alteração segura
  ↓
lint/typecheck/test/build
  ↓
Playwright
  ↓
OmniParser quando UI
  ↓
UI UX Pro Max / Impeccable quando aplicável
  ↓
Graphify pós-mudança quando necessário
  ↓
git diff
  ↓
PR/CI
  ↓
produção apenas quando autorizado
  ↓
smoke
  ↓
documentação
```

## Classificação de Afirmações Documentais

Toda afirmação importante encontrada em documentação deve ser classificada:

```text
CONFIRMADA
DESATUALIZADA
PARCIAL
HISTÓRICA
NÃO COMPROVADA
CONFLITANTE
```

Exemplo:

```text
Documento: deploy backend automático em push main.
Workflow atual: deploy backend exige workflow_dispatch + deploy_strategy=blue-green.
Resultado: DESATUALIZADA.
```
