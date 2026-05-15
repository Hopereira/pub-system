# Backup e Restore

> **Caminho correto (produção):**
> - Host VM: `~/pub-system/backups`
> - Container backend: `/backups`
> - Env: `BACKUP_DIR=/backups`
> - Volume: `-v ~/pub-system/backups:/backups`

## Requisito: pg_dump no container backend

O backup global do Super Admin (`POST /super-admin/backups/create`) executa `pg_dump` **dentro do container `pub-backend`**.
Para isso, o pacote `postgresql-client` deve estar instalado na imagem Docker:

```dockerfile
# Dockerfile.micro / Dockerfile.prod — Stage 2 (production)
RUN apk add --no-cache wget postgresql-client
```

Verificar após deploy:

```bash
docker exec -it pub-backend sh -lc "pg_dump --version"
# Esperado: pg_dump (PostgreSQL) 17.x

docker exec -it pub-backend sh -lc "test -w /backups && echo BACKUPS_WRITABLE"
# Esperado: BACKUPS_WRITABLE

docker exec -it pub-backend sh -lc "ls -lh /backups"
```

## Backup Manual (via terminal)

Exporta o banco completo em formato custom (`-F c`) para restauracao posterior.

```bash
mkdir -p ~/pub-system/backups

docker exec pub-postgres pg_dump \
  -U $POSTGRES_USER \
  -d $POSTGRES_DB \
  -F c \
  -f /tmp/pubsystem.dump

docker cp pub-postgres:/tmp/pubsystem.dump \
  ~/pub-system/backups/pubsystem-$(date +%Y%m%d-%H%M).dump

docker exec pub-postgres rm /tmp/pubsystem.dump
```

## Backup Automatico (Cron)

Editar o crontab do usuario `ubuntu`:

```bash
crontab -e
```

Adicionar linha para backup diario as 03h:

```
0 3 * * * /usr/bin/docker exec pub-postgres pg_dump -U $POSTGRES_USER -d $POSTGRES_DB -F c > /home/ubuntu/pub-system/backups/pubsystem-$(date +\%Y\%m\%d).dump 2>> /home/ubuntu/pub-system/backups/backup.log
```

Verificar se o cron esta ativo:

```bash
crontab -l
ls -lh ~/pub-system/backups/
```

## Restore

Copiar o arquivo `.dump` para a VM e executar:

```bash
docker exec -i pub-postgres pg_restore \
  -U $POSTGRES_USER \
  -d $POSTGRES_DB \
  --clean \
  --if-exists \
  < ~/pub-system/backups/pubsystem-20260301.dump
```

Flags:
- `--clean`: remove objetos existentes antes de restaurar
- `--if-exists`: evita erros caso o objeto nao exista

## Restore em Banco Limpo

Se o banco precisar ser recriado do zero:

```bash
# Dropar e recriar banco
docker exec pub-postgres dropdb -U $POSTGRES_USER $POSTGRES_DB
docker exec pub-postgres createdb -U $POSTGRES_USER $POSTGRES_DB

# Restaurar
docker exec -i pub-postgres pg_restore \
  -U $POSTGRES_USER \
  -d $POSTGRES_DB \
  < ~/pub-system/backups/pubsystem-20260301.dump
```

## Estrategia de Retencao

| Tipo | Frequencia | Retencao |
|------|------------|----------|
| Diario | Cron 03h | 7 dias |
| Semanal | Manual | 30 dias |
| Pre-deploy | Antes de cada deploy | 3 versoes |

Script para limpar backups antigos (adicionar ao cron):

```bash
# Remover backups com mais de 7 dias
find ~/pub-system/backups -name "pubsystem-*.dump" -mtime +7 -delete

# Remover arquivos vazios criados por falhas anteriores (verificar antes de deletar)
find ~/pub-system/backups -type f -size 0 -name "*.sql.gz" -print
# Se confirmado que são arquivos de falha:
find ~/pub-system/backups -type f -size 0 -name "*.sql.gz" -delete
```

## Verificacao de Integridade

Testar restore em ambiente separado mensalmente:

```bash
# Criar container temporario para teste
docker run --rm -d \
  --name pg-test \
  -e POSTGRES_USER=testuser \
  -e POSTGRES_PASSWORD=changeme \
  -e POSTGRES_DB=pubsystem_test \
  postgres:17-alpine

# Aguardar inicializacao
sleep 5

# Restaurar backup
docker exec -i pg-test pg_restore \
  -U testuser \
  -d pubsystem_test \
  < ~/pub-system/backups/pubsystem-latest.dump

# Verificar tabelas
docker exec pg-test psql -U testuser -d pubsystem_test -c '\dt'

# Remover container de teste
docker stop pg-test
```
