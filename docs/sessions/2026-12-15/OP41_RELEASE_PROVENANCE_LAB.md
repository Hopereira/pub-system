# OP41 — proveniência de imagem e rollback em laboratório

## Estado desta unidade

Este runbook foi preparado no branch `codex/release-provenance-672fe`, baseado em `origin/main` `2846e8de309ae31e2638f808c0ba2f0b003d02a3`. Em 2026-12-16 foi executado um build local restrito, export/cópia/load e um ensaio sintético de rollback no Docker Desktop Linux/amd64. Os comandos exemplificativos abaixo não foram executados literalmente; os limites e as diferenças do ensaio local estão registrados nesta nota. O ensaio não usou SSH, produção, banco, rede de aplicação ou Nginx real.

O ensaio aprovado anteriormente cobre três testes com Docker fake: helper de start/park, correspondência do previous.imageId e divergência fail-closed. Ele não certifica imagem real, daemon, banco, Nginx ou produção.

## Evidência local executada — 2026-12-16

- Worktree: `C:\tmp\op41-pg-gate7-efc2-20261215\wt-release-672fe`; commit exato `e24391ca16f80a3724f0069989638b89d687f9c5`; worktree limpa antes do build.
- Preflight: Docker `29.9.3`, daemon Linux/amd64, sem containers ativos; buildx aceitou limites `memory=2560m` e `cpu-quota=200000`. O host tinha 3.66 GiB livres no início do build.
- Build único com `backend/Dockerfile.micro`, plataforma `linux/amd64`, tag `pub-backend:e24391ca16f80a3724f0069989638b89d687f9c5`, source OCI `https://github.com/Hopereira/pub-system`, revision igual ao commit e `created=2026-12-16T03:57:39Z`.
- O `.Id` local foi `sha256:4eaf4ecc6fe902e67d1424d0a69a04968ece8355dae881893b1034b207906e97`; depois do `docker load`, `.Id`, revision label, source label, creation label e `linux/amd64` continuaram iguais. O log de build informou cinco vulnerabilidades npm moderadas.
- O arquivo `pub-backend-e24391ca16f80a3724f0069989638b89d687f9c5.tar.gz` teve 91,717,047 bytes. O hash SHA-256 da origem, cópia de transferência e sidecar coincidiu: `3d63778e27ae7ba0b0e19ff7c1d1dd1a799ae710a1de2c5cc94a0729cac9cee7`. O hash e o tamanho foram validados antes do `docker load`.
- Evidências locais preservadas em `C:\tmp\op41-release-provenance-e24391` (incluem tar/sidecar, snapshots sanitizados de releases.json, logs de rollback e o wrapper sintético).

### Ensaio negativo: previous.imageId divergente

- HOME temporário, estado inicial `active-color=blue`, `previous.imageId` SHA-256 válido porém diferente do `.Image` do container green.
- O wrapper saiu com código 1 e a mensagem `rollback candidate image ID differs from releases.json previous.imageId` antes de iniciar o candidato, chamar o update sintético do Nginx ou registrar rollback.
- O estado permaneceu fail-closed: cor ativa blue, sentinel do Nginx sintético intacto, blue running e green exited; nenhum container foi removido.

### Ensaio positivo: previous.imageId correspondente

- HOME e containers sintéticos exclusivos da execução `20261216-e8c4dd74`; `releases.json.previous.imageId` era igual ao `.Image` retornado pelo Docker para o container green e ao `.Id` da imagem construída.
- O wrapper concluiu com código 0: iniciou o container green, passou pelos checks locais sintéticos de health/readiness, atualizou um arquivo Nginx sintético para a porta 3002, atualizou `active-color` para green, registrou um `rollbackEvent` e estacionou blue.
- A atualização de `releases.json` foi exercitada por um shim Python limitado ao filtro usado por `register_rollback`, pois `jq` não estava disponível no Git Bash. Um selftest separado confirmou active/previous, imageId/containerName, evento e contador; isso não certifica o executável `jq` real.
- A primeira tentativa positiva (`20261216-f2348d1e`) passou identidade, start e readiness sintéticos, mas parou em `register_rollback` porque a versão inicial do shim não reconheceu a chamada jq de 17 argumentos. O estado parcial ficou apenas no HOME temporário (active-color green, metadata não reconciliada); snapshots e log foram preservados. Após corrigir o shim e validar a transformação JSON separadamente, o caso positivo foi repetido uma vez com os nomes novos `20261216-e8c4dd74` e concluiu.
- Health local/externo e Nginx foram substituídos por funções de teste. O ensaio não certifica health real, configuração/reload do Nginx, banco, rede da aplicação nem um rollback entre imagens diferentes.
- Os quatro containers sintéticos criados por esta unidade foram preservados e parados. Todos usam `network=none`, sem bindings de portas e `Mounts=[]`; não foram criadas redes nem volumes. O inventário final tem zero containers ativos. Os estados `Exited (137)` vieram dos comandos `docker stop` com timeout (OOMKilled=false), não de OOM.
- O daemon continha recursos históricos parados e não era um daemon vazio dedicado. Foram usados somente nomes novos exclusivos, sem alterar/remover containers, imagens, volumes ou redes anteriores. `docker-compose.micro` não foi usado.

## Contrato de proveniência revisado

- A imagem recebe tag com o SHA Git completo e labels OCI de source, revision e creation time.
- O runner registra docker image inspect .Id, plataforma linux/amd64 e SHA-256 do arquivo .tar.gz exportado.
- A etapa de transferência verifica o hash do arquivo antes do docker load e compara .Id, revision label e plataforma com os valores do mesmo build.
- O deploy valida também o SHA do checkout que executará o script. O rollback lê releases.json.previous.imageId e compara com docker inspect <container> --format '{{.Image}}' antes de iniciar o candidato.
- .Id é o identificador SHA-256 da imagem no daemon. O workflow não publica a imagem em registry; portanto não há RepoDigest de registry nesta trilha. O hash do tar identifica os bytes transferidos.
- Tag SHA sozinha não é imutável. A verificação de .Id é necessária e os comandos abaixo nunca retagueiam a imagem como latest.
- O primeiro deploy sem release anterior não tem previous.imageId; o rollback deve recusar esse estado.

## Build e export local — Git Bash

Executar somente num builder Linux/amd64 isolado, a partir de um commit limpo e revisado. Não executar com os diffs locais desta candidata: eles ainda estão sem commit e não correspondem ao HEAD registrado. Não usar a VM Oracle nem o checkout D:.
Defina EXPECTED_REVISION como o SHA completo do commit revisado antes de rodar o bloco. Mantenha a mesma sessão Bash para reutilizar OUT_DIR, IMAGE_ID e os outros metadados no bloco de cópia.

    set -euo pipefail

    # Defina EXPECTED_REVISION para o SHA completo revisado antes de continuar.
    test -n "$EXPECTED_REVISION"
    REVISION="$(git rev-parse HEAD)"
    test "$REVISION" = "$EXPECTED_REVISION"
    test -z "$(git status --porcelain)"
    [[ "$REVISION" =~ ^[0-9a-f]{40}$ ]]

    SOURCE="https://github.com/Hopereira/pub-system"
    CREATED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    IMAGE="pub-backend:$REVISION"
    OUT_DIR="$(mktemp "/tmp/op41-release-$REVISION.XXXXXX")"
    ARCHIVE_NAME="pub-backend-$REVISION.tar.gz"
    ARCHIVE="$OUT_DIR/$ARCHIVE_NAME"

    docker build --platform linux/amd64 \
      -f backend/Dockerfile.micro \
      --build-arg "OCI_SOURCE=$SOURCE" \
      --build-arg "OCI_REVISION=$REVISION" \
      --build-arg "OCI_CREATED=$CREATED" \
      -t "$IMAGE" ./backend

    IMAGE_ID="$(docker image inspect --format '{{.Id}}' "$IMAGE")"
    IMAGE_PLATFORM="$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$IMAGE")"
    IMAGE_REVISION="$(docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$IMAGE")"
    test "$IMAGE_ID" != ""
    [[ "$IMAGE_ID" =~ ^sha256:[0-9a-f]{64}$ ]]
    test "$IMAGE_PLATFORM" = "linux/amd64"
    test "$IMAGE_REVISION" = "$REVISION"

    docker save "$IMAGE" | gzip > "$ARCHIVE"
    (
      cd "$OUT_DIR"
      sha256sum "$ARCHIVE_NAME" > "$ARCHIVE_NAME.sha256"
    )
    ARCHIVE_SHA256="$(sha256sum "$ARCHIVE" | cut -d ' ' -f1)"
    cat > "$OUT_DIR/provenance.env" <<EOF
    IMAGE_TAG=$REVISION
    IMAGE_ID=$IMAGE_ID
    IMAGE_REVISION=$IMAGE_REVISION
    IMAGE_PLATFORM=$IMAGE_PLATFORM
    ARCHIVE_SHA256=$ARCHIVE_SHA256
    BUILD_CREATED=$CREATED
    EOF
    git show "$REVISION:scripts/rollback-global.sh" > "$OUT_DIR/rollback-global.sh"
    printf 'Artifact directory: %s\n' "$OUT_DIR"
    cat "$OUT_DIR/provenance.env"

O arquivo provenance.env contém apenas metadados não secretos. Guarde o diretório e o commit exato juntos. Um novo build pode gerar outro .Id porque OCI_CREATED e as imagens-base podem mudar.

## Cópia e load em daemon de laboratório

Usar um host Linux/amd64 dedicado ao laboratório, sem containers ou redes OP41 existentes. LAB_KNOWN_HOSTS deve conter um pin obtido e verificado por canal confiável; não usar ssh-keyscan.

    set -euo pipefail
    test -n "$LAB_TARGET"       # usuário@host isolado de laboratório
    test -n "$LAB_KEY"          # chave exclusiva do laboratório
    test -n "$LAB_KNOWN_HOSTS"  # arquivo com pins previamente verificados
    LAB_DIR="op41-release-lab/$REVISION"

    ssh -i "$LAB_KEY" -o "UserKnownHostsFile=$LAB_KNOWN_HOSTS" -o StrictHostKeyChecking=yes \
      "$LAB_TARGET" "mkdir -p \"\$HOME/$LAB_DIR\""
    scp -i "$LAB_KEY" -o "UserKnownHostsFile=$LAB_KNOWN_HOSTS" -o StrictHostKeyChecking=yes \
      "$ARCHIVE" "$ARCHIVE.sha256" "$OUT_DIR/provenance.env" "$OUT_DIR/rollback-global.sh" \
      "$LAB_TARGET:$LAB_DIR/"

Carregar o arquivo copiado remotamente, sem reconstruir nem aplicar outra tag:

    ssh -i "$LAB_KEY" -o "UserKnownHostsFile=$LAB_KNOWN_HOSTS" -o StrictHostKeyChecking=yes \
      "$LAB_TARGET" "cd \"\$HOME/$LAB_DIR\" && bash -s" <<'LAB_LOAD'
    set -euo pipefail
    source ./provenance.env
    ARCHIVE="pub-backend-$IMAGE_TAG.tar.gz"

    sha256sum -c "$ARCHIVE.sha256"
    TRANSFER_SHA256="$(sha256sum "$ARCHIVE" | cut -d ' ' -f1)"
    test "$TRANSFER_SHA256" = "$ARCHIVE_SHA256"
    gzip -dc "$ARCHIVE" | docker load

    IMAGE="pub-backend:$IMAGE_TAG"
    test "$(docker image inspect --format '{{.Id}}' "$IMAGE")" = "$IMAGE_ID"
    test "$(docker image inspect --format '{{ index .Config.Labels \"org.opencontainers.image.revision\" }}' "$IMAGE")" = "$IMAGE_REVISION"
    test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$IMAGE")" = "$IMAGE_PLATFORM"
    LAB_LOAD

## Menor ensaio de rollback com a imagem exata

Pré-requisitos: daemon isolado e vazio; bash, curl, jq, Docker Linux/amd64; rede interna e instâncias PostgreSQL 17 e Redis novas, sem volume compartilhado. Não executar docker-compose.micro.yml: ele declara infra_postgres_data e pub-network como externos. Não reutilizar recursos preservados de Gate7/PROD-16.

No host isolado, depois do load, os comandos abaixo usam somente rede interna, credenciais descartáveis e a imagem identificada pelo IMAGE_ID. Requerem portas 3001/3002 livres e nomes pub-backend-blue/green livres no daemon dedicado.

    set -euo pipefail
    source ./provenance.env
    SHORT="$(printf '%s' "$IMAGE_TAG" | cut -c1-8)"
    NETWORK="op41-release-$SHORT"
    PG_NAME="op41-release-pg-$SHORT"
    REDIS_NAME="op41-release-redis-$SHORT"
    ARTIFACT_DIR="$HOME/op41-release-lab/$IMAGE_TAG"

    docker network create --internal "$NETWORK"
    docker run -d --name "$PG_NAME" --network "$NETWORK" --network-alias pg \
      --tmpfs /var/lib/postgresql/data:rw,size=1g \
      -e POSTGRES_USER=op41_lab -e POSTGRES_PASSWORD=op41_lab_only_password \
      -e POSTGRES_DB=op41_lab postgres:17-alpine
    docker run -d --name "$REDIS_NAME" --network "$NETWORK" --network-alias redis \
      redis:7-alpine
    until docker exec "$PG_NAME" pg_isready -U op41_lab -d op41_lab >/dev/null; do sleep 2; done
    until docker exec "$REDIS_NAME" redis-cli ping 2>/dev/null | grep -q PONG; do sleep 2; done

    cat > "$ARTIFACT_DIR/backend.env" <<'LAB_ENV'
    NODE_ENV=production
    DB_HOST=pg
    DB_PORT=5432
    DB_USER=op41_lab
    DB_PASSWORD=op41_lab_only_password
    DB_DATABASE=op41_lab
    DB_SSL=false
    REDIS_HOST=redis
    REDIS_PORT=6379
    JWT_SECRET=OP41_LAB_ONLY_JWT_SECRET_NOT_PRODUCTION_0123456789
    PUBLIC_COMANDA_TOKEN_SECRET=OP41_LAB_ONLY_PUBLIC_TOKEN_NOT_PRODUCTION_0123456789
    FRONTEND_URL=http://127.0.0.1:4000
    EMAIL_ENABLED=false
    GCS_BUCKET_NAME=
    GOOGLE_APPLICATION_CREDENTIALS=
    RLS_ENABLED=false
    LAB_ENV
    chmod 600 "$ARTIFACT_DIR/backend.env"

    docker run -d --name pub-backend-green --network "$NETWORK" \
      -p 127.0.0.1:3002:3000 --env-file "$ARTIFACT_DIR/backend.env" "$IMAGE_ID"
    for attempt in $(seq 1 120); do
      if curl -fsS http://127.0.0.1:3002/health/ready >/dev/null; then break; fi
      sleep 2
    done
    curl -fsS http://127.0.0.1:3002/health/ready >/dev/null
    docker stop pub-backend-green

    docker run -d --name pub-backend-blue --network "$NETWORK" \
      -p 127.0.0.1:3001:3000 --env-file "$ARTIFACT_DIR/backend.env" "$IMAGE_ID"
    for attempt in $(seq 1 120); do
      if curl -fsS http://127.0.0.1:3001/health/ready >/dev/null; then break; fi
      sleep 2
    done
    curl -fsS http://127.0.0.1:3001/health/ready >/dev/null

    BLUE_IMAGE_ID="$(docker inspect --format '{{.Image}}' pub-backend-blue)"
    GREEN_IMAGE_ID="$(docker inspect --format '{{.Image}}' pub-backend-green)"
    test "$GREEN_IMAGE_ID" = "$IMAGE_ID"
    mkdir -p "$ARTIFACT_DIR/runtime-home/pub-system/deploy"
    RUNTIME_HOME="$ARTIFACT_DIR/runtime-home"
    printf 'blue\n' > "$RUNTIME_HOME/pub-system/deploy/active-color"
    jq -n --arg active "$BLUE_IMAGE_ID" --arg previous "$GREEN_IMAGE_ID" \
      '{active:{color:"blue",imageId:$active,containerName:"pub-backend-blue"},previous:{color:"green",imageId:$previous,containerName:"pub-backend-green"}}' \
      > "$RUNTIME_HOME/pub-system/deploy/releases.json"
    export HOME="$RUNTIME_HOME"
    export ROLLBACK_SCRIPT="$ARTIFACT_DIR/rollback-global.sh"
    export LAB_UPSTREAM_FILE="$RUNTIME_HOME/upstream-color"
    bash -c '
      source "$ROLLBACK_SCRIPT"
      update_nginx() { printf "%s\n" "$1" > "$LAB_UPSTREAM_FILE"; }
      external_health_check() {
        local color port
        color="$(get_active_color)"
        port="$(get_port_for_color "$color")"
        curl -fsS "http://127.0.0.1:$port/health" >/dev/null &&
          curl -fsS "http://127.0.0.1:$port/health/ready" >/dev/null
      }
      main --force
    '

    test "$(cat "$HOME/pub-system/deploy/active-color")" = "green"
    test "$(docker inspect --format '{{.State.Status}}' pub-backend-green)" = "running"
    test "$(docker inspect --format '{{.State.Status}}' pub-backend-blue)" = "exited"
    jq -e --arg image "$IMAGE_ID" '.active.imageId == $image' "$HOME/pub-system/deploy/releases.json" >/dev/null
    test "$(cat "$LAB_UPSTREAM_FILE")" = "green"

Esse caminho certifica a identidade da imagem carregada e a transição sintética dos containers. Com update_nginx sobrescrito, não certifica reload do Nginx; com external_health_check local, não certifica health externo. Ele usa a mesma imagem nas duas cores e não demonstra rollback entre versões diferentes. Preservar a network e os containers de laboratório; não remover recursos compartilhados.

## Lacuna para recuperar exatamente o artefato do CI

O workflow atual cria o tar em /tmp, verifica e transfere diretamente ao host de deploy; não há actions/upload-artifact para reter tar e manifesto para laboratório. Depois do load, o tar remoto é removido. Portanto, um build local reproduzível não é a imagem exata de uma execução CI, ainda que use o mesmo commit: o creation time e as imagens-base podem mudar o .Id.

Menor alteração futura para testar o artefato CI sem produção: acrescentar um job manual para deploy_strategy=ci-only, sem environment production, que construa a imagem para um SHA explícito e publique tar.gz, sidecar SHA-256 e manifesto não secreto como artifact retido; então baixar esse artifact no daemon isolado e seguir as verificações acima. O único upload-artifact visto no workflow é o relatório Playwright, não a imagem. Até haver retenção da imagem, usar o caminho local como ensaio sintético identificado pelo próprio .Id, nunca como prova da imagem CI/produção.

## Resultado e gate

- Baseline desta nota: `e24391ca16f80a3724f0069989638b89d687f9c5`, baseado em `2846e8de309ae31e2638f808c0ba2f0b003d02a3`.
- Os cinco checks estáticos focais, parse YAML, `git diff --check` e ausência de `ssh-keyscan`/`StrictHostKeyChecking=no` passaram em `e24391c`; não foram repetidos porque o código não mudou.
- Build/export/cópia/load local e comparação sintética positiva/negativa do `.Image` estão evidenciados nesta nota, com os limites acima. A imagem exata de uma execução CI, RepoDigest de registry, rollback com Nginx/health reais e produção continuam pendentes/não certificados.
- Gate Zero permanece independente; Gate 7 permanece parcial/aberto até suas certificações; RELEASE continua NO_GO.
