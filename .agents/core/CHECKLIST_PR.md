# CHECKLIST PR DO PUBSYSTEM

Gate oficial de qualidade do PubSystem para finalizar tarefa, gerar commit, abrir Pull Request ou considerar microsprint concluida.

Este documento complementa:

- `.agents/core/Agents.md`
- `.agents/core/AGENTE_IDE_ROADMAP.md`
- `.agents/core/PROTOCOLO_FERRAMENTAS.md`
- `.agents/core/CHECKLIST_FRONTEND.md`
- `.agents/core/CHECKLIST_BACKEND.md`
- `docs/current/STATUS_PROJETO.md`
- `docs/current/SAFE_CHANGE_GUIDE.md`
- `docs/current/SEGURANCA.md`
- `docs/architecture/SAFE_CHANGE_GUIDE.md`
- `docs/sessions/CONVENCAO.md`

O PubSystem esta em producao. O padrao minimo aceito e estabilidade, revisao tecnica, testes compativeis, documentacao atualizada e risco conhecido.

# MISSÃO DO GATE

Nenhuma tarefa estara concluida apenas porque o codigo compila.

Tambem nao basta:

- documentacao afirmar;
- Graphify encontrar fluxo;
- Serena encontrar simbolo;
- Context7 confirmar comportamento de biblioteca;
- CI ficar verde;
- health responder 200;
- tela carregar.

Uma tarefa somente estara pronta quando os seguintes pontos forem validados:

- Codigo.
- Testes.
- Documentacao.
- Permissoes.
- Responsividade.
- Seguranca.
- Producao.

Se qualquer ponto aplicavel nao foi validado, a entrega deve registrar a pendencia e nao pode ser apresentada como completamente pronta.

# CHECKLIST PRÉ-DESENVOLVIMENTO

Antes de alterar qualquer codigo, verificar:

- [ ] `STATUS_PROJETO` foi consultado.
- [ ] Baseline Git foi registrado.
- [ ] `PROTOCOLO_FERRAMENTAS` foi consultado.
- [ ] Roadmap foi consultado.
- [ ] Existe documentacao relacionada.
- [ ] Existe implementacao semelhante.
- [ ] Existe componente reutilizavel.
- [ ] Existe service reutilizavel.
- [ ] Existe repository reutilizavel.
- [ ] Existe teste semelhante.
- [ ] Existe FeatureGate existente.
- [ ] Existe capability existente.

Se alguma resposta for **NAO**, justificar no relatorio.

# CHECKLIST DE IMPLEMENTAÇÃO

Confirmar:

- [ ] Menor alteracao possivel.
- [ ] Sem duplicacao.
- [ ] Reutilizacao maxima.
- [ ] Codigo limpo.
- [ ] Sem `console.log`.
- [ ] Sem TODO permanente.
- [ ] Sem codigo morto.
- [ ] Sem comentarios obsoletos.
- [ ] Sem hardcode.
- [ ] Sem segredo.
- [ ] Sem credenciais.

Todo codigo novo deve existir por necessidade real da tarefa. Abstracoes futuras, componentes duplicados e atalhos inseguros nao passam neste gate.

# CHECKLIST FRONTEND

Quando houver frontend, confirmar:

- [ ] Responsividade.
- [ ] Desktop.
- [ ] Notebook.
- [ ] Tablet.
- [ ] Celular.
- [ ] Loading.
- [ ] Empty State.
- [ ] Erro.
- [ ] Acessibilidade.
- [ ] FeatureGate.
- [ ] Plano.
- [ ] Cargo.
- [ ] Permissoes.
- [ ] Performance.

Aplicar tambem `.agents/core/CHECKLIST_FRONTEND.md`.

# CHECKLIST BACKEND

Quando houver backend, confirmar:

- [ ] Tenant.
- [ ] `TenantContextService`.
- [ ] Repository.
- [ ] Service.
- [ ] DTO.
- [ ] Guard.
- [ ] FeatureGuard.
- [ ] Roles.
- [ ] Plans.
- [ ] Auditoria.
- [ ] Cache.
- [ ] Scheduler.
- [ ] Gateway.
- [ ] API.
- [ ] Seguranca.
- [ ] Performance.

Aplicar tambem `.agents/core/CHECKLIST_BACKEND.md`.

# BANCO DE DADOS

Quando houver alteracoes em banco ou persistencia, confirmar:

- [ ] Migration necessaria?
- [ ] Rollback considerado?
- [ ] Indices avaliados?
- [ ] FK preservadas?
- [ ] Soft Delete preservado?
- [ ] Producao avaliada?
- [ ] Compatibilidade?
- [ ] Dados existentes preservados?

Nunca editar migrations executadas.

Se nao houver alteracao de banco, registrar "Nao aplicavel" no relatorio.

# TESTES

Registrar obrigatoriamente os testes compativeis com a alteracao.

Frontend:

- [ ] lint
- [ ] typecheck
- [ ] build
- [ ] testes

Backend:

- [ ] lint
- [ ] build
- [ ] testes

Integracao:

- [ ] executados
- [ ] nao executados
- [ ] justificativa

Nunca ocultar falhas. Falha conhecida deve vir com impacto, causa provavel e proximo passo.

# DOCUMENTAÇÃO

Confirmar:

- [ ] `STATUS_PROJETO` atualizado.
- [ ] Roadmap atualizado.
- [ ] Microsprint registrada.
- [ ] Documentacao alterada.
- [ ] Relatorio criado.
- [ ] Arquivos documentados.

Se a tarefa for somente documentacao, registrar documentos consultados, documentos criados e confirmar que codigo/config/infra nao foram alterados.

# ANÁLISE DE IMPACTO

Responder obrigatoriamente se a alteracao afeta:

- [ ] Frontend.
- [ ] Backend.
- [ ] Banco.
- [ ] API.
- [ ] Cache.
- [ ] WebSocket.
- [ ] Scheduler.
- [ ] Producao.
- [ ] Deploy.
- [ ] Seguranca.
- [ ] Billing.
- [ ] Multi-Tenant.
- [ ] FeatureGate.
- [ ] Planos.

Justificar cada item marcado.

Itens nao marcados devem ser coerentes com os arquivos alterados. Se houver duvida, marcar como impacto potencial e explicar.

# RISCOS

Classificar qualquer risco encontrado:

- P0: pode quebrar producao, dados, tenant isolation, autenticacao, deploy, banco, FeatureGate ou auditoria.
- P1: risco alto para operacao, comercializacao, seguranca ou experiencia critica.
- P2: melhoria importante ou risco moderado.
- P3: futuro, melhoria baixa ou decisao de produto.

Informar:

- Impacto.
- Mitigacao.
- Rollback.

Risco sem mitigacao clara nao pode ser ignorado.

# CHECKLIST DE DEPLOY

Antes do merge confirmar:

- [ ] CI passou.
- [ ] Build passou.
- [ ] Testes passaram.
- [ ] Sem conflitos.
- [ ] Sem arquivos temporarios.
- [ ] Sem credenciais.
- [ ] Sem logs de debug.
- [ ] Sem codigo comentado.
- [ ] Sem dependencias nao documentadas.

Deploy deve seguir `CHECKLIST_DEPLOY.md` quando existir e a documentacao oficial de blue-green. Nunca executar build/install na VM.

# CERTIFICAÇÃO DE PRODUÇÃO

Antes, a certificacao exigia:

- [ ] Codigo.
- [ ] Testes.
- [ ] Lint.
- [ ] Typecheck.

Agora tambem exige:

- [ ] Container PostgreSQL ativo e healthy.
- [ ] Container Redis ativo.
- [ ] Backend ativo e healthy.
- [ ] Health externo 200.
- [ ] Readiness externo 200.
- [ ] Smoke do fluxo auditado.
- [ ] Ausencia de restart loop.
- [ ] Logs recentes verificados.

Regra permanente:

- Nenhum modulo recebe selo verde sem smoke de producao e confirmacao de containers criticos ativos.
- A certificacao de Categorias fica pausada ate o P0 de 2026-07-24 sair de mitigado para corrigido e validado.
- Pipeline verde nao substitui validacao runtime de producao.

# DEFINIÇÃO DE PRONTO

Um PR somente sera considerado pronto quando:

- [ ] Codigo validado.
- [ ] Frontend validado.
- [ ] Backend validado.
- [ ] Testes executados.
- [ ] Documentacao atualizada.
- [ ] `STATUS_PROJETO` atualizado.
- [ ] Roadmap atualizado.
- [ ] Microsprint registrada.
- [ ] Riscos avaliados.
- [ ] Rollback pensado.
- [ ] Producao considerada.

Se algum item nao se aplica, registrar justificativa objetiva.

# TEMPLATE DE RELATÓRIO

Toda entrega deve terminar com:

- Objetivo.
- Arquivos alterados.
- Arquivos criados.
- Testes executados.
- Testes pendentes.
- Riscos.
- Impacto.
- Rollback.
- Pendencias.
- Proximo passo.

Para tarefas de documentacao, incluir tambem documentos consultados, documentos reaproveitados e confirmacao de que codigo, configuracao e infraestrutura nao foram modificados.

# GATE FINAL

Antes de responder "Concluido", a IA devera confirmar:

- [ ] Consultei toda documentacao obrigatoria.
- [ ] Registrei baseline local e `origin/main`.
- [ ] Classifiquei divergencias documentais relevantes.
- [ ] Reutilizei codigo existente.
- [ ] Evitei duplicacao.
- [ ] Preservei arquitetura.
- [ ] Preservei multi-tenant.
- [ ] Preservei autenticacao.
- [ ] Preservei auditoria.
- [ ] Preservei FeatureGate.
- [ ] Preservei planos.
- [ ] Executei testes compativeis.
- [ ] Atualizei documentacao.
- [ ] Atualizei `STATUS_PROJETO`.
- [ ] Registrei microsprint.
- [ ] Analisei riscos.
- [ ] A alteracao esta pronta para producao.

Se qualquer resposta for **NAO**, a tarefa nao podera ser considerada concluida.

Quando a resposta for "Nao aplicavel", explicar o motivo no relatorio.
