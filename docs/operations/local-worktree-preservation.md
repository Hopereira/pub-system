# Preservar RC1, RC2 e todas as worktrees locais ANTES de integrar

**Issues:** [#501](https://github.com/Hopereira/pub-system/issues/501) e [#493](https://github.com/Hopereira/pub-system/issues/493).

O PR #502 nasceu da main e **NAO inclui** os commits e alteracoes ainda exclusivos do computador do operador. Nenhuma copia local foi executada por esta alteracao remota. **Nao afirmar PRESERVADO** ate receber evidencias locais reais.

## GATE 0 — Snapshot verificavel no computador

Rodar em PowerShell, usando local de backup FORA do projeto, preferencialmente em outra unidade:

~~~powershell
& ".\scripts\preserve_local_worktrees.ps1" -Repo "D:\Ficando_rico\Projetos\pub-system" -BackupRoot "E:\PubSystem-Backups"
~~~

**Revisar o script antes de executar.** O script registra todas worktrees e seus HEADs/status, copia o checkout principal incluindo `.git` e `.worktrees`, copia worktrees externas separadamente, preserva arquivos ignorados/nao rastreados, produz `git bundle --all` e verifica a integridade do bundle. Nao faz reset, clean, checkout, merge, push ou deploy. A copia nao segue junctions do Windows (`/XJ`): revisar se existirem worktrees que dependam dessas pastas.

A pasta pode conter `.env`, segredos, dados pessoais e artefatos confidenciais. **Nao subir o snapshot nem o arquivo inventory.json ao GitHub.** Armazenar em volume de acesso restrito; confirmar espaco e resultado do Robocopy.

## GATE 1 — Inventario e objetos locais

~~~powershell
$Repo = "D:\Ficando_rico\Projetos\pub-system"
git -C $Repo worktree list --porcelain
git -C $Repo status --short
git -C $Repo rev-parse origin/main
git -C $Repo cat-file -t 75a6cf516027e080c45c894d0865289d8177d277
git -C $Repo cat-file -t 377554ee06961f8f3887cae1b3bc76b2554a4db3
~~~

Confirmar objetos RC1: codigo `af366df9`, HEAD final `75a6cf516027e080c45c894d0865289d8177d277`; RC2 `377554ee06961f8f3887cae1b3bc76b2554a4db3`, e todos os commits AUTH ainda presentes. A lista real inclui alteracoes nao commitadas e ignoradas que nao sao protegidas por `git bundle` sozinho.

## GATE 2 — Persistir commits locais no remoto sem publicar

Depois de inspecionar segredos, criar refs nomeadas de preservacao a partir dos commits efetivos e enviar **somente branches revisadas** ao remoto. O envio de branch pode disparar CI e preview; confirmar gatilhos antes de push. Nao incluir `.env`, chaves, logs, relatorios contendo tokens nem dados reais. Separar historicos de codigo e documentacao. Nao usar `--force` nem empurrar commits diretamente na main.

## GATE 3 — Integrar e implementar sem perder o passado

1. Inventariar e comparar worktrees AUTH, RC1, RC2, PRs #467/#477/#487/#490/#491/#492 e PR #502 com a main.
2. Criar mapa de proveniencia patch -> teste -> modulo -> persona -> tenant -> PR; evitar duplicar alteracoes absorvidas.
3. Quebrar em PRs pequenos, classificados por risco e dependencias. Testar impactos reais e duas empresas/tenants, mais BFF, backup, filas, WebSocket e financeiro.
4. Homologar em ambiente isolado; merge apenas com CI, autorizacao e protecao de deploy automatico. Produzir plano de rollback **compatível** com Auth sid e schema.
5. Atualizar **o mesmo** `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md` no fim da sessao, com SHAs de codigo/PR e evidencias de cada gate.

**Proibido ate GATE 0 comprovado:** `reset --hard`, `git clean`, `worktree prune`, exclusao de branches/worktrees, rebase destrutivo ou qualquer operacao que elimine historico. Produção continua inalterada.
