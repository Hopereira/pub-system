# Testes E2E

## Configuração

Os testes E2E requerem um banco de dados PostgreSQL configurado.

### Opção 1: Usar banco de dados local

1. Certifique-se de que o PostgreSQL está rodando localmente
2. Crie um banco de dados para testes:
```sql
CREATE DATABASE pub_system_test;
```

3. Configure as variáveis de ambiente (ou use os valores padrão):
```bash
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_DATABASE=pub_system_test
```

### Opção 2: Usar Docker

```bash
docker run -d \
  --name postgres-test \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=pub_system_test \
  -p 5432:5432 \
  postgres:15-alpine
```

## Executar testes

```bash
# Todos os testes E2E
npm run test:e2e

# Teste específico
npm run test:e2e -- test/app.e2e-spec.ts

# Com coverage
npm run test:e2e -- --coverage
```

## Notas

- Os testes usam `synchronize: true` e `dropSchema: true`, então o banco é recriado a cada execução
- Não use o mesmo banco de desenvolvimento para testes E2E
- O módulo `TestAppModule` substitui o `AppModule` para usar configurações simplificadas

## Harness sintético Auth + Socket.IO (opt-in)

`auth-socket-session.synthetic.e2e-spec.ts` é ignorado por padrão. Ele só executa quando
`OP41_AUTH_SYNTHETIC_RUN=1`; sem essa flag, o `beforeAll` não conecta ao PostgreSQL, Redis ou AppModule.

Execute apenas em uma stack isolada, com PostgreSQL e Redis publicados em `127.0.0.1`, um banco
exclusivo com sufixo `_test` já preparado por `npm run migration:run` como owner, e portas livres.
O runner de um banco vazio exige `DB_BOOTSTRAP_CONFIRM` exatamente igual a
`127.0.0.1:<porta>/<nome-do-banco>`. Nunca aponte estas variáveis para produção ou para um banco de
desenvolvimento. O teste cria uma role runtime restrita e identidades sintéticas; não chama
`/payments/checkout`.

Exemplo PowerShell, após iniciar a stack isolada e preparar o banco:

```powershell
$env:OP41_AUTH_SYNTHETIC_RUN = '1'
$env:OP41_AUTH_PG_HOST = '127.0.0.1'
$env:OP41_AUTH_PG_PORT = '5433'
$env:OP41_AUTH_DB_NAME = 'op41_auth_<runkey>_test'
$env:OP41_AUTH_OWNER_USER = '<synthetic-owner>'
# Defina OP41_AUTH_OWNER_PASSWORD no ambiente local; não o grave no repositório ou em logs.
$env:OP41_AUTH_REDIS_HOST = '127.0.0.1'
$env:OP41_AUTH_REDIS_PORT = '6380'
$env:OP41_AUTH_API_PORT = '3002'
$env:OP41_AUTH_EVIDENCE_DIR = 'C:\tmp\op41-auth-evidence-runkey'
npm run test:e2e -- --runInBand --runTestsByPath test/auth-socket-session.synthetic.e2e-spec.ts
```

O teste grava nesse diretório um JSON com contagem e latências sanitizadas do lookup de sessão
ativa por requisição HTTP. Use um diretório exclusivo por execução e preserve o arquivo; ele não
contém tokens, IDs de fixture ou credenciais. A medição é local/sintética, não é benchmark de carga
ou de produção.

Remova `OP41_AUTH_SYNTHETIC_RUN` ao terminar. O spec pode ser selecionado pelo Jest normalmente, mas
permanece skipped até a opt-in explícita.
