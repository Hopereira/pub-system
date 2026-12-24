

## Encerramento operacional — 18/12/2026; retomada 19/12/2026

Baselines previamente comprovadas permanecem: main `73433a65186826448fc8031218da5a6c1022ae4e`; 43 PRs OP41 integrados; 100 unidades lógicas, 100/100 refs e 188/188 blobs recuperados. Não repetir essas verificações sem alteração relevante. #554 permanece OPEN; PR #655 OPEN/DRAFT. O backup D: do escopo selecionado continua íntegro: 2.190 arquivos / 9.595.872.139 bytes, SHA-256 verificado, restore focal 8/8, ACL somente proprietário/SYSTEM, projeto original intacto. Criptografia adicional foi dispensada pelo proprietário.

- `GO_PRESERVACAO_GITHUB=COMPROVADO_NO_ESCOPO_ENUMERADO`; não prova 100% do C:.
- `GO_BACKUP_COMPLEMENTAR=COMPROVADO_NO_ESCOPO_2190`.
- `GO_DESLIGAMENTO=NAO_CONFIRMADO`: PostgreSQL 17 está Running e a ausência de transações não foi verificada; não interromper o serviço nem declarar desligamento seguro.
- `GO_FORMATACAO=NO_GO`: pendem (A) classificação dos 168 nós de diretório fora do manifesto — 111 em `.worktrees`, 57 fora — e (B) confirmar se há dados únicos de laboratório no PostgreSQL. A resposta do proprietário sobre dados únicos é `NÃO SEI`; não há autenticação para consulta agregada nem dump consistente identificado.
- `GO_RELEASE=NO_GO`, independente do gate de formatação.

### Retomada em 19/12/2026

Usar três slots somente para resolver esses dois saldos: Slot 1 classifica os 168 nós pela necessidade de preservação, sem auditoria funcional; Slot 2 consulta documentação/seeds/backups e verifica estado/transações do PostgreSQL, produzindo backup consistente apenas se houver dado único; Slot 3 valida apenas novos materiais preservados. Coordenador atualiza #554 e decide. Não repetir 100 unidades, refs/blobs ou hashes/restores dos 2.190 arquivos já comprovados. Não iniciar microsprint, testes, build, R6, merge ou deploy hoje.

# OP41 — fechamento residual da preservação pré-formatação

Data: 2026-12-18. Issue: [#554](https://github.com/Hopereira/pub-system/issues/554), OPEN.

## Base e método

O fechamento usou um clone isolado de GitHub `Hopereira/pub-system`, branch documental separada, com `main` em `73433a65186826448fc8031218da5a6c1022ae4e`. A raiz operacional dirty e as worktrees originais não foram alteradas. Foram usados os manifests, handoffs, registros da issue e uma reconciliação incremental delimitada; não houve análise funcional nem repetição de testes.

## Contagem sem duplicar substituições

- GitHub confirmou 100 PRs #555–#654, cada um com branch e SHA distintos; 93 OPEN/DRAFT, 7 fechados sem merge. Clone isolado recuperou 100/100 refs e 188/188 blobs dos arquivos alterados; contagens de arquivos batem com a API.
- #555 é o checkpoint documental e não conta como unidade de código/lab. #556–#654 somam 99 PRs, sendo 92 abertos e 7 fechados. #644 continua aberto, mas foi logicamente substituído pela cópia sanitizada #654, sem reescrita de histórico. Resultado: **91 unidades lógicas operacionais distintas** no intervalo #556–#654.
- As sete relações fechadas sem contagem são #562→#590, #571→#574, #573→#569, #577→#572, #582→#564, #583→#591 e #610→#606. #556 não é contado novamente quando aparece na reconciliação de branches locais.
- Reconciliação das 12 branches/worktrees `op41/*` locais: duas heads duplicadas/substituídas deixam 10 unidades distintas, correspondendo a #510, #511, #512, #513, #515, #516, #518, #536, #547 e #556. A unidade #556 já está no intervalo acima; somam-se nove unidades anteriores. Portanto, os registros existentes mapeiam **100 unidades lógicas** no total, sem contar o checkpoint #555.
- As 188 alterações dos 100 PRs representam 185 caminhos únicos; nos PRs #556–#654, 187 entradas representam 184 caminhos únicos. Sobreposições: #558/#626 no service/spec GCS com blobs diferentes e comportamentos distintos; #559/#568 no mesmo componente frontend com blobs diferentes. São candidatos separados que exigem reconciliação antes de integração, não uma implementação consolidada.

Esses totais descrevem as unidades enumeradas nos ledger/manifests existentes. Não são um denominador completo de todo o C:.

## Reconciliação residual C: → GitHub

Das 12 branches/worktrees `op41/*` listadas no Git, duas eram duplicadas/substituídas, restando 10 unidades distintas. Todas possuem correspondência remota nos PRs #510, #511, #512, #513, #515, #516, #518, #536, #547 e #556. Em duas worktrees dirty, um spec era idêntico à main exceto linha em branco final e já está coberto por #547; o outro item era somente um diretório locator de worktree para conteúdo coberto por #556. Nenhum arquivo residual exclusivo foi identificado nesse escopo. Isto não cobre clones externos à lista ou dados de volumes, portanto não comprova “zero trabalho relevante exclusivamente no C:”.

## Recuperação independente e classificação de objetos

Um único fetch no clone isolado trouxe refs de PR #555–#654. Os 100 commits e os 188 blobs dos arquivos alterados foram recuperados; a API confirmou branch/SHA de cada PR. Os objetos que continuam indisponíveis são classificados assim:

1. Bundles `order-e2e-login-selectors-20261209` e `order-e2e-tenant-login-slugs-20261209`: manifests registram hashes, mas omitem tamanho e paths completos. `git bundle verify` reportou história completa, porém clone/fetch anterior falhou no objeto `4d44a1a0c80b86e0852981ed45d5601779eecbcb`, na cadeia ancestral `fc415159787413717a797b2fd2e754ea5f7f8499`, com `did not send all necessary objects`. Bundles originais não foram lidos/modificados nesta rodada. Recuperar bytes/fontes pelo D: ou outra cópia autorizada; não repetir fetch idêntico.
2. Bundle `order-e2e-login-selectors-20261209`: base `882299407545334A6AC884F90AA0FF8A885363D8F727397FBE730BB46DDDF6C7`, candidate `26E9CBC981AB4455F3E190FA58F628E4833E3EB52A9767F6AE9CDC6309C822C1`, manifest `099E231508EBD01F44071CB2F7B92018C9E2D708AB58AA7609C5A6F53F3E133B`.
3. Bundle `order-e2e-tenant-login-slugs-20261209`: base SHA idêntico `26E9…9C822C1`, candidate `C9078240996DE6F3A945A138B1DD1B99EF9D33C7818324EB3D0FEDC4272FCC8E`, manifest `FA8428F1A6E6877A53FCF21D7AB0A64C2D1C8DE5B8A04B744B00A9187D1FF41B`; os manifests não listam paths alterados.
4. Outros bundles/arquivos conhecidos por registros anteriores: `candidate-18681bf2.bundle` SHA `A5B9DD612B34967FF452834D8C46A7602D041E0521E328AC59FD49B5F8E5C1C5`; `candidate-2577.bundle` SHA `107ED05428687944AE4B265B3709844C8F2813E06CAD9EBFCE94C82FFFEC325C`; integrated candidate `4b3f0a8b` SHA `D29519F6B920DCC8526EB5A1F10D1F73627FB27C5DCC3CFFA6C8D8B512DA9656`; bundle de origem `C:\PubSystem-Retomada-07\pubsystem-auth-multisession-04.bundle`, 19,032,225 bytes, SHA `1E7323AFC9357AFE6931430F8907DB9F124473AAA707E164CDD1F1CB00509209` (verify histórico passou; recuperação independente não foi feita); `.preservation.rar` SHA `B8D37691EB7C03CA9B71858C657969D28B7B2670AAED066E13B311E45762FACD` e `.worktrees.rar` SHA `B225C6C03C88248DBCF9385631BD8E7DDBBD71BD84C3351297F600D0618E9F9F` (extração/recuperação não verificada). Não foram tocados.
5. Objeto backend referido como `1a1e7dcc…`: OID/path/type completo indisponível no inventário consultado; object store local não o continha e fetch remoto anterior respondeu `not our ref`. A cópia sanitizada #654 preserva o delta conhecido, mas não recupera esse objeto original.
6. PR #644: pendência de segurança separada por valores numéricos de fixture presentes no histórico remoto. Não reescrever nem force-push; usar #654 como substituição sanitizada. Nenhum valor sensível é reproduzido aqui.

## Manifesto residual para D:

O ambiente atual não forneceu escrita autorizada no D:. Nenhuma leitura/cópia foi tentada. Esta relação é residual, não um inventário completo; capacidades e paths desconhecidos permanecem explicitamente pendentes.

| Material | Origem/referência existente | Integridade e capacidade | Ação futura autorizada |
|---|---|---|---|
| Raiz dirty, worktrees, patches e bundles locais | `C:\tmp\pubsystem-gate7-retomada-07`; checkout reportado `op08-continuity@9f28d94d…` | Manifesto residual com path/hash/bytes por arquivo não localizado; bundle `origin` path/hash/tamanho desconhecidos; `docs.zip` segue deletado | Allowlist por arquivo após reconciliação; não copiar projeto inteiro nem restaurar `docs.zip` |
| Dados únicos de labs PostgreSQL/Redis | Volumes citados nos handoffs, incluindo `op41-lab-v2-3cd5c45871-pgdata` e `…-redisdata` | Sem manifesto consistente, byte length ou hash; volume bruto não é backup recuperável | Dump consistente verificado ou snapshot offline unitário, depois restore sintético |
| Recovery PG17 pré-migration 179519 | Evidência SHA `E32AFF8F8EBE5B2FA677DCF2E17DC206277B8D1384DFC66BE1FD093C300A575B`; backup referido SHA `361C82F7DDD51C5313789C7C35F7D9F228C3D346B6C80979569AC3A7868CEC51` | SHA conhecidos; path exato do backup e bytes desconhecidos | Resolver path pelo manifest original e copiar apenas backup consistente necessário |
| Evidências brutas não publicáveis | Handoffs e labs; #641/#643 já têm cópias sanitizadas remotas | Paths/hashes/bytes dos originais únicos não reconciliados; alguns outputs Auth têm identificadores sintéticos de sessão | Quarentena privada, cópia somente de evidência única necessária, hash e ACL; nunca publicar PII/tokens/dumps |
| Memória, checkpoints e handoffs | `.agents/knowledge/`, `docs/current/`, `docs/sessions/`, `C:\Users\perei\.codex\memories\` | Hash/tamanho do estado dirty não coletados em manifesto completo; #555 e este PR preservam checkpoint/continuidade | Comparar versões e guardar somente notas/checkpoints necessários em backup privado protegido |
| Configuração/credenciais cifradas | STATUS menciona `tenant-admin-api.txt`, `credentials.txt`; manifesto ACL esperado está ausente | Valores não foram lidos; path absoluto, cifra/scope/SDDL/key recovery e bytes desconhecidos | Não copiar plaintext. Somente ciphertext/envelope com referência não secreta da chave e ACL. DPAPI por usuário/máquina não basta sem plano de recuperação pós-formatação |

**Requisito de espaço: DESCONHECIDO.** Nenhum manifesto consultado dá byte length total. No Windows autorizado, completar allowlist exata, somar bytes e reservar o maior entre 15% do payload ou 1 GiB de margem. O espaço para restore focal em C: também é desconhecido. Não estimar nem iniciar cópia com inventário incompleto.

## Procedimento PowerShell para o proprietário — não executado

Executar somente em sessão Windows autorizada com D: acessível. Os destinos abaixo são novos; se existirem, escolher outro sufixo, sem sobrescrita. A allowlist deve ter `inventoryComplete=true` e listar arquivos explicitamente com `sourcePath`, `destinationRelativePath`, `bytes`, `sha256`, `sensitivity`, `encryptionScope`, `recoveryKeyRef` e `consistency`. Não expandir diretórios implicitamente, nem incluir `PLAINTEXT_SECRET`, cache, projeto inteiro, volume bruto ou dump inconsistente.

```powershell
$ManifestPath = 'C:\tmp\OP41-preservation-manifest.json' # criar/revisar no Windows autorizado
$BackupRoot = 'D:\OP41-Preservation-20261218-01'
$RestoreRoot = 'C:\OP41-Restore-Verify-20261218-01'
$m = Get-Content -Raw -LiteralPath $ManifestPath | ConvertFrom-Json
if ($m.inventoryComplete -ne $true) { throw 'Inventário incompleto; não copiar.' }
$items = @($m.items | Where-Object include)
if (-not $items.Count) { throw 'Allowlist vazia.' }
if (Test-Path -LiteralPath $BackupRoot) { throw 'Destino D: já existe; escolher novo nome.' }
$bytes = [long](($items | Measure-Object -Property bytes -Sum).Sum)
$margin = [Math]::Max([long]1GB,[long][Math]::Ceiling($bytes * 0.15))
$free = (Get-PSDrive -Name D).Free
if ($free -lt ($bytes + $margin)) { throw "Espaço insuficiente: payload=$bytes margem=$margin livre=$free" }
$allowedConsistency = @('STATIC_FILE','DB_BACKUP_VERIFIED','OFFLINE_SNAPSHOT','OPAQUE_BUNDLE')
foreach ($i in $items) {
  if ($i.sensitivity -eq 'PLAINTEXT_SECRET') { throw 'Credencial em claro proibida.' }
  if ($i.sensitivity -eq 'ENCRYPTED_CREDENTIAL' -and (-not $i.encryptionScope -or -not $i.recoveryKeyRef)) { throw 'Falta plano de recuperação da credencial cifrada.' }
  if ($i.consistency -notin $allowedConsistency) { throw 'Consistência não permitida.' }
  if ([IO.Path]::GetPathRoot([IO.Path]::GetFullPath($i.sourcePath)) -ine ('C:' + [IO.Path]::DirectorySeparatorChar)) { throw 'Origem precisa ser um arquivo explicitamente allowlisted em C:.' }
  if ((Get-FileHash -LiteralPath $i.sourcePath -Algorithm SHA256).Hash -ine $i.sha256) { throw "Hash de origem divergiu: $($i.destinationRelativePath)" }
  if ((Get-Item -LiteralPath $i.sourcePath).Length -ne [long]$i.bytes) { throw "Tamanho de origem divergiu: $($i.destinationRelativePath)" }
}
New-Item -ItemType Directory -LiteralPath $BackupRoot | Out-Null
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $BackupRoot '/inheritance:r' '/grant:r' ("*$($sid):(OI)(CI)F") '*S-1-5-18:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Não foi possível aplicar ACL restrita; interromper.' }
foreach ($i in $items) {
  $dst = [IO.Path]::GetFullPath((Join-Path $BackupRoot $i.destinationRelativePath))
  $prefix = [IO.Path]::GetFullPath($BackupRoot) + [IO.Path]::DirectorySeparatorChar
  if (-not $dst.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) { throw 'Destino escapou da raiz D:.' }
  if (Test-Path -LiteralPath $dst) { throw 'Destino já existe; sem sobrescrita.' }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
  Copy-Item -LiteralPath $i.sourcePath -Destination $dst
  if ((Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash -ine $i.sha256) { throw "Hash no D: divergiu: $($i.destinationRelativePath)" }
}
$backupManifest = [PSCustomObject]@{ inventoryComplete=$true; payloadBytes=$bytes; itemCount=$items.Count; items=$items }
$backupManifestPath = Join-Path $BackupRoot 'backup-manifest.json'
if (Test-Path -LiteralPath $backupManifestPath) { throw 'Manifesto de destino já existe; sem sobrescrita.' }
$backupManifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $backupManifestPath -Encoding utf8

# Recuperação independente, após reinstalação, em uma raiz C: nova.
if (Test-Path -LiteralPath $RestoreRoot) { throw 'Destino de restore já existe; escolher novo nome.' }
$saved = Get-Content -Raw -LiteralPath $backupManifestPath | ConvertFrom-Json
if ($saved.inventoryComplete -ne $true) { throw 'Manifesto de backup incompleto.' }
$restoreBytes = [long](($saved.items | Measure-Object -Property bytes -Sum).Sum)
$freeC = (Get-PSDrive -Name C).Free
$restoreMargin = [Math]::Max([long]1GB,[long][Math]::Ceiling($restoreBytes * 0.15))
if ($freeC -lt ($restoreBytes + $restoreMargin)) { throw 'Espaço C: insuficiente para restore + margem.' }
New-Item -ItemType Directory -LiteralPath $RestoreRoot | Out-Null
foreach ($i in $saved.items) {
  $src = Join-Path $BackupRoot $i.destinationRelativePath
  if ((Get-FileHash -LiteralPath $src -Algorithm SHA256).Hash -ine $i.sha256) { throw "Hash do D: divergiu: $($i.destinationRelativePath)" }
  $dst = [IO.Path]::GetFullPath((Join-Path $RestoreRoot $i.destinationRelativePath))
  $restorePrefix = [IO.Path]::GetFullPath($RestoreRoot) + [IO.Path]::DirectorySeparatorChar
  if (-not $dst.StartsWith($restorePrefix,[StringComparison]::OrdinalIgnoreCase)) { throw 'Destino de restore escapou da raiz C:.' }
  if (Test-Path -LiteralPath $dst) { throw 'Destino de restore já existe; sem sobrescrita.' }
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
  Copy-Item -LiteralPath $src -Destination $dst
  if ((Get-FileHash -LiteralPath $dst -Algorithm SHA256).Hash -ine $i.sha256) { throw "Hash restaurado divergiu: $($i.destinationRelativePath)" }
}
# DB_BACKUP_VERIFIED exige ainda restore em banco sintético isolado; hash não prova semântica.
```

O manifesto atual não está completo; o preflight deve interromper sem escrever. O script é procedimento preparado, não execução nem prova de backup. Antes da cópia, confirmar SDDL efetivo e plano real de recuperação para credenciais cifradas. Para arquivos criptografados por DPAPI, registrar a recuperação da chave fora do perfil/máquina que será formatada. Para backup de banco, hash não prova consistência semântica.

## Matriz de critérios de aceite #554

| Critério | Estado em 2026-12-18 | Evidência/pendência |
|---|---|---|
| Saldo canônico C: identificado | NÃO COMPROVADO | Reconciliação de 12 branches/worktrees OP41 e ledger, sem denominador de arquivos/clones/volumes |
| Todo código relevante preservado remotamente | PARCIAL | 100 unidades lógicas enumeradas, mas sem denominador completo; objetos indisponíveis permanecem |
| Laboratórios reproduzíveis versionados | PARCIAL | Vários scripts/harnesses preservados; dados/volumes únicos sem backup recuperável demonstrado |
| Materiais únicos preservados no D: com integridade/recuperação | NÃO EXECUTADO | Sem acesso autorizado de escrita; paths/bytes/ACL de vários itens desconhecidos |
| Checkpoints/handoffs/memória recuperáveis fora do C: | PARCIAL | #555 e este PR preservam checkpoint/docs; memória e estado dirty externo sem backup verificado |
| Checkout independente recupera branches e patches | PARCIAL | Clone isolado recuperou refs #555–#654 e 188 blobs; bundles históricos citados falham por objetos ausentes |
| Zero dependências exclusivas no C: | NÃO COMPROVADO | Sem inventário canônico; D: e dados de lab não recuperados |
| Nenhuma operação crítica ativa | NÃO VERIFICADO NESTE FECHAMENTO | Não houve inspeção de processos/DB nesta tarefa de preservação |
| Documentação vinculada à issue | PREPARADA NESTE PR | STATUS, Roadmap, relatório e handoff atualizados em clone independente |
| GO_FORMATACAO | NO_GO | Exige fechar lacunas acima; decisão independente de GO_RELEASE |

## Conclusão

Preservação remota das unidades enumeradas avançou, mas o saldo exclusivo total do C: e a recuperação do D: não estão provados. Manter #554 aberta e `GO_FORMATACAO=NO_GO`. Não executar formatação, merge de candidatos, R6, build completo, runtime, deploy ou operação destrutiva.


## Atualização de execução D: — 2026-12-18

### Resultado do backup residual

- Destino: `D:\PubSystem-Preservacao-OP41-20261218` (novo, sem sobrescrever o projeto original).
- 2.182 arquivos do conjunto residual do checkout: 9.595.229.050 bytes.
- Mais 8 checkpoints, readiness e arquivos de memória: 643.089 bytes.
- Total: 2.190 itens, 9.595.872.139 bytes. O espaço D: antes da escrita era 252.852.789.248 bytes livres.
- Cópia e verificação SHA-256 concluídas item a item: 2.190/2.190 aprovados, zero divergências. Manifesto e ledger de hashes estão no próprio D:, sob ACL protegida contra herança, somente proprietário e SYSTEM.
- Comparação por caminho relativo contra o projeto original D:: zero duplicatas idênticas; 17 caminhos existentes diferiam e 2.165 não existiam. Comparações de mesmo conteúdo em outros caminhos não foram feitas; por isso os resíduos incertos foram mantidos.
- Os dois RARs previamente testados permaneceram inalterados; SHA da cópia está na lista privada do backup. Testes de integridade não foram repetidos.
- Restore focal para C: nova: 8 de 8 arquivos, 643.089 bytes, hash igual ao original e ao backup.
- Nenhum valor de credencial foi lido/publicado. 28 arquivos com nomes indicativos de credencial/configuração foram incluídos no backup restrito; cópia verificada por hash.

### Limites e critérios pendentes

- O conjunto de 2.182 arquivos é um residual selecionado, não o inventário completo do C:. 168 nós de diretório não estavam representados como arquivos e não foram copiados. A correspondência GitHub por caminho para esses resíduos não está demonstrada; o conteúdo incerto enumerado foi mantido no D:.
- Nenhum dump PostgreSQL consistente foi identificado. Serviço PostgreSQL 17 está ativo; consultas agregadas read-only a `pg_stat_activity` falharam por autenticação. Nenhum volume ativo foi copiado ou interrompido. Atividade de transação e recuperação consistente dos dados exclusivos de laboratório não estão comprovadas.
- Um processo Playwright de outro contexto sem caminho PubSystem foi observado ocioso durante a amostra; não foi interrompido. Nenhuma operação Git, cópia, RAR, pg_dump ou build do PubSystem permaneceu ativa após a cópia.
- Decisão atual: `GO_FORMATACAO=NO_GO`. Pendentes apenas: confirmar atividade/transações PostgreSQL e se dados únicos precisam de dump consistente; classificar se os 168 nós fora do manifesto contêm estado local exclusivo; confirmar equivalência GitHub por arquivo somente onde for necessário. Não exigir GO_RELEASE nem certificação de capabilities.

A formatação cabe exclusivamente ao proprietário. Depois dela, usar GitHub como fonte central, D: como referência original e produção online apenas para comportamento já implantado.
