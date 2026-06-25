# Personas e Casos de Uso - Pub System

**Data:** 2026-06-19  
**Última atualização:** 2026-06-19 (Sprint 1.5/1.6 — GERENTE não cria/edita produto nem mesa)  
**Status:** Documento de referência funcional  
**Fontes principais:** `docs/current/PERMISSOES.md`, `docs/testing/e2e-personas.md`, enum `Cargo` e rotas atuais do backend/frontend.

---

## 1. Visão Geral

O Pub System atende dois grupos de personas:

1. **Personas autenticadas**, representadas por cargos de funcionário no sistema.
2. **Personas públicas/externas**, que acessam fluxos sem login, como cliente por QR Code, prospect comercial e visitante de páginas públicas.

Hierarquia de cargos autenticados:

```text
SUPER_ADMIN (Plataforma)
  -> ADMIN (Tenant)
    -> GERENTE (Supervisão)
      -> CAIXA / GARCOM / COZINHEIRO / BARTENDER (Operacional)
```

Observação: `COZINHA` existe como alias legado de `COZINHEIRO` e deve ser tratado como a mesma persona de preparo.

---

## 2. Personas Autenticadas

### 2.1 Super Admin

**Cargo:** `SUPER_ADMIN`  
**Escopo:** Plataforma/SaaS, sem vínculo obrigatório a um tenant.  
**Entrada principal:** `/super-admin`

**Responsabilidades**

- Gerenciar tenants, planos, assinaturas e ciclo de vida da plataforma.
- Acompanhar saúde operacional, incidentes, backups, auditoria e suporte.
- Atuar em tickets de suporte de todos os tenants.
- Gerenciar leads comerciais e alertas globais.
- Executar ações administrativas sensíveis, com auditoria.

**Casos de uso**

- Listar e analisar tenants ativos, suspensos, trial ou com problemas.
- Abrir a visão 360 de um tenant.
- Alterar plano, acompanhar pagamentos e reconciliação.
- Consultar incidentes, eventos operacionais e runbooks.
- Validar backups e status de infraestrutura.
- Responder, atribuir, resolver e fechar tickets de suporte.
- Consultar erros reportados pelo cliente e correlacionar com tickets.
- Gerenciar leads comerciais e atualizar status de negociação.
- Criar ou recuperar acesso administrativo da plataforma quando permitido.

**Restrições e cuidados**

- Deve respeitar trilhas de auditoria para ações críticas.
- Acesso é global; qualquer ação sobre tenant deve registrar contexto e ator.

---

### 2.2 Administrador do Tenant

**Cargo:** `ADMIN`  
**Escopo:** Estabelecimento/tenant próprio.  
**Entrada principal:** `/dashboard`

**Responsabilidades**

- Administrar integralmente o estabelecimento.
- Configurar empresa, funcionários, mesas, ambientes, cardápio, eventos e pontos de entrega.
- Supervisionar operação, pedidos, comandas, caixa, avaliações e relatórios.
- Gerenciar plano, configurações do tenant, mídias, backup/exportação quando liberado pelo plano.

**Casos de uso**

- Cadastrar e editar funcionários com cargos permitidos.
- Configurar mesas, ambientes, mapa visual e pontos de entrega.
- Criar e manter produtos/cardápio.
- Criar páginas de evento e agenda de eventos.
- Acompanhar métricas de vendas, ocupação, pedidos pendentes e satisfação.
- Abrir, acompanhar e fechar comandas quando necessário.
- Cancelar pedidos e executar correções operacionais.
- Abrir/fechar caixa, fazer sangria, suprimento e consultar relatórios.
- Abrir tickets de suporte e acompanhar notificações do tenant.
- Configurar slug, mídias, plano e recursos administrativos liberados.

**Restrições e cuidados**

- Não pode criar `SUPER_ADMIN`.
- Não pode acessar dados de outros tenants.
- Mudanças de cargo devem seguir regras anti-elevação e auditoria.

---

### 2.3 Gerente

**Cargo:** `GERENTE`  
**Escopo:** Supervisão operacional do tenant.  
**Entrada principal:** `/dashboard`

**Responsabilidades**

- Supervisionar operação diária sem controlar configurações administrativas sensíveis.
- Acompanhar pedidos, comandas, mesas, clientes, produtos e relatórios.
- Apoiar caixa e atendimento quando permitido.

**Casos de uso**

- Consultar dashboard operacional e métricas do dia.
- Supervisionar pedidos em andamento e gargalos de preparo.
- Listar comandas, mesas, produtos e clientes.
- Criar ou editar clientes quando necessário.
- Abrir e fechar caixa, fazer sangria e suprimento.
- Consultar relatórios de vendas e analytics operacionais.
- Acompanhar ranking de garçons e desempenho por ambiente.
- Abrir tickets de suporte do tenant.

**Restrições e cuidados**

- Não pode criar funcionários.
- Não pode alterar cargos.
- Não pode atribuir `ADMIN` ou `SUPER_ADMIN`.
- Não deve acessar módulos de planos, pagamentos e gestão de plataforma.
- **Não cria nem edita produtos** (`POST /produtos`, `PATCH /produtos/:id` → 403).
- **Não cria nem edita mesas** (`POST /mesas`, `PATCH /mesas/:id` → 403).

---

### 2.4 Caixa

**Cargo:** `CAIXA`  
**Escopo:** Operação financeira e fechamento de atendimento no tenant.  
**Entrada principal:** `/caixa`

**Responsabilidades**

- Operar terminal de caixa.
- Abrir, acompanhar e fechar comandas.
- Registrar pagamentos, sangrias, suprimentos e fechamento de caixa.
- Consultar clientes e comandas necessárias ao atendimento financeiro.

**Casos de uso**

- Abrir caixa para o turno.
- Buscar comandas por mesa, nome, CPF ou código.
- Consultar comandas abertas.
- Fechar comanda e registrar forma de pagamento.
- Fazer sangria e suprimento.
- Acompanhar histórico e relatórios de caixa.
- Cadastrar ou atualizar cliente durante atendimento.
- Visualizar mapa/mesas para apoiar cobrança.

**Restrições e cuidados**

- Não gerencia funcionários, cargos, empresa, planos ou plataforma.
- Não cria nem cancela pedidos como função principal.
- Acesso a dashboard/admin é limitado aos caminhos financeiros permitidos.

---

### 2.5 Garçom

**Cargo:** `GARCOM`  
**Escopo:** Atendimento de salão, mesa, balcão ou evento.  
**Entrada principal:** `/garcom`

**Responsabilidades**

- Atender clientes.
- Abrir comandas.
- Criar pedidos.
- Atualizar status de itens sob responsabilidade de atendimento.
- Acompanhar mesas, mapa e pedidos prontos.

**Casos de uso**

- Abrir comanda para cliente, mesa ou ponto de entrega.
- Lançar pedido na comanda.
- Consultar cardápio/produtos disponíveis.
- Acompanhar pedidos por mesa ou comanda.
- Atualizar status de item quando aplicável.
- Receber notificação de pedido pronto.
- Marcar retirada/entrega de item.
- Consultar ranking/desempenho próprio quando liberado.
- Atualizar dados básicos de cliente durante atendimento.

**Restrições e cuidados**

- Não fecha comanda.
- Não cancela ou deleta pedidos.
- Não acessa módulos administrativos, planos, pagamentos ou super admin.

---

### 2.6 Cozinheiro

**Cargo:** `COZINHEIRO`  
**Alias legado:** `COZINHA`  
**Escopo:** Preparo de itens em ambiente de cozinha/preparo.  
**Entrada principal:** `/cozinha` ou `/dashboard/operacional/:ambienteId`

**Responsabilidades**

- Visualizar pedidos enviados para preparo.
- Atualizar status de itens.
- Controlar fila de produção por ambiente.

**Casos de uso**

- Abrir painel de preparo.
- Visualizar pedidos novos, em preparo e prontos.
- Mover item para `EM_PREPARO`.
- Marcar item como pronto.
- Consultar detalhes do pedido necessários para produção.
- Filtrar ou operar por ambiente de preparo quando associado a `ambienteId`.

**Restrições e cuidados**

- Não cria pedidos nem comandas.
- Não fecha comanda.
- Não acessa clientes, caixa, relatórios financeiros ou módulos administrativos.
- `COZINHA` deve ser normalizado para `COZINHEIRO` nos fluxos novos.

---

### 2.7 Bartender

**Cargo:** `BARTENDER`  
**Escopo:** Preparo de bebidas ou itens de bar.  
**Entrada principal:** `/cozinha` ou `/dashboard/operacional/:ambienteId`

**Responsabilidades**

- Operar fila de preparo de bebidas/itens de bar.
- Atualizar status de itens sob seu ambiente de preparo.

**Casos de uso**

- Visualizar pedidos direcionados ao bar.
- Marcar bebidas como em preparo.
- Marcar bebidas como prontas.
- Acompanhar pedidos por ambiente.
- Sinalizar disponibilidade de item preparado para retirada/entrega.

**Restrições e cuidados**

- Segue as mesmas restrições de preparo do `COZINHEIRO`.
- Não atua no caixa, configurações administrativas ou fechamento de comanda.

---

## 3. Personas Públicas e Externas

### 3.1 Cliente via QR Code / Portal do Cliente

**Autenticação:** Pública, sem login de funcionário.  
**Entradas principais:** `/evento/:id`, `/portal-cliente/:comandaId`, `/comanda/:id`, `/recuperar-comanda`

**Objetivo**

- Abrir ou recuperar comanda e acompanhar consumo/pedidos pelo celular.

**Casos de uso**

- Acessar página pública de evento por QR Code.
- Abrir comanda pública.
- Recuperar comanda por código ou CPF.
- Consultar itens da comanda, status de pedidos e total.
- Alterar mesa ou ponto de entrega quando a comanda estiver aberta.
- Adicionar acompanhantes/agregados quando o fluxo estiver disponível.
- Acompanhar pedidos até entrega/fechamento.

**Restrições e cuidados**

- Não acessa dados administrativos.
- Só deve visualizar dados públicos da própria comanda.
- Rotas públicas devem evitar exposição de dados sensíveis do tenant ou de outros clientes.

---

### 3.2 Cliente Titular de Dados / LGPD

**Autenticação:** Pública ou por canais legais, conforme fluxo.  
**Entradas principais:** `/politica-de-privacidade`, `/central-de-privacidade`, solicitações de privacidade.

**Objetivo**

- Entender tratamento de dados e exercer direitos de privacidade.

**Casos de uso**

- Ler termos de uso e política de privacidade.
- Solicitar acesso, correção ou exclusão de dados pessoais.
- Consultar orientações sobre LGPD.
- Entrar em contato com suporte/canal indicado para privacidade.

**Restrições e cuidados**

- Solicitações devem ter validação de identidade antes de expor ou alterar dados pessoais.
- Acesso público não deve revelar dados de comandas, funcionários ou tenants.

---

### 3.3 Prospect / Lead Comercial

**Autenticação:** Pública no início; gestão interna restrita ao `SUPER_ADMIN`.  
**Entradas principais:** landing page, `/primeiro-acesso`, onboarding comercial.

**Objetivo**

- Conhecer planos, iniciar contratação ou primeiro acesso.

**Casos de uso**

- Consultar planos e recursos disponíveis.
- Iniciar primeiro acesso/configuração inicial.
- Informar dados comerciais para criação de tenant.
- Aceitar termos de uso e política de privacidade.
- Aguardar contato ou processamento pelo time da plataforma.

**Restrições e cuidados**

- O prospect não acessa painel de tenant até o provisionamento/autenticação.
- A gestão de leads fica restrita ao `SUPER_ADMIN`.

---

### 3.4 Visitante Público

**Autenticação:** Pública.  
**Entradas principais:** `/`, `/ajuda`, `/documentacao`, `/status`, páginas legais.

**Objetivo**

- Conhecer o produto, consultar documentação pública, ajuda, status e páginas legais.

**Casos de uso**

- Ver página inicial e recursos do Pub System.
- Consultar documentação pública.
- Acessar central de ajuda.
- Consultar status público.
- Ler termos de uso, política de privacidade e informações LGPD.

**Restrições e cuidados**

- Não tem acesso a dados operacionais.
- Páginas públicas não devem expor tokens, secrets, tenant IDs sensíveis ou dados internos.

---

## 4. Casos de Uso por Módulo

| Módulo | Personas principais | Casos de uso |
|---|---|---|
| Autenticação | Super Admin, Admin, Gerente, Caixa, Garçom, Cozinheiro, Bartender | Login, recuperação de senha, definição de senha, redirecionamento por cargo |
| Plataforma SaaS | Super Admin | Tenants, planos, pagamentos, leads, suporte global, incidentes, backups, auditoria |
| Administração do tenant | Admin | Empresa, funcionários, cargos, mesas, ambientes, cardápio, páginas de evento, configurações |
| Supervisão operacional | Admin, Gerente | Dashboard, pedidos, comandas, métricas, relatórios, gargalos |
| Atendimento | Garçom, Admin, Gerente | Abrir comanda, lançar pedido, acompanhar mesas, marcar entrega/retirada |
| Caixa | Caixa, Admin, Gerente | Abrir/fechar caixa, fechar comanda, pagamentos, sangria, suprimento, relatórios |
| Preparo | Cozinheiro, Bartender | Ver fila, iniciar preparo, marcar pronto, operar por ambiente |
| Cliente público | Cliente via QR Code | Abrir/recuperar comanda, consultar status, mudar local, acompanhar consumo |
| Suporte | Todos os funcionários autenticados, Super Admin | Qualquer funcionário autenticado abre ticket do tenant; Super Admin triage, responde, resolve e fecha |
| Privacidade/LGPD | Cliente titular de dados, Visitante, Admin, Super Admin | Ler políticas, solicitar direitos, tratar solicitações com validação |
| Observabilidade/Operações | Super Admin | Status, incidentes, alertas, runbooks, eventos operacionais |

---

## 5. Cobertura E2E Atual

As personas cobertas em smoke/E2E são:

| Persona | Cargo | Entrada esperada |
|---|---|---|
| Super Admin | `SUPER_ADMIN` | `/super-admin` |
| Admin tenant | `ADMIN` | `/dashboard` |
| Garçom | `GARCOM` | `/garcom` |
| Caixa | `CAIXA` | `/caixa` |
| Cozinheiro | `COZINHEIRO` | `/cozinha` ou `/dashboard/operacional/:ambienteId` |
| Cliente QR | Público | `/comanda/:id` ou `/portal-cliente/:comandaId` |

Lacunas conhecidas:

- Teste E2E completo de cliente via QR ainda depende de seed com dados públicos.
- `GERENTE` e `BARTENDER` aparecem na matriz funcional, mas podem precisar de cobertura E2E dedicada.

---

## 6. Regras Transversais

- Todo funcionário autenticado, exceto `SUPER_ADMIN`, deve operar dentro do próprio `tenantId`.
- Cargos operacionais (`CAIXA`, `GARCOM`, `COZINHEIRO`, `COZINHA`, `BARTENDER`) seguem política de turno/sessão operacional.
- `ADMIN`, `GERENTE` e `SUPER_ADMIN` não dependem da mesma regra de check-in operacional.
- Ações administrativas e mudanças de cargo devem ser auditadas.
- Rotas públicas devem retornar apenas dados estritamente necessários ao fluxo público.
- Planos/features podem limitar módulos como analytics, eventos, clientes, backup/exportação e media manager.

