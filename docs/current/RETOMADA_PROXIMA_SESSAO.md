## Atualização de continuidade pós-backup — 2026-12-18

- Restore focal: 8 arquivos de checkpoint/readiness/memória copiados do D: para uma raiz C: nova; hashes iguais, 643.089 bytes.
- Backup residual: `D:\PubSystem-Preservacao-OP41-20261218`, 2.190 itens / 9.595.872.139 bytes, 2.190 hashes validados, ACL só proprietário/SYSTEM. O projeto original D: ficou intacto.
- Os arquivos do manifesto selecionado não tiveram duplicata exata no mesmo caminho do projeto original D:. Equivalência em outros caminhos não foi pesquisada. Arquivos com recuperação GitHub não demonstrada foram mantidos.
- Próxima recuperação após formatação: usar clone GitHub e PR #655, restaurar checkpoints e memória deste backup e confrontar os artefatos residuais com o projeto original no D:. Confirmar o backup privado pelo manifesto/ledger em D: sem publicar seus caminhos.
- Pendência crítica: PostgreSQL 17 está ativo. Consulta agregada a transações solicitou autenticação não disponível; nenhum dump consistente foi criado e nenhum volume ativo foi copiado. Manter `NO_GO_FORMATACAO` até o proprietário confirmar a consulta/backup seguro.
- O saldo selecionado não é inventário completo: 168 nós de diretório ficaram fora dos 2.182 arquivos e a equivalência com GitHub não foi mapeada arquivo a arquivo. Não afirmar zero conteúdo exclusivo em C:.

# Handoff OP41 — issue #554 — 2026-12-18

## Estado remoto

- Issue #554 permanece OPEN; `GO_FORMATACAO=NO_GO`.
- Main consultada no clone documental independente: `73433a65186826448fc8031218da5a6c1022ae4e`.
- PR #556 preserva 11 arquivos proxy/lab; PR #557 provisionador; #558 hard-delete R2/GCS; #654 é patch sanitizado substituto da unidade #644 sem reescrever o histórico #644. Outros PRs de harness, infra, evidências e testes estão listados no ledger da issue.
- Nenhum merge, build completo, runtime/certificação, deploy, R6 ou operação destrutiva nesta etapa.

## Limites comprovados

- A reconciliação focal cobriu 54 worktrees no checkout e 12 refs/worktrees `op41/*`; as 10 unidades distintas encontradas têm correspondência remota. O escopo não cobre clones fora dessa listagem nem um denominador canônico de arquivos e dados.
- Bundles `order-e2e-login-selectors-20261209` e `order-e2e-tenant-login-slugs-20261209` permanecem intocados. Verificação histórica `git bundle verify` não basta: fetch/clone falhou por objeto commit ausente `4d44a1a0…` e cadeia ancestral incompleta referente a `fc415159…`. Esperar bytes/origem em D:; não repetir o mesmo fetch sem novos objetos.
- Outro objeto backend referido como `1a1e7dcc…` não está disponível no object store local consultado e o fetch remoto anterior respondeu `not our ref`. Classificar como objeto faltante na fonte consultada, recuperável somente se outra cópia original for encontrada.
- PR #644 mantém história antiga com valores numéricos de fixture que exigem revisão de segurança. Não reescrever nem force-push; usar #654 como substituição sanitizada.
- D: não foi acessado. Não há tamanho total confiável, SDDL verificado, nem prova de recuperação das credenciais cifradas. Verifique a seção “Procedimento D” no relatório de fechamento antes de operação autorizada.

## Próxima ação no Windows autorizado

Completar manifest allowlist por arquivo com origem C:, bytes, SHA-256, classe, estado de consistência e destino relativo; calcular espaço requerido mais margem, executar cópia para diretório D: novo, restringir ACL, validar hashes e fazer restore em diretório C: novo. Não copiar projeto completo, caches, volumes ativos, dump não consistente, credenciais em claro ou evidência bruta com PII/tokens. Se o allowlist ainda estiver incompleto, parar no preflight sem copiar.

Após o backup e a recuperação independente, atualizar os critérios da issue #554 com evidências. Não declarar `GO_FORMATACAO` enquanto existirem unidades sem correspondência ou o backup/restore não estiver demonstrado. A formatação será realizada pelo proprietário; a certificação de release segue gate separado.
