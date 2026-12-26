# OP41 P0 — checkpoint de preservação pré-formatação (#554)

Data: 2026-12-18  
Issue: https://github.com/Hopereira/pub-system/issues/554  
Estado: `NO_GO_FORMATACAO`; issue deve permanecer aberta.

## Decisão e escopo

A decisão do proprietário estabelece que `GO_FORMATACAO` é independente de `GO_RELEASE`. Publicar melhorias certificadas e não certificadas por unidades isoladas, depois de revisão e sanitização. Versionar laboratórios, testes, scripts e evidências sanitizadas. Não fazer deploy produtivo nem aumentar orçamento. A formatação cabe exclusivamente ao proprietário.

Após reinstalação, usar GitHub como fonte central, D: como referência original, produção online para evidência do comportamento implantado e laboratórios para certificar candidatos. Não exigir auditoria completa do D: nem `GO_RELEASE` antes da formatação.

## Baseline lida nesta retomada

- Checkout local: `op08-continuity@9f28d94dcf3a0bcee904cd768dce7fabc547878d`, dirty; `docs.zip` está deletado no worktree e foi preservado.
- `origin` local aponta para bundle, sem ref `origin/main`.
- Main GitHub reportada na issue: `73433a65186826448fc8031218da5a6c1022ae4e`; validada read-only como HEAD antes desta branch documental.
- Issue #554 está aberta e sem comentários no momento da leitura.
- Dois agentes fizeram leituras focais dos handoffs/inventários existentes; nenhum alterou arquivos. Não foi iniciada auditoria global.

## Critérios de aceite

| Critério #554 | Estado | Evidência/limite |
|---|---|---|
| Saldo canônico de trabalho exclusivo de C: identificado | PENDENTE | Não há ledger completo nos handoffs consultados. |
| Trabalho relevante de C: preservado no GitHub, com unidade → branch/SHA/PR | PENDENTE | Esta entrega documental isolada está em PR; o restante do acervo não foi publicado nesta retomada. |
| Labs reproduzíveis versionados; materiais únicos/sensíveis preservados no D: e recuperáveis | PENDENTE | D: não foi acessado; este ambiente não concede acesso de escrita. Bundle histórico não preserva sozinho estados dirty/untracked. |
| Checkpoints, handoffs e memória recuperáveis fora de C: | PARCIAL | Este checkpoint fica em branch/PR remoto; recovery integral ainda não executado. |
| Checkout limpo recupera branches e reconstrói prova focal | PENDENTE | Não executado nesta retomada. |
| Sem dependências relevantes exclusivas de C: ou operações críticas ativas | PENDENTE | Não demonstrado pelos inventários existentes. |
| STATUS, roadmap, continuidade e readiness vinculados à issue | PARCIAL | Atualizados localmente no checkout dirty; essas edições locais ainda precisam de PR documental. |
| Decisão fundamentada de formatação | NO_GO_FORMATACAO | Critérios pendentes acima; proprietário decide e executa a formatação. |

## Próximas ações

1. Retomar os inventários existentes, sem repetir auditorias gerais, e escolher unidades preserváveis.
2. Classificar cada unidade quanto a código, testes, lab, estado dirty/untracked, segredos/dados pessoais e dependências; não publicar segredos, dumps, dados pessoais ou credenciais.
3. Publicar unidades isoladas imediatamente após revisão, mesmo quando ainda não certificadas; registrar em #554 branch, SHA, PR e evidência por entrega.
4. Preservar os materiais únicos de lab em D: por fluxo autorizado e comprovar hash e recuperação antes de considerar esse critério atendido.
5. Fazer clone/checkout independente a partir do GitHub e comprovar recuperação das branches e provas focais.
6. Manter #554 aberta até todos os critérios comprovados. Manter `RELEASE=NO_GO`, Gate Zero `NOT_CERTIFIED`, Gate 7 `PARCIAL/OPEN`, Op41 `PARCIAL`; esses estados não bloqueiam formatação quando os critérios #554 forem satisfeitos.

## Limites desta entrega

Nenhum código/lab do acervo foi publicado nesta entrega; nenhuma alteração foi feita em produção; D: não foi acessado; não houve testes nem reconstrução de ambiente. Este documento é um checkpoint de continuidade, não certificação de preservação integral nem autorização para formatar.
