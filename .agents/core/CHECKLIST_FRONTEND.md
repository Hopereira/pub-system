# CHECKLIST FRONTEND DO PUBSYSTEM

Documento permanente para qualquer IA ou desenvolvedor antes de modificar arquivos do frontend do PubSystem.

Este manual complementa:

- `.agents/core/Agents.md`
- `.agents/core/AGENTE_IDE_ROADMAP.md`
- `docs/current/STATUS_PROJETO.md`
- `docs/current/SAFE_CHANGE_GUIDE.md`
- `docs/current/TROUBLESHOOTING.md`
- Documentacao em `docs/architecture/` e `docs/sessions/`

O PubSystem esta em producao. Toda alteracao frontend deve preservar estabilidade, multi-tenant, autenticacao, permissoes, FeatureGate, planos e experiencia do usuario.

# MISSÃO DO FRONTEND

O frontend deve priorizar:

- Experiencia do usuario.
- Velocidade percebida e operacional.
- Consistencia visual e funcional.
- Reutilizacao maxima de componentes, hooks e services existentes.
- Seguranca.
- Responsividade.
- Acessibilidade.
- Baixa complexidade.

Nenhuma tela deve parecer pronta se ainda depende de dados parciais, mocks nao declarados, permissoes incompletas ou comportamento inconsistente entre dispositivos.

# FLUXO OBRIGATÓRIO

Toda alteracao frontend deve seguir esta ordem:

1. Entender o problema.
2. Localizar a tela afetada.
3. Encontrar componentes semelhantes.
4. Encontrar hooks semelhantes.
5. Encontrar services semelhantes.
6. Encontrar FeatureGate existente.
7. Encontrar permissoes existentes.
8. Encontrar capability existente.
9. Verificar plano, cargo, tenant e autenticacao envolvidos.
10. Somente depois implementar.

Antes de editar, consultar pelo menos:

- `docs/current/STATUS_PROJETO.md`
- `.agents/core/PROTOCOLO_FERRAMENTAS.md`
- `.agents/core/AGENTE_IDE_ROADMAP.md`
- `.agents/core/Agents.md`
- `docs/current/SAFE_CHANGE_GUIDE.md`
- `docs/current/TROUBLESHOOTING.md`

# REUTILIZAÇÃO OBRIGATÓRIA

Antes de criar qualquer item, pesquisar se ja existe implementacao equivalente:

- Pagina.
- Componente.
- Tabela.
- Card.
- Modal.
- Dialog.
- Drawer.
- Hook.
- Context.
- Service.
- Formulario.
- Botao.
- Input.
- Skeleton.
- Toast.
- Badge.
- Tooltip.

Se existir algo semelhante:

- Adaptar.
- Melhorar.
- Generalizar quando houver uso real em mais de um lugar.
- Nunca duplicar.

Componentes e padroes ja identificados devem ser considerados primeiro:

- Primitivos de UI em `frontend/src/components/ui/`.
- Componentes compartilhados em `frontend/src/components/shared/`.
- Componentes por dominio em `frontend/src/components/<dominio>/`.
- Contextos e hooks existentes como autenticacao, turno e planos.
- Services existentes antes de criar novas chamadas de API.
- Guards existentes para permissao, cargo, plano e capability.

Caso seja necessario criar um novo componente, hook ou service, justificar no relatorio da microsprint.

# RESPONSIVIDADE

Toda tela deve funcionar em:

- Desktop.
- Notebook.
- Tablet horizontal.
- Tablet vertical.
- Celular.

Nenhuma entrega frontend sera considerada pronta sem validar:

- Sidebar.
- Menu.
- Drawer.
- Cards.
- Grid.
- Tabela.
- Overflow.
- Scroll.
- Modal.
- Dialog.
- Botoes.
- Inputs.
- Select.
- Autocomplete.
- Tooltip.
- Toast.

Tabelas devem usar scroll horizontal quando necessario. Conteudo nao pode sair do viewport, sobrepor controles ou quebrar o layout em telas menores.

# LOADING

Toda chamada de API deve possuir feedback de carregamento adequado ao contexto:

- Skeleton.
- Spinner.
- Loading parcial.
- Feedback visual.

Nunca deixar tela vazia durante carregamento.

Quando apenas parte da tela carrega, preservar o restante da interface estavel. Loading nao deve causar deslocamentos bruscos nem esconder erros de permissao, plano ou sessao.

# EMPTY STATE

Toda tela deve possuir estado vazio com:

- Mensagem amigavel.
- Acao recomendada.
- Icone.
- CTA quando fizer sentido.

Nunca mostrar telas em branco.

Empty State deve respeitar permissao, FeatureGate e plano. Nao sugerir acao que o usuario nao pode executar.

# TRATAMENTO DE ERROS

Toda tela deve tratar:

- Erro de API.
- 401.
- 403.
- 404.
- 500.
- Timeout.
- Conexao perdida.
- Sessao expirada.

Sempre informar o usuario. Nunca esconder erros.

Regras obrigatorias:

- 401 deve orientar reautenticacao ou sessao expirada.
- 403 deve deixar claro que a acao nao esta permitida.
- 404 deve informar recurso inexistente ou indisponivel.
- 500 deve informar falha interna sem expor detalhes sensiveis.
- Timeout e conexao perdida devem permitir nova tentativa quando fizer sentido.
- Respostas de API devem ser validadas antes de acessar listas, arrays ou campos opcionais.

# FEATURE GATE

Toda nova tela ou acao deve validar:

- Plano.
- Capability.
- Cargo.
- Tenant.

Nunca liberar interface sem validacao.

Nunca esconder apenas visualmente. O backend continua sendo a fonte da verdade, mas o frontend deve impedir fluxos incoerentes e comunicar bloqueios corretamente.

Padrao esperado:

- Validar capability antes de renderizar a acao.
- Validar permissao antes de exibir comandos sensiveis.
- Validar plano antes de prometer funcionalidade.
- Validar cargo antes de liberar navegacao ou tela operacional.

# SEGURANÇA

Nunca fazer:

- Hardcode de tenant.
- Hardcode de usuario.
- Hardcode de plano.
- Hardcode de permissoes.
- Hardcode de dados.

Tambem e obrigatorio:

- Nunca armazenar respostas sem validar arrays e formatos esperados.
- Nunca confiar apenas no frontend.
- Nunca expor dados de outro tenant.
- Nunca inferir permissoes por texto de menu.
- Nunca tratar mocks como dados reais.
- Nunca exibir informacao sensivel em mensagens de erro.

Auth multi-sessao e P0:

- preservar `sessionStorage['access_token']`;
- enviar `Authorization: Bearer <access_token>`;
- nao restaurar sessao de aba vazia por refresh cookie compartilhado;
- validar com `.agents/playbooks/auth/MULTI_SESSION_REGRESSION.md` quando auth/interceptor for alterado.

# PADRÕES DE COMPONENTES

Componentes devem ser:

- Pequenos.
- Reutilizaveis.
- Tipados.
- Sem duplicacao.
- Com props claras.
- Sem logica de negocio complexa.

Preferir composicao simples a abstracoes especulativas. Se a regra pertence ao dominio, manter proxima do fluxo ou service existente. Se a regra e compartilhada e ja existe hook ou guard, reutilizar.

# FORMULÁRIOS

Todo formulario deve possuir:

- Validacao.
- Mensagens claras.
- Loading.
- Botao desabilitado durante envio.
- Feedback de sucesso.
- Feedback de erro.
- Mascaras quando necessario.
- Campos obrigatorios destacados.

Regras adicionais:

- Nao permitir duplo envio.
- Preservar dados digitados quando um erro recuperavel ocorrer.
- Confirmar permissoes antes de acoes sensiveis.
- Nao criar validacoes divergentes do backend.

# TABELAS

Toda tabela deve validar:

- Loading.
- Empty State.
- Paginacao.
- Busca.
- Filtros.
- Ordenacao.
- Responsividade.
- Scroll horizontal quando necessario.

Nunca quebrar layout.

Quando dados forem parciais, pendentes ou agregados por fallback, a tela deve comunicar a limitacao. Nunca exibir total parcial como se fosse dado definitivo.

# MODAIS

Todo modal deve possuir:

- Fechar por ESC quando permitido.
- Fechar por botao.
- Loading.
- Erro.
- Confirmacao para acoes destrutivas.
- Foco acessivel.
- Responsividade.

Modais nao devem esconder estado critico. Acoes destrutivas devem deixar consequencia clara e exigir confirmacao explicita.

# ACESSIBILIDADE

Verificar:

- ARIA.
- Labels.
- Contraste.
- Foco.
- Navegacao por teclado.
- Leitor de tela.

Nunca considerar acessibilidade opcional.

Controles acionaveis devem ter nome acessivel. Estados de loading, erro e bloqueio por permissao devem ser compreensiveis sem depender apenas de cor.

# PERFORMANCE

Evitar:

- Re-renderizacoes desnecessarias.
- Consultas duplicadas.
- Componentes gigantes.
- Estados duplicados.
- Bundles excessivos.

Sempre reutilizar hooks e services existentes.

Regras praticas:

- Buscar dados uma vez por fluxo quando possivel.
- Evitar polling sem necessidade clara.
- Evitar transformar dados pesados dentro do render.
- Nao adicionar dependencia nova sem justificativa forte.
- Preferir padroes ja instalados no projeto.

# TESTES OBRIGATÓRIOS

Antes de concluir qualquer alteracao frontend, executar os testes compativeis:

- Typecheck.
- Lint.
- Build.
- Testes.
- Validacao de responsividade.
- Validacao de FeatureGate.
- Validacao de permissoes.
- Validacao de plano.

Sempre registrar:

- Quais testes foram executados.
- Quais testes nao foram executados.
- Por que algum teste nao foi executado.
- Quais falhas ocorreram.

Nunca ocultar falhas.

Playwright deve provar a jornada quando a tarefa declara funcionamento real. Pagina carregada, snapshot visual ou health 200 nao provam backend, permissao, tenant, plano ou regra de negocio.

# DEFINIÇÃO DE PRONTO

Uma alteracao frontend somente estara pronta quando:

- Codigo concluido.
- Sem duplicacao.
- Responsivo.
- Acessivel.
- FeatureGate validado.
- Permissoes validadas.
- Plano validado.
- Loading implementado.
- Erro implementado.
- Empty State implementado.
- Testes executados.
- Documentacao atualizada.
- `docs/current/STATUS_PROJETO.md` atualizado.

Se qualquer item nao puder ser concluido, registrar pendencia e risco no relatorio.

# CHECKLIST RÁPIDO

Use antes de finalizar qualquer microsprint frontend:

- [ ] Li `docs/current/STATUS_PROJETO.md`?
- [ ] Li `.agents/core/AGENTE_IDE_ROADMAP.md`?
- [ ] Li `.agents/core/Agents.md`?
- [ ] Localizei a tela correta?
- [ ] Procurei componente existente?
- [ ] Procurei hook existente?
- [ ] Procurei service existente?
- [ ] Reutilizei o que ja existia?
- [ ] Evitei duplicacao?
- [ ] Justifiquei qualquer componente novo?
- [ ] Esta responsivo em desktop?
- [ ] Esta responsivo em notebook?
- [ ] Esta responsivo em tablet?
- [ ] Esta responsivo em celular?
- [ ] Loading implementado?
- [ ] Empty State implementado?
- [ ] Erros tratados?
- [ ] 401 tratado?
- [ ] 403 tratado?
- [ ] 404 tratado?
- [ ] 500 tratado?
- [ ] FeatureGate validado?
- [ ] Plano validado?
- [ ] Permissoes validadas?
- [ ] Cargo validado?
- [ ] Tenant preservado?
- [ ] Acessibilidade validada?
- [ ] Performance revisada?
- [ ] Typecheck executado?
- [ ] Lint executado?
- [ ] Build executado?
- [ ] Testes executados?
- [ ] Documentacao atualizada?
- [ ] `docs/current/STATUS_PROJETO.md` atualizado?
- [ ] Relatorio da microsprint gerado?
