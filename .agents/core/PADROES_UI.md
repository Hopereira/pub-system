# PADRÕES UI DO PUBSYSTEM

Manual oficial de Interface, UX e Design System do PubSystem.

Toda IA ou desenvolvedor deve consultar este documento antes de criar ou modificar qualquer tela, componente visual ou fluxo de interacao.

Este documento complementa:

- `.agents/core/Agents.md`
- `.agents/core/AGENTE_IDE_ROADMAP.md`
- `.agents/core/CHECKLIST_FRONTEND.md`
- `docs/current/STATUS_PROJETO.md`
- `docs/current/TROUBLESHOOTING.md`
- `docs/architecture/`
- `docs/sessions/`

Base visual identificada:

- UI baseada em shadcn/ui, estilo `new-york`, Tailwind CSS e Radix.
- Tokens CSS em `frontend/src/app/globals.css`.
- Icones Lucide via `components.json`.
- Componentes primitivos em `frontend/src/components/ui/`.
- Layouts em `frontend/src/components/layout/`.
- Tabelas compartilhadas em `frontend/src/components/shared/`.
- Componentes por dominio em `frontend/src/components/<dominio>/`.

Nao criar nova linguagem visual sem decisao explicita. Reutilizar primeiro.

# PRINCÍPIOS DO DESIGN

Principios permanentes:

- Consistencia.
- Clareza.
- Rapidez.
- Simplicidade.
- Acessibilidade.
- Responsividade.
- Reutilizacao.
- Baixa carga cognitiva.

O PubSystem e um SaaS operacional. A interface deve servir a tarefa: registrar, consultar, comparar, decidir e agir com o menor atrito possivel.

# LAYOUT

Padroes obrigatorios:

- Sidebar: usar o padrao existente em `components/layout/Sidebar.tsx` para desktop.
- Topbar: usar o padrao existente em `components/layout/Header.tsx`.
- Menu mobile: usar o padrao existente em `components/layout/MobileMenu.tsx`.
- Containers: manter areas uteis previsiveis, com largura e padding consistentes entre modulos semelhantes.
- Espacamentos: seguir a escala Tailwind existente; evitar valores arbitrarios sem necessidade.
- Grids: usar grid para layouts 2D e flex para alinhamentos 1D.
- Cards: usar cards para unidades independentes de informacao, nao para embrulhar secoes inteiras.
- Breakpoints: respeitar desktop, notebook, tablet e celular.
- Drawer: usar para detalhes, selecao auxiliar e fluxos laterais; nao substituir pagina complexa por drawer.
- Area util: preservar espaco para leitura, toque e scroll sem sobrepor sidebar/topbar.
- Margens: manter ritmo consistente entre titulo, filtros, conteudo e acoes.

Nunca reinventar layouts para modulos semelhantes.

Padrao esperado de tela operacional:

```text
[Topbar]
[Sidebar] [Titulo + acao principal]
          [Filtros / busca]
          [Conteudo principal]
          [Paginacao / acoes secundarias]
```

# RESPONSIVIDADE

Toda interface deve funcionar em:

- Desktop.
- Notebook.
- Tablet horizontal.
- Tablet vertical.
- Celular.

Validar:

- Cards.
- Tabelas.
- Menus.
- Modais.
- Formularios.
- Botoes.
- Drawer.
- Scroll.
- Overflow.
- Orientacao da tela.

Regras:

- Sidebar desktop deve colapsar para menu mobile quando necessario.
- Tabela larga deve ter scroll horizontal ou representacao mobile adequada.
- Botoes de acoes frequentes devem continuar acessiveis por toque.
- Modais e drawers nao podem ultrapassar viewport.
- Textos longos devem quebrar linha sem sobrepor controles.

# HIERARQUIA VISUAL

Padronizar:

- Titulo: nome da tela ou fluxo, direto e especifico.
- Subtitulo: contexto curto, quando necessario.
- Descricao: explicar impacto ou criterio da tela, sem tutorial excessivo.
- Texto auxiliar: apoiar campos, limites e estados.
- Caption: metadados, datas, status secundario.
- Mensagens: claras, acionaveis e sem detalhes sensiveis.
- Alertas: apenas para informacao que muda decisao do usuario.
- Botoes primarios: acao principal da tela ou modal.
- Botoes secundarios: cancelar, voltar, filtrar, limpar, abrir detalhe.
- Acoes destrutivas: sempre visualmente distintas e confirmadas.

Evitar excesso de peso visual. Uma tela deve ter uma acao primaria clara; o restante deve apoiar a tarefa.

# COMPONENTES

Antes de criar componente novo, procurar equivalentes em:

- `frontend/src/components/ui/`
- `frontend/src/components/shared/`
- `frontend/src/components/layout/`
- `frontend/src/components/<dominio>/`

Padroes por componente:

- Botoes: usar `Button` existente; variantes primario, secundario, outline, ghost, link e destrutivo conforme intencao.
- Cards: usar `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`.
- Inputs: usar `Input` com `Label` e mensagem de erro.
- Textarea: usar para texto longo; nao usar input de linha unica para observacoes.
- Select: usar para lista fechada.
- Autocomplete: usar quando lista for grande ou pesquisavel.
- Checkbox: usar para multiplas escolhas independentes.
- Radio: usar para escolha unica entre poucas opcoes.
- Switch: usar para estado ligado/desligado imediato.
- Badge: usar para status ou classificacao curta.
- Chip: usar para filtros ativos ou selecoes pequenas.
- Tooltip: usar para explicar icone ou estado bloqueado; nao esconder regra critica apenas em tooltip.
- Accordion: usar para conteudo colapsavel secundario.
- Tabs: usar para separar visoes irmas dentro do mesmo contexto.
- Drawer: usar para detalhe lateral ou selecao auxiliar.
- Dialog/Modal: usar para confirmacao, formulario curto ou decisao bloqueante.
- Table: usar para dados comparaveis e listas administrativas.
- Paginacao: usar em listas que podem crescer.
- Skeleton: usar para carregamento estrutural.
- Toast: usar para feedback breve de sucesso/erro.
- Alert: usar para informacao persistente que precisa ser vista.
- Empty State: usar quando nao ha dados, com proximo passo claro.

Nunca criar componente duplicado se existir equivalente.

# ESTADOS DA INTERFACE

Toda tela deve prever:

- Loading.
- Skeleton.
- Erro.
- Sem dados.
- Sucesso.
- Aviso.
- Processando.
- Offline, quando aplicavel.

Nunca deixar o usuario sem feedback.

Regras:

- Loading inicial: preferir skeleton quando a estrutura da tela e conhecida.
- Loading parcial: manter conteudo ja carregado estavel.
- Processando: desabilitar acao que esta em andamento.
- Sucesso: confirmar o resultado e atualizar a tela.
- Erro: explicar o problema e oferecer acao possivel.
- Sem dados: orientar o proximo passo, respeitando permissao e plano.

# FORMULÁRIOS

Padronizar:

- Campos obrigatorios.
- Mensagens de erro.
- Validacao.
- Mascaras.
- Placeholders.
- Botao salvar.
- Botao cancelar.
- Confirmacao.
- Sucesso.
- Erro.

Regras:

- Label sempre visivel para campo editavel.
- Placeholder nao substitui label.
- Campo obrigatorio deve ser claro antes do envio.
- Erro deve aparecer junto ao campo quando o erro for especifico.
- Botao salvar deve ficar desabilitado durante envio.
- Cancelar deve preservar previsibilidade: fechar sem salvar ou voltar.
- Acao destrutiva dentro de formulario exige confirmacao.
- Validacao frontend nao substitui validacao backend.

# TABELAS

Padronizar:

- Busca.
- Filtros.
- Ordenacao.
- Paginacao.
- Colunas.
- Responsividade.
- Scroll horizontal.
- Acoes.
- Estados vazios.

Regras:

- Busca e filtros ficam antes da tabela.
- Acoes por linha devem manter posicao consistente.
- Colunas criticas aparecem primeiro.
- Colunas secundarias podem ser ocultadas ou agrupadas no mobile.
- Pagina atual, total e navegacao devem ser compreensiveis.
- Empty State de tabela deve dizer o que falta e o que fazer.
- Dados parciais devem ser marcados como parciais.

# MODAIS

Todo modal deve possuir:

- Titulo.
- Descricao.
- Botao principal.
- Botao cancelar.
- Fechar.
- ESC quando permitido.
- Responsividade.
- Loading.
- Erro.
- Confirmacao para acoes destrutivas.

Regras:

- Modal deve ter uma decisao principal.
- Modal nao deve virar pagina completa.
- Foco deve iniciar no titulo, primeiro campo ou acao segura, conforme contexto.
- Fechar por ESC deve ser desativado apenas se houver risco de perda ou fluxo critico.
- Acoes destrutivas devem usar texto explicito e confirmacao.

# CORES

Usar os tokens existentes de `globals.css`:

- Primaria.
- Secundaria.
- Sucesso.
- Aviso.
- Erro.
- Informacao.
- Neutros.

Principios:

- Acao primaria usa a cor primaria.
- Acao secundaria usa variante secundaria, outline ou ghost.
- Acao destrutiva usa o padrao destrutivo.
- Sucesso, aviso, erro e informacao devem ser semanticamente consistentes.
- Neutros sustentam layout, bordas, textos auxiliares e superficies.
- Contraste deve ser validado.

Nunca utilizar cores diferentes para a mesma acao em modulos distintos.

# ÍCONES

Padronizar:

- Tamanho.
- Uso.
- Posicao.
- Espacamento.
- Consistencia.

Regras:

- Usar Lucide, conforme `components.json`.
- Icone em botao deve ter tamanho visual consistente com o `Button`.
- Icone antes do texto em acoes e navegacao.
- Icone sozinho exige `aria-label` ou texto acessivel.
- Evitar excesso de icones em tabelas densas.
- Nao misturar bibliotecas de icones sem necessidade real.

# ACESSIBILIDADE

Validar:

- ARIA.
- Contraste.
- Foco.
- Leitor de tela.
- Teclado.
- Labels.
- Mensagens claras.

Nunca tratar acessibilidade como opcional.

Regras:

- Todo controle interativo deve ser acessivel por teclado.
- Foco visivel deve ser preservado.
- Dialogs, drawers, dropdowns e menus devem ter comportamento acessivel.
- Nao comunicar estado apenas por cor.
- Loading, erro e bloqueio por plano/permissao devem ser compreensiveis.

# PERFORMANCE VISUAL

Preferir:

- Lazy loading.
- Virtualizacao para listas grandes.
- Paginacao.
- Skeleton em vez de spinner quando apropriado.

Evitar:

- Animacoes excessivas.
- Re-render visual sem necessidade.
- Tabelas gigantes sem paginacao.
- Imagens pesadas sem carregamento adequado.
- Modais com conteudo pesado carregado antes da abertura.

Motion deve transmitir estado ou feedback. Em UI operacional, transicoes devem ser curtas e discretas.

# COERÊNCIA ENTRE MÓDULOS

Garantir que:

- As mesmas acoes tenham o mesmo comportamento visual.
- Os mesmos componentes tenham o mesmo estilo.
- As mesmas mensagens tenham o mesmo tom.
- Os mesmos fluxos tenham a mesma sequencia.

Exemplos obrigatorios:

- Salvar sempre usa a mesma hierarquia visual de acao primaria.
- Excluir sempre usa confirmacao e estilo destrutivo.
- Filtros ficam sempre antes da lista/tabela.
- Busca segue sempre o mesmo padrao de campo e posicao.
- Paginacao segue sempre o mesmo padrao visual e textual.
- Feature bloqueada por plano sempre comunica bloqueio e caminho para plano/configuracao.

# UX

Metas permanentes:

- Menor numero possivel de cliques.
- Feedback imediato.
- Fluxos previsiveis.
- Confirmacao apenas quando necessaria.
- Acoes destrutivas sempre confirmadas.
- Nunca bloquear o usuario sem explicacao.

Regras:

- Usuario deve entender onde esta, o que pode fazer e o que aconteceu.
- Evitar telas que exigem memorizacao de regra.
- Fluxos recorrentes devem manter a mesma ordem.
- Operacoes longas devem comunicar progresso ou processamento.
- Bloqueios por permissao, plano ou FeatureGate devem ser claros e respeitosos.

# DEFINIÇÃO DE PRONTO

Uma interface somente sera considerada pronta quando:

- [ ] Responsiva.
- [ ] Acessivel.
- [ ] Consistente.
- [ ] Sem duplicacao.
- [ ] Reutilizando componentes.
- [ ] Loading implementado.
- [ ] Erro implementado.
- [ ] Empty State implementado.
- [ ] FeatureGate validado.
- [ ] Permissoes validadas.
- [ ] Testes executados.
- [ ] Documentacao atualizada.

Se algum item nao se aplica, justificar no relatorio.

# EXEMPLOS DE BOAS PRÁTICAS

Exemplos ilustrativos em Markdown/ASCII. Nao sao codigo de producao.

## Estrutura de cards

```text
[Card]
  Titulo curto
  Descricao objetiva
  Conteudo principal
  Acao secundaria        Acao primaria
```

Evitar:

```text
[Card dentro de card]
  [Card decorativo]
    Conteudo repetido
```

## Hierarquia de botões

```text
Cancelar                         Salvar
[outline/ghost]                  [primary]

Excluir
[destructive + confirmacao]
```

## Tabela desktop vs. mobile

```text
Desktop:
Busca | Filtros
Coluna A | Coluna B | Status | Acoes
Paginacao

Mobile:
Busca
Filtros
[Linha como bloco compacto]
  A
  B
  Status
  Acoes
```

## Skeleton

```text
Titulo real da tela
[skeleton filtro]
[skeleton linha 1]
[skeleton linha 2]
[skeleton linha 3]
```

## Estados vazios

```text
Nenhum item encontrado
Explique o estado em uma frase.
[Acao recomendada, se o usuario tiver permissao]
```

## Fluxos de confirmação

```text
Excluir item?
Esta acao nao pode ser desfeita.

Cancelar                         Excluir
```

# CHECKLIST RÁPIDO

Use antes de finalizar qualquer alteracao visual:

- [ ] Reutilizei componentes?
- [ ] Mantive consistencia visual?
- [ ] Esta responsivo?
- [ ] Ha Loading?
- [ ] Ha Empty State?
- [ ] Ha tratamento de erro?
- [ ] Acessibilidade validada?
- [ ] Fluxo intuitivo?
- [ ] FeatureGate/plano/permissao conferidos?
- [ ] Documentacao atualizada?
