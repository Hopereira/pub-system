# Auditoria de Personas e Casos de Uso - Pub System

> ⚠️ **Documento histórico de auditoria (Sprint 1.3, 2026-06-19).**  
> As divergências identificadas aqui foram **resolvidas** nas Sprints 1.4 e 1.5:  
> - GERENTE removido de criar/editar produto e mesa (Sprint 1.5).  
> - TabBar mobile corrigida para não mostrar link administrativo ao GERENTE (Sprint 1.4).  
> - Documentação oficial atualizada na Sprint 1.6.  
> Este arquivo é mantido por valor histórico. **Não usar como referência de permissões atuais.**  
> Fonte de verdade atual: `docs/current/PERMISSOES.md`, `docs/personas/personas-e-casos-de-uso.md`.

**Data:** 2026-06-19  
**Arquivo auditado:** `docs/personas/personas-e-casos-de-uso.md`  
**Objetivo:** analisar se as personas documentadas representam o que o sistema realmente tem hoje e o que deveriam representar funcionalmente.  
**Fontes verificadas:** matriz oficial de permissões, enum `Cargo`, guards de role/sessão, sidebar, redirecionamento de login, controllers de pedidos, comandas, caixa, funcionários, suporte, LGPD e leads.

---

## 1. Veredito Executivo

O documento atual está correto no desenho macro: identifica os cargos principais, separa personas públicas e reconhece `COZINHA` como alias legado de `COZINHEIRO`.

O que falta é uma camada mais precisa entre:

- **Cargo técnico**: valor usado em JWT, backend e banco (`ADMIN`, `GARCOM`, etc.).
- **Persona operacional**: papel real no dia a dia do estabelecimento.
- **Área de navegação**: tela inicial e menus disponíveis.
- **Capacidade transversal**: coisas comuns a todos os funcionários autenticados, como perfil e suporte.
- **Persona pública**: cliente, visitante, titular LGPD e prospect sem sessão de funcionário.

O principal risco é a documentação virar uma lista bonita de cargos, mas não orientar decisões de produto, permissão e teste. Para ser fonte funcional forte, ela precisa registrar lacunas entre matriz, backend e frontend.

---

## 2. O Que Existe Hoje

### 2.1 Cargos reais do sistema

O enum técnico atual tem:

| Cargo | Existe no backend | Existe no frontend | Observação |
|---|---:|---:|---|
| `SUPER_ADMIN` | Sim | Sim | Escopo plataforma; `RolesGuard` dá bypass global em rotas com `@Roles`. |
| `ADMIN` | Sim | Sim | Dono/admin do tenant. |
| `GERENTE` | Sim | Sim | Supervisão, mas há divergências entre matriz, backend e menu. |
| `CAIXA` | Sim | Sim | Operação financeira e comanda. |
| `GARCOM` | Sim | Sim | Atendimento e pedidos. |
| `COZINHEIRO` | Sim | Sim | Preparo. |
| `COZINHA` | Sim | Sim | Alias legado; deve ser tratado como `COZINHEIRO`. |
| `BARTENDER` | Sim | Sim | Preparo de bar/bebidas. |

### 2.2 Personas públicas reais

O sistema tem fluxos públicos para:

| Persona pública | Evidência funcional | Observação |
|---|---|---|
| Cliente via QR/portal | Comanda pública, pedido público, portal cliente, recuperação de comanda | Persona real e importante. |
| Cliente de evento/entrada | Páginas `/evento/:id` e `/entrada/:eventoId` | Deve ser separada do cliente comum quando houver cobrança/entrada. |
| Titular LGPD | Central de privacidade e `POST /privacy-requests` | Persona real. |
| Visitante público | Landing, ajuda, documentação, status público, legais | Persona real. |
| Prospect/lead comercial | Landing e primeiro acesso; lead gerenciado por Super Admin | Existe parcialmente. A criação pública direta de lead não está exposta no controller de leads; parece ocorrer via provisionamento/onboarding. |

### 2.3 Capacidades transversais

Existem fluxos que não pertencem a uma persona específica:

| Capacidade | Quem tem hoje | Observação |
|---|---|---|
| Perfil próprio | Funcionário autenticado | Backend permite buscar/editar perfil próprio e alterar senha sem `@Roles`. |
| Upload de foto própria | Funcionário autenticado | Sem distinção por cargo. |
| Suporte tenant | Qualquer funcionário autenticado do tenant | Controller `support` exige JWT, mas não restringe cargo; sidebar também mostra suporte para todos os cargos tenant. |
| Notificações de suporte tenant | Qualquer funcionário autenticado do tenant | Mesmo escopo do suporte. |
| Turno/check-in operacional | `CAIXA`, `GARCOM`, `COZINHEIRO`, `COZINHA`, `BARTENDER` | `ADMIN`, `GERENTE`, `SUPER_ADMIN` não dependem da regra operacional. |

---

## 3. O Que Cada Persona Realmente Deve Ser

### 3.1 Super Admin

**Deve ser:** operador da plataforma SaaS, suporte avançado e governança multi-tenant.

**Deve fazer**

- Operar tenants, planos, pagamentos, leads, suporte, incidentes, backups e auditoria.
- Ver e agir globalmente com trilha de auditoria.
- Ter visão de saúde da plataforma e riscos operacionais.
- Acessar dados cross-tenant somente quando a ação exigir.

**Não deve ser**

- Um funcionário operacional de tenant.
- Um substituto cotidiano de garçom, caixa ou cozinha.

**O que tem hoje**

- Bypass no `RolesGuard` para rotas com `@Roles`.
- Múltiplas áreas `/super-admin`.
- Controllers com checagem manual `user.cargo !== 'SUPER_ADMIN'` para módulos sensíveis.

**O que falta**

- Documentar explicitamente que `SUPER_ADMIN` é persona de plataforma, não de tenant.
- Definir quando o bypass global é aceitável e quando deve haver checagem manual.
- Garantir que ações globais registrem tenant, ator e justificativa.

---

### 3.2 Admin do Tenant

**Deve ser:** dono ou administrador responsável pela configuração e gestão do estabelecimento.

**Deve fazer**

- Configurar empresa, funcionários, ambientes, mesas, cardápio, eventos, páginas públicas, pontos de entrega e plano.
- Supervisionar operação e finanças.
- Abrir chamados de suporte e tratar solicitações LGPD do próprio tenant.
- Executar ações sensíveis dentro do próprio tenant.

**Não deve ser**

- Operador global da plataforma.
- Usuário com acesso a outros tenants.

**O que tem hoje**

- Entrada em `/dashboard`.
- Menu administrativo completo.
- Backend permite criar/editar/deletar funcionários, exceto `SUPER_ADMIN`.
- Acesso a módulos de pagamento do tenant, plano, backup/exportação e mídias conforme feature.

**O que falta**

- A regra anti-elevação precisa ficar mais explícita no código: o controller captura `actorCargo`, mas o service atual não usa esse contexto.
- A matriz diz que `SUPER_ADMIN` pode criar qualquer role, mas o service bloqueia sempre criação de `SUPER_ADMIN`. Isso é uma divergência documental/implementação.
- Separar no documento "Admin dono" de "Admin operacional" se o produto permitir mais de um `ADMIN` por tenant.

---

### 3.3 Gerente

**Deve ser:** supervisor operacional com poder de acompanhar e corrigir operação, sem controlar a administração sensível.

**Deve fazer**

- Ver dashboard, pedidos, comandas, mesas, clientes, produtos e relatórios.
- Atuar em caixa quando autorizado.
- Supervisionar gargalos, entregas e preparo.
- Abrir chamado de suporte.

**Não deve fazer**

- Criar funcionário.
- Alterar cargo.
- Alterar dados sensíveis da empresa.
- Gerenciar plano/pagamentos/plataforma.

**O que tem hoje**

- Backend permite `GERENTE` em pedidos, comandas, analytics, turnos, listagem de funcionários, clientes, produtos e algumas ações de mesa/produto.
- Dashboard e caixa aparecem para `GERENTE`.
- Checklist/ajuda admin também considera `GERENTE`.

**O que falta**

- UI não expõe algumas capacidades que a matriz/backend indicam para gerente. Exemplo: menu "Gerir Mesas" e "Gerir Cardápio" aparecem só para `ADMIN`, mas backend/matriz permitem gerente criar/editar mesa/produto.
- Documento precisa decidir o que é desejado: gerente realmente edita mesa/produto ou apenas consulta/supervisiona?
- Criar cobertura E2E própria para `GERENTE`; hoje a cobertura principal documentada não inclui essa persona.

---

### 3.4 Caixa

**Deve ser:** operador financeiro do atendimento, responsável por caixa, comandas e pagamentos.

**Deve fazer**

- Abrir e fechar caixa.
- Consultar comanda, cliente e mesa.
- Fechar comanda e registrar pagamento.
- Consultar histórico e relatórios próprios.
- Fazer sangria/suprimento quando permitido.
- Reportar problema ao suporte.

**Não deve fazer**

- Administrar cardápio, funcionários, empresa, plano ou tenant.
- Criar pedido como fluxo principal.
- Cancelar pedido ou executar ações de preparo.

**O que tem hoje**

- Entrada em `/caixa`.
- Controller de caixa tem classe `@Roles(ADMIN, GERENTE, CAIXA)`.
- Algumas rotas de contexto, como `GET /caixa/aberto`, incluem cargos operacionais além de caixa.
- `CAIXA` lista pedidos e comandas, mas sem criar/cancelar pedido.

**O que falta**

- Documentar que algumas permissões de caixa para outros cargos são "consulta de contexto", não capacidade financeira completa.
- E2E cobre `CAIXA`, mas falta cenário financeiro completo com abertura, venda, fechamento e relatório.

---

### 3.5 Garçom

**Deve ser:** operador de atendimento ao cliente.

**Deve fazer**

- Abrir comanda.
- Criar pedido.
- Consultar mesas/mapa/cardápio.
- Retirar item pronto, marcar entregue ou deixar no ambiente.
- Acompanhar pedidos prontos.
- Gerar QR Code de recuperação/comanda.
- Reportar problema ao suporte.

**Não deve fazer**

- Fechar comanda.
- Operar caixa financeiro.
- Gerenciar funcionários, plano, empresa ou cardápio.
- Cancelar/deletar pedido.

**O que tem hoje**

- Entrada em `/garcom`.
- Backend permite criar pedido, pedido pelo garçom, atualizar alguns status, retirar item, marcar entregue e deixar no ambiente.
- UI tem área de garçom, mapa, QR Code, ranking e pedidos prontos.
- Analytics/ranking inclui `GARCOM` em rotas específicas.

**O que falta**

- Documento atual não destaca "retirar item", "deixar no ambiente" e "marcar entregue", que são casos de uso centrais no backend.
- E2E deveria cobrir o fluxo Garçom -> Cozinha -> Garçom entrega.

---

### 3.6 Cozinheiro / Cozinha

**Deve ser:** operador de preparo de alimentos.

**Deve fazer**

- Ver fila de pedidos do ambiente de preparo.
- Iniciar preparo.
- Marcar item como pronto.
- Consultar detalhes mínimos necessários do pedido.
- Reportar problema ao suporte.

**Não deve fazer**

- Criar pedido.
- Abrir/fechar comanda.
- Operar caixa.
- Ver dados financeiros e administrativos.

**O que tem hoje**

- `COZINHA` e `COZINHEIRO` existem, com normalização.
- Entrada em `/cozinha` ou painel por `ambienteId`.
- Backend permite listar pedidos, buscar pedido e atualizar status de item.
- Sidebar filtra painéis de preparo pelo `ambienteId` quando existe.

**O que falta**

- Remover gradualmente `COZINHA` do uso novo e manter só como compatibilidade.
- E2E cobre `COZINHEIRO`, mas não valida bem ambiente específico, visibilidade por ambiente e ação de marcar pronto.
- Documento deve tratar `COZINHA` como alias técnico, não persona separada.

---

### 3.7 Bartender

**Deve ser:** operador de preparo de bebidas/bar.

**Deve fazer**

- Ver fila de bebidas ou itens do ambiente bar.
- Atualizar status de preparo.
- Marcar item pronto.
- Reportar problema ao suporte.

**Não deve fazer**

- Operar caixa.
- Abrir/fechar comanda.
- Criar pedido.
- Gerenciar cardápio ou empresa.

**O que tem hoje**

- Existe no enum, frontend e sidebar.
- Compartilha roles de preparo com `COZINHEIRO`.
- Está em `ROLES_PREPARO` e `ROLES_OPERACIONAIS`.

**O que falta**

- Não há seed E2E nem variáveis `E2E_BARTENDER_*`.
- Não há teste E2E dedicado.
- A documentação deve decidir se `BARTENDER` é persona separada ou subtipo de "Preparo".

---

### 3.8 Cliente via QR / Portal

**Deve ser:** consumidor final usando o celular sem login de funcionário.

**Deve fazer**

- Abrir comanda pública.
- Recuperar comanda por código ou CPF.
- Ver comanda, total, itens e status.
- Criar pedido público.
- Alterar local/ponto de entrega quando permitido.
- Acessar cardápio público vinculado à comanda.

**Não deve fazer**

- Ver dados de outros clientes.
- Acessar endpoints administrativos.
- Ver dados internos de tenant, funcionário, caixa ou auditoria.

**O que tem hoje**

- Rotas públicas de comanda, recuperação, pedido cliente, mesas livres, pontos de entrega, eventos e páginas públicas.
- Portal cliente e cardápio público por comanda.

**O que falta**

- E2E completo com seed público.
- Documento deve separar cliente "mesa/comanda comum" de cliente "evento/entrada", porque a jornada e dados coletados podem variar.
- Regras de segurança pública precisam ser explícitas: mínimo de PII, escopo por comanda, rate limit quando aplicável.

---

### 3.9 Cliente de Evento / Entrada

**Deve ser:** cliente público que entra por página de evento, podendo haver valor de entrada/couvert.

**Deve fazer**

- Acessar evento público.
- Informar dados necessários para entrada/comanda.
- Abrir comanda associada ao evento.
- Recuperar comanda.

**Não deve fazer**

- Acessar gestão de agenda/evento.
- Alterar dados do evento.

**O que tem hoje**

- Frontend tem `/evento/:id` e `/entrada/:eventoId`.
- Backend tem eventos públicos e páginas públicas.

**O que falta**

- Persona não está separada no documento atual.
- Casos de pagamento/entrada precisam ficar definidos se o produto cobra entrada/couvert.

---

### 3.10 Titular LGPD

**Deve ser:** pessoa que exerce direitos sobre dados pessoais.

**Deve fazer**

- Enviar solicitação de privacidade pública.
- Ler política de privacidade e cookies.
- Receber protocolo e prazo.

**Não deve fazer**

- Obter dados sem verificação de identidade.
- Acessar área administrativa.

**O que tem hoje**

- `POST /privacy-requests` público com rate limit.
- Admin e Super Admin listam/atualizam solicitações via `admin/privacy-requests`.

**O que falta**

- Documento atual não deixa claro que `ADMIN` do tenant participa do tratamento LGPD do próprio tenant.
- Definir fluxo de validação de identidade antes de cumprir acesso/exclusão/correção.

---

### 3.11 Prospect / Lead Comercial

**Deve ser:** interessado em contratar ou iniciar teste.

**Deve fazer**

- Ver planos.
- Iniciar primeiro acesso/onboarding.
- Aceitar termos e consentimento LGPD.
- Gerar tenant/lead no fluxo de provisionamento.

**Não deve fazer**

- Acessar dashboard antes de autenticação/provisionamento.
- Ver leads de outros prospects.

**O que tem hoje**

- Landing mostra planos e chama `/primeiro-acesso`.
- Serviço de leads exige consentimento LGPD.
- Controller de leads é apenas para `SUPER_ADMIN`; criação pública direta de lead não aparece nesse controller.

**O que falta**

- Documentar o fluxo real de criação de lead: formulário público, provisionamento ou ambos.
- Se houver lead público planejado, falta controller/rota pública explícita ou documentação do endpoint que chama `CommercialLeadService.create`.

---

### 3.12 Visitante Público

**Deve ser:** usuário sem relação operacional, consultando marketing, documentação, status e legal.

**Deve fazer**

- Ver landing, ajuda, documentação, status público e páginas legais.
- Iniciar primeiro acesso/contratação.

**Não deve fazer**

- Acessar dados de operação.
- Ver tokens/secrets/dados internos.

**O que tem hoje**

- Páginas públicas existem.
- E2E público valida parte de status/login sem credenciais.

**O que falta**

- Checklist explícito de exposição pública: sem tokens, sem IDs internos sensíveis, sem PII.

---

## 4. Divergências Encontradas

### D1 - Matriz diz que `SUPER_ADMIN` pode criar qualquer role, mas service bloqueia `SUPER_ADMIN`

**Severidade:** Alta documental/permite decisão errada  
**Onde aparece:** matriz de permissões vs `FuncionarioService.create`.

**Situação atual**

- Matriz: `SUPER_ADMIN` pode criar qualquer role.
- Controller: `POST /funcionarios` aceita `ADMIN` e `SUPER_ADMIN`.
- Service: bloqueia sempre `cargo === SUPER_ADMIN`.
- `actorCargo` é capturado no controller, mas não é usado no service.

**Recomendação**

Decidir uma das duas regras:

- Regra A: `SUPER_ADMIN` nunca é criado pelo fluxo comum de funcionários. Documentar isso e remover "qualquer role" da matriz.
- Regra B: `SUPER_ADMIN` pode criar `SUPER_ADMIN`. Então o service precisa receber ator/contexto e auditar a criação.

---

### D2 - Gerente tem permissões no backend que a UI não expõe claramente

**Severidade:** Média  
**Onde aparece:** matriz/backend vs sidebar.

**Situação atual**

- Matriz permite gerente criar/editar mesa e produto.
- Backend de `mesa` e `produto` inclui `GERENTE` em rotas de criação/edição.
- Sidebar mostra "Gerir Mesas" e "Gerir Cardápio" apenas para `ADMIN`.

**Recomendação**

Definir se gerente deve realmente editar mesa/cardápio. Se sim, liberar navegação e E2E. Se não, restringir backend e atualizar matriz.

---

### D3 - Suporte é documentado como Admin/Gerente/Super Admin, mas hoje é mais amplo

**Severidade:** Média  
**Onde aparece:** documento atual vs controller/sidebar.

**Situação atual**

- Controller tenant de suporte aceita qualquer usuário autenticado do tenant.
- Sidebar mostra suporte para `ADMIN`, `GERENTE`, `GARCOM`, `CAIXA`, `COZINHA`, `COZINHEIRO`, `BARTENDER`.

**Recomendação**

Atualizar documento: "Todo funcionário autenticado pode reportar problema; Admin/Gerente acompanham contexto operacional; Super Admin atende globalmente".

---

### D4 - Caixa aberto é acessível por vários cargos, mas isso não significa permissão financeira

**Severidade:** Baixa/Média  
**Onde aparece:** `GET /caixa/aberto`.

**Situação atual**

- Rota inclui `ADMIN`, `CAIXA`, `GARCOM`, `COZINHEIRO`, `COZINHA`, `BARTENDER`.
- Isso parece ser consulta de contexto de turno/caixa, não operação financeira completa.

**Recomendação**

Documentar como "consulta técnica de contexto" para evitar interpretar que garçom/cozinha operam caixa.

---

### D5 - Persona Cliente de Evento está misturada com Cliente QR

**Severidade:** Baixa funcional, média para produto  
**Onde aparece:** documento atual.

**Situação atual**

- Cliente QR/comanda e cliente de evento/entrada são fluxos públicos diferentes.
- `/evento/:id` e `/entrada/:eventoId` sugerem jornadas distintas.

**Recomendação**

Separar em duas personas públicas:

- Cliente de mesa/comanda.
- Cliente de evento/entrada.

---

### D6 - `BARTENDER` existe no sistema, mas não tem cobertura E2E

**Severidade:** Média  
**Onde aparece:** enum/sidebar vs E2E.

**Situação atual**

- Existe `BARTENDER` no enum, frontend e permissões.
- Não há variáveis `E2E_BARTENDER_*` nem seed E2E.

**Recomendação**

Criar seed e smoke mínimo para bartender ou documentar que ele é subtipo coberto indiretamente por `COZINHEIRO`.

---

### D7 - `GERENTE` não tem cobertura E2E dedicada

**Severidade:** Média  
**Onde aparece:** matriz/documento vs E2E.

**Situação atual**

- Persona importante de supervisão.
- E2E documentado cobre Admin, Garçom, Caixa, Cozinheiro, Super Admin e Cliente pendente.

**Recomendação**

Criar `E2E_GERENTE_EMAIL/PASSWORD`, seed e smoke para validar:

- Acesso ao dashboard.
- Bloqueio a funcionários/plano/pagamentos se essa for a regra.
- Acesso a relatórios/supervisão.
- Não elevação de privilégio.

---

### D8 - Cliente público ainda não tem fluxo E2E completo

**Severidade:** Alta para produto público  
**Onde aparece:** documentação E2E e rotas públicas.

**Situação atual**

- Documento E2E já marca cliente QR como pendente por falta de seed.
- Cliente público é parte central do produto.

**Recomendação**

Criar seed pública com:

- Tenant demo.
- Página pública/evento.
- Mesa/ponto de entrega.
- Produto ativo.
- Comanda aberta.

Depois cobrir:

- Abrir comanda.
- Criar pedido público.
- Recuperar comanda.
- Ver status/total.

---

## 5. O Que Falta no Documento Atual

### Conteúdo faltante

- Explicar diferença entre cargo técnico, persona funcional e área de navegação.
- Registrar capacidades transversais: perfil próprio, senha, suporte, notificações e turno.
- Separar cliente de comanda e cliente de evento.
- Documentar que suporte tenant é para todos os funcionários autenticados.
- Registrar que `COZINHA` é legado e não deve ser persona nova.
- Explicitar que `BARTENDER` é subtipo de preparo, salvo decisão de produto contrária.
- Incluir "o que a persona não deve fazer" em todas as personas.
- Incluir lacunas E2E por persona.
- Incluir divergências conhecidas entre matriz, backend e frontend.

### Conteúdo a ajustar

- Super Admin: deixar claro que é plataforma, não funcionário de tenant.
- Admin: esclarecer regra de criação de `SUPER_ADMIN`.
- Gerente: decidir se edita mesa/produto ou só supervisiona.
- Caixa: separar consulta de contexto de operação financeira.
- Garçom: incluir retirada, entrega e deixado no ambiente.
- Cliente: incluir criação de pedido público e cardápio público.
- Prospect: esclarecer se lead é criado por formulário público ou só pelo provisionamento.

---

## 6. Modelo Recomendado de Personas

Use esta classificação como referência para a próxima versão do documento:

| Grupo | Persona recomendada | Cargo/identificador | Tipo |
|---|---|---|---|
| Plataforma | Super Admin | `SUPER_ADMIN` | Autenticada global |
| Tenant gerencial | Admin do Tenant | `ADMIN` | Autenticada tenant |
| Tenant gerencial | Gerente Operacional | `GERENTE` | Autenticada tenant |
| Tenant operacional | Caixa | `CAIXA` | Autenticada tenant |
| Tenant operacional | Garçom | `GARCOM` | Autenticada tenant |
| Tenant preparo | Cozinheiro | `COZINHEIRO` / `COZINHA` legado | Autenticada tenant |
| Tenant preparo | Bartender | `BARTENDER` | Autenticada tenant |
| Público cliente | Cliente de Mesa/Comanda | Comanda pública | Público |
| Público cliente | Cliente de Evento/Entrada | Evento/entrada pública | Público |
| Público legal | Titular LGPD | Solicitação de privacidade | Público |
| Público comercial | Prospect/Lead | Lead/onboarding | Público/comercial |
| Público geral | Visitante | Sem identidade | Público |

---

## 7. Matriz Resumida do Estado Atual

| Persona | Documento atual | Backend | Frontend | E2E | Status |
|---|---:|---:|---:|---:|---|
| Super Admin | Sim | Sim | Sim | Sim | Adequada, com ajuste de regra de criação de `SUPER_ADMIN`. |
| Admin | Sim | Sim | Sim | Sim | Adequada. |
| Gerente | Sim | Sim | Parcial | Não dedicado | Precisa decisão sobre edição de mesa/produto e cobertura E2E. |
| Caixa | Sim | Sim | Sim | Sim | Adequada, precisa explicitar consultas técnicas. |
| Garçom | Sim | Sim | Sim | Sim | Adequada, faltam casos de entrega/retirada no doc. |
| Cozinheiro | Sim | Sim | Sim | Sim | Adequada, falta reforçar `COZINHA` legado. |
| Bartender | Sim | Sim | Sim | Não | Persona existe, mas sem validação dedicada. |
| Cliente QR | Sim | Sim | Sim | Pendente | Precisa seed e fluxo E2E. |
| Cliente Evento | Misturado | Sim | Sim | Pendente | Deve virar persona própria. |
| Titular LGPD | Sim | Sim | Sim | Parcial/não dedicado | Precisa fluxo de validação documentado. |
| Prospect/Lead | Sim | Parcial | Sim | Não | Precisa documentar criação real do lead. |
| Visitante | Sim | Sim | Sim | Parcial | Adequada. |

---

## 8. Prioridades Recomendadas

### P0 - Corrigir fonte de verdade

- Decidir regra final de criação de `SUPER_ADMIN`.
- Corrigir matriz/documento ou implementação para não divergirem.

### P1 - Ajustar documento de personas

- Separar cargo técnico, persona e capacidades transversais.
- Adicionar Cliente de Evento como persona.
- Atualizar suporte como recurso de todos os funcionários autenticados.
- Documentar lacunas e restrições por persona.

### P2 - Fechar lacunas de produto/teste

- Criar E2E para `GERENTE`.
- Criar E2E ou decisão formal para `BARTENDER`.
- Criar seed e E2E para Cliente QR/portal.
- Validar UI do gerente contra decisão de permissões.

### P3 - Endurecer implementação

- Passar contexto do ator para criação/edição de funcionário.
- Auditar mudanças de cargo com `actor`, `target`, `cargoAnterior`, `cargoNovo`, `tenantId` e timestamp.
- Revisar rotas onde `SUPER_ADMIN` entra por bypass automático para garantir que a ação global é desejada.

---

## 9. Próxima Versão Sugerida do Documento Principal

O arquivo `personas-e-casos-de-uso.md` deve ser revisado com esta estrutura:

1. Conceitos: cargo técnico, persona, escopo e capacidade transversal.
2. Personas autenticadas por grupo: plataforma, gerencial, operacional, preparo.
3. Personas públicas por jornada: comanda, evento, LGPD, prospect, visitante.
4. Para cada persona:
   - Objetivo
   - Entrada principal
   - O que faz
   - O que não faz
   - Dados que acessa
   - Módulos/telas
   - Casos de uso críticos
   - Cobertura E2E
   - Lacunas conhecidas
5. Matriz "tem hoje vs deve ter".
6. Regras transversais e decisões pendentes.

