# CHECKLIST BACKEND DO PUBSYSTEM

Documento permanente para qualquer IA ou desenvolvedor antes de modificar codigo backend do PubSystem.

Este manual complementa:

- `.agents/core/Agents.md`
- `.agents/core/AGENTE_IDE_ROADMAP.md`
- `docs/current/STATUS_PROJETO.md`
- `docs/current/ARQUITETURA.md`
- `docs/current/API.md`
- `docs/current/PERMISSOES.md`
- `docs/current/SEGURANCA.md`
- `docs/current/SAFE_CHANGE_GUIDE.md`
- `docs/architecture/MASTER_ARCHITECTURE.md`
- `docs/architecture/SAFE_CHANGE_GUIDE.md`
- `docs/sessions/`

O PubSystem esta em producao. Toda alteracao backend deve preservar estabilidade, isolamento multi-tenant, autenticacao, autorizacao, auditoria, FeatureGate, planos e integridade dos dados.

# MISSÃO DO BACKEND

O backend e a fonte da verdade do PubSystem.

Regras permanentes:

- O frontend nunca substitui validacoes do backend.
- Toda regra de negocio deve permanecer no backend.
- Toda autorizacao deve ser validada no backend.
- Toda alteracao deve preservar estabilidade e seguranca.
- Nenhum endpoint deve depender apenas de menu, tela, rota frontend ou controle visual.
- Contratos publicos nao podem ser quebrados sem planejamento, testes e documentacao.

# FLUXO OBRIGATÓRIO

Toda alteracao backend deve seguir esta ordem:

1. Entender o problema.
2. Localizar Controller.
3. Localizar Guard.
4. Localizar Service.
5. Localizar Repository.
6. Localizar Entity.
7. Localizar DTO.
8. Localizar testes existentes.
9. Verificar documentacao.
10. Somente depois implementar.

Antes de editar, consultar pelo menos:

- `docs/current/STATUS_PROJETO.md`
- `.agents/core/PROTOCOLO_FERRAMENTAS.md`
- `.agents/core/AGENTE_IDE_ROADMAP.md`
- `.agents/core/Agents.md`
- `docs/current/ARQUITETURA.md`
- `docs/current/API.md`
- `docs/current/PERMISSOES.md`
- `docs/current/SEGURANCA.md`
- `docs/current/SAFE_CHANGE_GUIDE.md`

# REUTILIZAÇÃO OBRIGATÓRIA

Antes de criar qualquer item, pesquisar implementacao semelhante:

- Controller.
- Service.
- Repository.
- DTO.
- Entity.
- Guard.
- Decorator.
- Interceptor.
- Gateway.
- Scheduler.
- Migration.

Se existir algo semelhante:

- Reutilizar.
- Melhorar.
- Generalizar quando reduzir duplicacao real.
- Nunca duplicar.

Caso seja necessario criar algo novo, justificar no relatorio:

- por que o existente nao atende;
- quais alternativas foram verificadas;
- qual risco a criacao introduz;
- como a nova estrutura preserva tenant, permissoes, planos, auditoria e testes.

# MULTI-TENANT

Regras obrigatorias:

- Nunca remover `tenantId`.
- Nunca ignorar `TenantContextService`.
- Sempre validar tenant antes da consulta.
- Sempre validar tenant em Controller.
- Sempre validar tenant em Service.
- Sempre validar tenant em Repository.
- Sempre validar tenant em Gateway.
- Sempre validar tenant em Scheduler.
- Sempre validar tenant em Jobs.
- Sempre validar tenant em Eventos.
- Nunca permitir vazamento entre tenants.

Precedencia documentada para resolucao de tenant:

```text
TenantContextService
→ request.tenant.id
→ request.user.tenantId
→ header
```

Nao alterar a logica base de tenant sem parar a tarefa e pedir analise especifica.

Rotas publicas exigem cuidado adicional:

- Nunca utilizar `BaseTenantRepository` em rotas publicas sem filtro explicito.
- Rotas publicas devem utilizar repositorio adequado e `WHERE tenantId` quando necessario.
- Quando o modelo for capability-URL por UUID, documentar o risco e validar se o recurso deve exigir token publico.
- Nunca assumir que `x-tenant-id`, slug, cookie ou UUID isolados bastam para proteger dados.

Antes de alterar entidades ou queries, verificar se o recurso e tenant-scoped, global ou publico por desenho arquitetural documentado.

# AUTENTICAÇÃO

O backend e a fonte da verdade da autenticacao.

Prioridade vigente para autenticacao:

1. Bearer Token.
2. Session.
3. Cookie.

Conforme arquitetura vigente, preservar:

- Validacao de JWT.
- Refresh token httpOnly quando aplicavel.
- Multi-sessao.
- Ordem Bearer antes de cookie.
- `sessionStorage['access_token']` no frontend para isolamento por aba.
- Nao restaurar aba vazia automaticamente pelo refresh cookie compartilhado.
- Guards existentes.
- Estrategias existentes.

Nunca confiar apenas no frontend. Nunca remover validacoes existentes sem analise completa e testes.

# AUTORIZAÇÃO

Toda alteracao deve validar:

- Roles.
- Capabilities.
- FeatureGuard.
- Planos.
- Permissoes.

Nunca liberar endpoint apenas porque a tela existe.

Regras obrigatorias:

- Validar cargo no backend para acoes restritas.
- Validar capability no backend para funcionalidades por plano.
- Validar limites do plano no backend para criacao ou uso.
- Retornar erro padronizado quando permissao ou plano bloquear a acao.
- Preservar o Super Admin como escopo separado de tenant quando aplicavel.

# AUDITORIA

Toda operacao critica deve avaliar auditoria:

- Criacao.
- Edicao.
- Exclusao logica.
- Hard delete.
- Mudanca de plano.
- Mudanca de tenant.
- Alteracao de permissoes.
- Eventos administrativos.

Quando aplicavel, registrar auditoria conforme os padroes existentes.

Nunca remover logs existentes sem justificativa. Nunca reduzir auditoria de fluxo sensivel para simplificar implementacao.

# CACHE

Antes de alterar fluxo que le ou grava dados, verificar:

- Cache existente.
- Invalidation.
- TTL.
- Escopo por tenant.

Regras obrigatorias:

- Nunca compartilhar cache entre tenants.
- Sempre incluir tenant no escopo da chave quando o dado for tenant-scoped.
- Sempre invalidar cache apos alteracoes relevantes.
- Nunca usar cache para mascarar bug de permissao, plano ou tenant.
- Validar comportamento quando Redis estiver indisponivel ou quando o cache for in-memory.

# WEBSOCKET

Toda alteracao em Gateway ou evento em tempo real deve validar:

- Tenant.
- Permissoes.
- Autenticacao.
- Sala correta.
- Eventos corretos.

Regras obrigatorias:

- Nunca emitir dados de outro tenant.
- Usar rooms tenant-scoped quando o evento for operacional.
- Validar payload antes de emitir.
- Nao confiar em dados enviados pelo cliente para definir tenant sem confirmacao no backend.
- Preservar isolamento em eventos de pedidos, turnos, comandas, caixa e notificacoes.

# SCHEDULERS E JOBS

Antes de alterar schedulers, jobs ou filas, validar:

- Tenant.
- Locks.
- Idempotencia.
- Retries.
- Logs.
- Auditoria quando aplicavel.

Nunca executar processamento global sem validacao.

Regras obrigatorias:

- Jobs multi-tenant devem iterar tenants de forma explicita e segura.
- Falha em um tenant nao deve corromper ou bloquear os demais sem necessidade.
- Retries devem ser seguros contra duplicidade.
- Processos administrativos devem registrar logs suficientes para investigacao.
- Operacoes pesadas devem respeitar limites da infraestrutura atual.

# BANCO DE DADOS

Antes de alterar persistencia, verificar:

- Entity.
- Migration.
- Relacionamentos.
- Indices.
- FK.
- Soft Delete.
- Cascade.
- Impacto em producao.

Regras obrigatorias:

- Nunca remover coluna sem analise.
- Nunca remover tabela sem aprovacao.
- Nunca alterar relacao sem revisar queries e DTOs afetados.
- Nunca aplicar `NOT NULL` amplo em `tenant_id` sem auditoria de orfaos e decisao arquitetural.
- Preservar dados historicos e trilhas de auditoria.
- Validar impacto em tenants existentes.

# MIGRATIONS

Regras permanentes:

- Nunca editar migration executada.
- Criar novas migrations quando schema precisar evoluir.
- Validar rollback.
- Validar producao.
- Nunca apagar migrations historicas.
- Nunca criar migration para documentacao ou tarefa que nao altera banco.

Mudancas de schema devem ser aditivas quando possivel. Qualquer alteracao destrutiva exige aprovacao, plano de rollback e analise de dados existentes.

# SEGURANÇA

Nunca usar:

- Hardcode.
- Credenciais.
- Tokens.
- Secrets.
- Tenant fixo.
- Usuario fixo.
- Plano fixo.
- Permissoes fixas.

Sempre:

- Validar entrada.
- Sanitizar dados quando necessario.
- Validar DTOs.
- Proteger dados pessoais.
- Evitar vazamento em mensagens de erro.
- Preservar rate limits e guards existentes.
- Revisar rotas publicas com cuidado extra.

# PERFORMANCE

Evitar:

- N+1 queries.
- Loops desnecessarios.
- Consultas duplicadas.
- `SELECT *` quando nao necessario.
- Processamentos sincronos pesados.

Sempre avaliar:

- Indices existentes.
- Volume esperado por tenant.
- Paginacao.
- Filtros obrigatorios.
- Custo de agregacoes.
- Impacto de exportacoes e analytics.

Na infraestrutura atual, operacoes pesadas devem ser tratadas com especial cuidado por causa dos limites da VM de producao.

# API

Toda alteracao de API deve validar:

- DTO.
- Validacao.
- Swagger quando aplicavel.
- Versionamento existente.
- Compatibilidade.
- Erros padronizados.

Nunca quebrar contratos publicos sem planejamento.

Regras obrigatorias:

- Preservar formato esperado pelo frontend existente.
- Documentar alteracoes relevantes.
- Nao retornar dados parciais como se fossem definitivos.
- Nao expor campos sensiveis.
- Manter status HTTP coerente com erro de autenticacao, autorizacao, validacao e negocio.

# PRODUÇÃO

O sistema esta em producao.

Nunca executar:

- `docker build` na VM.
- `npm install` na VM.
- `docker system prune --volumes`.
- Alteracoes destrutivas sem aprovacao.

Sempre considerar impacto em ambiente produtivo.

Regras obrigatorias:

- Deploy aprovado deve seguir CI/CD e blue-green.
- Nao alterar infraestrutura sem autorizacao.
- Nao apagar volumes Docker.
- Preservar volume do PostgreSQL.
- Nao executar comandos manuais de risco para "ganhar tempo".
- Rollback deve seguir procedimento documentado.

# TESTES

Toda alteracao backend deve avaliar:

- Lint.
- Build.
- Testes unitarios.
- Testes de integracao existentes.
- Cobertura afetada.

Sempre registrar:

- Quais testes foram executados.
- Quais testes nao foram executados.
- Por que algum teste nao foi executado.
- Quais falhas ocorreram.

Nunca ocultar falhas.

Mudancas em tenant, autenticacao, autorizacao, FeatureGate, plano, auditoria, banco, cache, gateway ou job exigem testes compativeis com o risco.

Status de conclusao deve seguir `.agents/core/PROTOCOLO_FERRAMENTAS.md`. Codigo existente ou unit test isolado nao autoriza declarar producao funcionando.

# DEFINIÇÃO DE PRONTO

Uma alteracao backend somente sera considerada pronta quando:

- Controller validado.
- Service validado.
- Repository validado.
- Tenant validado.
- Permissoes validadas.
- FeatureGuard validado.
- Cache validado.
- Auditoria validada.
- Testes executados.
- Documentacao atualizada.
- `docs/current/STATUS_PROJETO.md` atualizado.

Se algum item nao se aplica, justificar no relatorio.

# CHECKLIST RÁPIDO

Use antes de finalizar qualquer microsprint backend:

- [ ] Consultei a documentacao?
- [ ] Existe implementacao semelhante?
- [ ] Reutilizei codigo?
- [ ] Multi-tenant preservado?
- [ ] `TenantContextService` validado?
- [ ] `tenantId` preservado?
- [ ] Roles validadas?
- [ ] Capabilities validadas?
- [ ] FeatureGuard validado?
- [ ] Planos e limites validados?
- [ ] Auditoria necessaria?
- [ ] Cache invalidado?
- [ ] Scheduler afetado?
- [ ] Gateway afetado?
- [ ] Job afetado?
- [ ] Evento afetado?
- [ ] Migration necessaria?
- [ ] Migration historica preservada?
- [ ] API compativel?
- [ ] Testes executados?
- [ ] Documentacao atualizada?
- [ ] `STATUS_PROJETO` atualizado?
- [ ] Relatorio gerado?

# LIÇÕES APRENDIDAS DO PUBSYSTEM

Regras consolidadas a partir das auditorias e documentacao do projeto:

- Isolamento multi-sessao exige prioridade de Bearer Token antes de cookie.
- `TenantContextService` e obrigatorio para fluxos tenant-scoped.
- Rotas publicas exigem cuidado especial com isolamento de tenant.
- `BaseTenantRepository` nao deve ser usado em rotas publicas sem filtro explicito ou analise do modelo de acesso.
- A VM de producao tem limite operacional relevante, incluindo memoria reduzida; nao fazer build ou install nela.
- `docker build` e `npm install` na VM sao proibidos.
- O volume do PostgreSQL deve ser preservado.
- A ordem correta de obtencao do tenant deve seguir a arquitetura vigente, sem confiar em uma unica fonte insegura.
- FeatureGate complementa o backend; nunca substitui autorizacao, plano ou permissao validados no backend.
- A fonte da verdade para planos e limites e a tabela `plans` e os services de plano documentados.
- Schedulers, gateways e eventos devem ser tenant-safe.
- Operacoes criticas devem seguir padroes de auditoria existentes.
- Hard delete e irreversivel, exige autorizacao, auditoria e cuidado operacional especifico.
- Clientes/public routes possuem decisoes arquiteturais proprias; nao aplicar `NOT NULL` amplo ou refatorar isolamento sem ADR e auditoria.
- Analytics e billing parcial nao devem gerar contratos ou telas que tratem numeros aproximados como definitivos.
- CI/CD, blue-green e rollback documentados sao o caminho seguro para producao.
