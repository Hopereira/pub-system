# Relatório de Recuperação e Saneamento da Infraestrutura de Produção

**Projeto:** Pubsystem
**Data:** 31/07/2026
**Ambiente:** Oracle Cloud Infrastructure — VM de produção
**Sistema operacional:** Ubuntu 24.04.3 LTS
**Status final:** Produção saudável; riscos críticos mitigados; dados legados preservados

---

## 1. Objetivo

Registrar as ações executadas para recuperar a disponibilidade do SaaS, mitigar risco de falta de memória e remover com segurança a instalação legada do Docker via APT, preservando integralmente o Docker Snap, os containers de produção, o banco PostgreSQL ativo e os dados legados potencialmente relevantes.

Este documento também registra os pontos deliberadamente não removidos, os rollbacks preparados e as pendências para intervenções futuras.

---

## 2. Restrições críticas respeitadas

Durante toda a intervenção foram mantidas as seguintes restrições:

- nenhum `docker build` ou `npm install` foi executado na VM;
- nenhum volume de produção foi removido;
- o volume `infra_postgres_data` não foi acessado nem alterado;
- o diretório `/var/snap/docker` não foi modificado;
- nenhum `docker system prune --volumes` foi executado;
- nenhum reboot foi realizado;
- o arquivo `.env` da VM não foi alterado;
- nenhum pacote foi removido sem simulação APT prévia;
- nenhuma exclusão de dados legados foi feita;
- todas as mudanças de produção foram validadas e tiveram rollback preparado.

---

## 3. Incidente inicial — Cloudflare 523

### 3.1 Sintoma

O domínio público da API retornava erro Cloudflare `523`, embora:

- a VM estivesse ligada;
- o SSH estivesse acessível;
- o backend respondesse internamente;
- o PostgreSQL estivesse saudável;
- o Nginx estivesse escutando nas portas 80 e 443.

### 3.2 Diagnóstico

A investigação confirmou:

- a Security List da Oracle permitia TCP 80 e 443;
- a porta 443 não era alcançável externamente;
- o Nginx escutava em `0.0.0.0:443`;
- o firewall local da VM possuía uma regra final `REJECT`;
- havia liberações explícitas para 22, 80, 3000, 3001, 6379 e 8080;
- não havia regra `ACCEPT` para TCP/443 antes do `REJECT`.

### 3.3 Causa raiz

A própria VM bloqueava conexões externas TCP/443 antes que elas alcançassem o Nginx.

### 3.4 Correção aplicada

Foi adicionada uma única regra de entrada:

```text
-A INPUT -p tcp -m tcp --dport 443 -m comment --comment codex-authorized-https-443 -j ACCEPT
```

A regra foi:

- aplicada no firewall ativo;
- inserida antes do `REJECT` final;
- persistida em `/etc/iptables/rules.v4`;
- validada com `iptables-restore --test`;
- confirmada por diff como a única linha adicionada.

### 3.5 Backup

```text
/etc/iptables/rules.v4.codex-before-https-443-20260731T190154Z
```

### 3.6 Rollback preparado

```bash
sudo cp -p -- /etc/iptables/rules.v4.codex-before-https-443-20260731T190154Z /etc/iptables/rules.v4
sudo iptables -D INPUT -p tcp --dport 443 -m comment --comment 'codex-authorized-https-443' -j ACCEPT
```

### 3.7 Validação

Após a correção:

- acesso direto ao IP Oracle com SNI: HTTP 200;
- acesso público via Cloudflare: HTTP 200;
- backend: saudável;
- PostgreSQL: saudável;
- `netfilter-persistent`: habilitado e ativo;
- `iptables-persistent`: instalado;
- a regra será restaurada após reboot.

---

## 4. Mitigação de OOM — ativação de swap

### 4.1 Risco identificado

A VM possui aproximadamente:

- RAM total: 954 MiB;
- RAM livre durante a auditoria: cerca de 75 MiB;
- swap ativa inicialmente: nenhuma.

Os logs anteriores registraram encerramentos de processos Node pelo OOM Killer.

### 4.2 Descoberta

Já existia uma swapfile em:

```text
/swapfile
```

Características confirmadas:

- tamanho: 4 GiB;
- tipo: Linux swap válida, versão 1;
- permissões: `0600`;
- proprietário: `root:root`;
- filesystem hospedeiro: ext4;
- páginas inválidas: 0;
- inicialmente inativa;
- sem referência no `/etc/fstab`.

### 4.3 Decisão

Não foi criada nem formatada uma nova swapfile.

A swapfile existente foi ativada e persistida.

### 4.4 Alteração no fstab

Foi adicionada uma única linha:

```text
/swapfile none swap sw 0 0
```

### 4.5 Backup

```text
/etc/fstab.codex-before-swap-20260731T192827Z
```

### 4.6 Rollback preparado

```bash
sudo cp -p -- /etc/fstab.codex-before-swap-20260731T192827Z /etc/fstab
sudo swapoff /swapfile
```

### 4.7 Validação

- swap ativa: 4 GiB;
- uso inicial: 0 B;
- prioridade: -2;
- `findmnt --verify`: 0 erros;
- `vm.swappiness`: não alterado;
- nenhum serviço reiniciado;
- nenhum reboot realizado;
- Docker, banco e firewall não foram alterados nesta etapa.

---

## 5. Diagnóstico dos dois Docker da VM

Foram identificados dois runtimes Docker independentes.

### 5.1 Docker Snap — produção real

A produção está no Docker Snap.

Evidências:

- `dockerd` Snap em `/snap/docker/3579/bin/dockerd`;
- data root em `/var/snap/docker/common/var-lib-docker`;
- containerd separado em `/run/snap.docker/containerd/containerd.sock`;
- containers ativos:
  - backend;
  - Redis;
  - PostgreSQL;
- backend publicado em 3001;
- PostgreSQL publicado em 5432;
- volume `infra_postgres_data` listado no daemon Snap;
- backend e PostgreSQL saudáveis.

### 5.2 Docker APT — instalação legada

A VM também mantinha o Docker instalado pelo sistema:

- executável: `/usr/bin/dockerd`;
- data root: `/var/lib/docker`;
- containerd próprio: `/usr/bin/containerd`;
- socket: `/run/docker.sock`;
- serviços:
  - `docker.service`;
  - `docker.socket`;
  - `containerd.service`.

O daemon legado mantinha:

- proxies órfãos na porta 3000;
- destino interno `172.17.0.2:3000`;
- resposta local `Connection reset by peer`;
- um container legado registrado no namespace `moby`;
- nenhuma task ativa;
- metadados residuais em `/var/lib/docker`;
- consumo adicional de memória.

Não foram encontradas referências à porta 3000 no Nginx, systemd ou cron pesquisados.

O teste externo da porta 3000 resultou em timeout, sem conexão TCP.

---

## 6. Desativação controlada do Docker legado

### 6.1 Teste temporário

Foram parados temporariamente:

- `docker.socket`;
- `docker.service`.

Resultado:

- porta 3000 deixou de escutar;
- Docker Snap permaneceu ativo;
- backend, Redis e PostgreSQL permaneceram ativos;
- health local do backend: HTTP 200;
- health local via Nginx: HTTP 200;
- health público via Cloudflare: HTTP 200.

Rollback preparado:

```bash
sudo systemctl start docker.socket
sudo systemctl start docker.service
```

### 6.2 Desabilitação no boot

Após a validação, foram desabilitados:

- `docker.socket`;
- `docker.service`.

Estado final antes da remoção dos pacotes:

```text
docker.socket: disabled / inactive
docker.service: disabled / inactive
```

Rollback de enablement:

```bash
sudo systemctl enable docker.socket docker.service
```

---

## 7. Desativação do containerd legado

### 7.1 Auditoria

O `containerd.service` do sistema apresentava:

- estado inicial: enabled / active;
- executável: `/usr/bin/containerd`;
- memória aproximada: 44,9 MiB;
- namespace `moby`;
- containers ativos: nenhum;
- tasks ativas: nenhuma;
- dependências reversas de aplicação: nenhuma;
- containerd Snap separado e saudável.

### 7.2 Teste temporário

O serviço foi parado temporariamente.

Resultado:

- `containerd.service`: inactive;
- Docker Snap: active;
- backend, Redis e PostgreSQL: saudáveis;
- health local e público: HTTP 200.

Rollback preparado:

```bash
sudo systemctl start containerd.service
```

### 7.3 Desabilitação no boot

Após a validação:

```text
containerd.service: disabled / inactive
```

Rollback:

```bash
sudo systemctl enable containerd.service
```

---

## 8. Remoção dos pacotes Docker APT

### 8.1 Inventário

Pacotes identificados como pertencentes exclusivamente à instalação legada:

- `docker.io`;
- `docker-compose-v2`;
- `containerd`;
- `runc`;
- `pigz`.

Não estavam instalados:

- `docker-ce`;
- `docker-ce-cli`;
- `containerd.io`;
- `docker-compose`;
- `tini`.

### 8.2 Simulação APT

Foi executada apenas a simulação:

```bash
sudo apt-get -s -V remove docker.io docker-compose-v2 containerd runc pigz
```

A simulação confirmou:

- somente os cinco pacotes seriam removidos;
- nenhum pacote adicional seria removido;
- nenhuma instalação ou atualização ocorreria;
- nenhum componente crítico seria afetado;
- `snapd`, Docker Snap, Nginx, Cloudflared, OpenSSH, firewall, PostgreSQL, Redis, Node.js, kernel e pacotes de rede não seriam tocados;
- pacotes sugeridos para autoremove não fariam parte da operação.

### 8.3 Remoção efetiva

Foram removidos exclusivamente:

- `docker.io`;
- `docker-compose-v2`;
- `containerd`;
- `runc`;
- `pigz`.

Não foram executados:

- `apt purge`;
- `apt autoremove`.

O APT estimou aproximadamente 340 MB liberados.

### 8.4 Validação pós-remoção

- Docker Snap: ativo;
- backend, Redis e PostgreSQL: ativos;
- backend e PostgreSQL: saudáveis;
- backend local: HTTP 200;
- Nginx HTTPS local: HTTP 200;
- health público via Cloudflare: HTTP 200;
- portas Snap 3001 e 5432: escutando.

### 8.5 Dados preservados

Foram preservados:

- `/var/lib/docker`;
- `/var/lib/containerd`;
- `/var/snap/docker`;
- `infra_postgres_data`.

Durante a remoção, o script do pacote `docker.io` copiou:

```text
/var/lib/docker/nuke-graph-directory.sh
```

Esse script não foi executado, alterado ou removido.

---

## 9. Dados legados congelados

### 9.1 Conteúdo identificado

O diretório `/var/lib/docker` contém estado legado completo:

- metadados de dois containers;
- `overlay2`;
- cache BuildKit;
- redes;
- volumes legados;
- volume nomeado `pub-system_postgres_data`;
- script `nuke-graph-directory.sh`.

O diretório `/var/lib/containerd` contém:

- snapshots;
- metadados BoltDB;
- conteúdo;
- runtimes legados.

### 9.2 Cluster PostgreSQL legado

Foi confirmado que o volume `pub-system_postgres_data` contém um cluster PostgreSQL 15 legado.

Esse cluster pode possuir dados históricos e deve ser tratado como dado potencialmente importante.

### 9.3 Decisão

```text
NO-GO para excluir /var/lib/docker
NO-GO para excluir /var/lib/containerd
NO-GO para executar nuke-graph-directory.sh
NO-GO para excluir o volume pub-system_postgres_data
```

Os dados devem permanecer congelados até uma autorização específica para uma das opções abaixo:

1. backup bruto;
2. cópia para armazenamento externo;
3. restore isolado em ambiente separado;
4. análise controlada do conteúdo;
5. descarte definitivo formalmente autorizado.

### 9.4 Pontos inconclusivos

As varreduras completas de:

- arquivos abertos com `lsof +D`;
- tamanho total com `du`;

foram interrompidas por excederem a janela de segurança da VM.

Essas varreduras não devem ser repetidas durante operação normal na VM de 1 GiB.

Apesar disso, foram confirmados:

- nenhum processo legado ativo;
- nenhum mount ativo nos diretórios;
- nenhum serviço APT utilizando os diretórios;
- nenhum workload de produção dependente deles.

---

## 10. Arquitetura operacional atual

### Runtime ativo

```text
Docker Snap
```

### Workloads ativos

- backend;
- Redis;
- PostgreSQL.

### Runtime legado

```text
Docker APT removido
docker.service removido/desativado
docker.socket removido/desativado
containerd.service removido/desativado
```

### Diretórios de produção

```text
/var/snap/docker
```

### Dados legados preservados

```text
/var/lib/docker
/var/lib/containerd
```

### Banco de produção

O volume de produção `infra_postgres_data` permaneceu intocado durante toda a intervenção.

---

## 11. Estado final

| Componente | Estado |
|---|---|
| API pública | Saudável |
| Cloudflare | HTTP 200 |
| Cloudflare Tunnel `pub-system` | Excluído |
| Cloudflared na VM | Removido |
| Token antigo | Invalidado |
| Units Cloudflared | Removidos |
| Worker `subdomain-proxy` | Ativo e preservado |
| Wildcard `*.pubsystem.com.br` | Ativo e preservado |
| DNS órfão `hop.pubsystem.com.br` | Removido |
| Nginx | Saudável |
| Nginx duplicado | Resolvido |
| nginx -t | Aprovado sem warnings |
| Backend | Saudável |
| PostgreSQL | Saudável |
| Redis | Ativo |
| TCP/443 | Liberada e persistente |
| Swap | 4 GiB ativa e persistente |
| Docker Snap | Ativo e único runtime em uso |
| Docker APT | Pacotes removidos |
| docker.service | Inexistente/inativo após remoção |
| docker.socket | Inexistente/inativo após remoção |
| containerd.service legado | Inexistente/inativo após remoção |
| Porta 3000 legada | Fechada |
| `/var/snap/docker` | Intacto |
| `infra_postgres_data` | Intocado |
| `/var/lib/docker` | Preservado |
| `/var/lib/containerd` | Preservado |
| PostgreSQL 15 legado | Preservado |
| Reboot | Não realizado |

---

## Correção da configuração duplicada do Nginx

### Saúde antes da intervenção

- Nginx enabled e active;
- backend local HTTP 200;
- HTTPS local com SNI HTTP 200;
- health público via Cloudflare HTTP 200.

### Causa

- dois arquivos regulares eram carregados por `/etc/nginx/sites-enabled/*`;
- `/etc/nginx/sites-enabled/api`;
- `/etc/nginx/sites-enabled/api.bak-`;
- ambos declaravam `api.pubsystem.com.br` nas portas 80 e 443;
- o arquivo `api` era carregado primeiro e permanecia efetivo;
- o arquivo `api.bak-` era um backup carregado indevidamente.

### Correção

- o backup foi movido, sem exclusão, para `/etc/nginx/sites-available/api.bak-legacy-20260731T210204Z`;
- o arquivo `/etc/nginx/sites-enabled/api` não foi editado;
- nenhum certificado foi alterado.

### Validações

- `nginx -t` aprovado;
- nenhum warning de `server_name` duplicado;
- Nginx recarregado e active;
- backend local HTTP 200;
- HTTPS local com SNI HTTP 200;
- health público via Cloudflare HTTP 200.

### Rollback

```bash
sudo mv -- /etc/nginx/sites-available/api.bak-legacy-20260731T210204Z /etc/nginx/sites-enabled/api.bak-
sudo nginx -t
sudo systemctl reload nginx
```

### Itens não alterados

- certificados;
- firewall;
- Docker Snap;
- PostgreSQL;
- Redis;
- volumes;
- Cloudflare;
- variáveis de ambiente.

---

## Remoção do Cloudflared legado

### Contexto

- `api.pubsystem.com.br` usa registro A direto para a VM;
- o túnel `pub-system` não possuía rotas;
- o Cloudflared não era necessário para a API;
- o token antigo havia sido exposto e foi considerado comprometido.

### Auditoria

- `cloudflared.service` inicialmente enabled e active;
- autenticação por token diretamente no `ExecStart`;
- nenhum `config.yml` ou arquivo de credenciais;
- túnel com 0 rotas;
- após parada temporária, backend, Nginx e acesso público continuaram HTTP 200.

### Ações

- Cloudflared desabilitado e parado;
- token do túnel rotacionado no painel Cloudflare;
- token antigo invalidado;
- pacote APT `cloudflared` 2025.11.1 removido sem purge e sem autoremove;
- removidos:
  - `/etc/systemd/system/cloudflared.service`;
  - `/etc/systemd/system/cloudflared-update.service`;
  - `/etc/systemd/system/cloudflared-update.timer`;
- `systemctl daemon-reload` executado;
- units confirmados com `LoadState=not-found`.

### Observação

- `/usr/local/bin/cloudflared` foi removido pelo processo de desinstalação;
- o link não foi recriado porque `/usr/bin/cloudflared` também foi removido.

### Validações finais

- backend local HTTP 200;
- Nginx HTTPS local com SNI HTTP 200;
- acesso público via Cloudflare HTTP 200;
- DNS não alterado;
- túnel Cloudflare permaneceu existente nesta etapa.

---

## Exclusão definitiva do Cloudflare Tunnel legado

- o túnel `pub-system` foi excluído definitivamente no painel Cloudflare;
- antes da exclusão estava inativo, com 0 réplicas e 0 rotas;
- o conector Cloudflared já havia sido removido da VM;
- o token antigo já havia sido invalidado;
- nenhum registro DNS foi removido junto com o túnel;
- o Worker `subdomain-proxy` foi preservado;
- a rota do Worker `*.pubsystem.com.br/*` foi preservada;
- o registro wildcard `*.pubsystem.com.br` foi preservado;
- `api.pubsystem.com.br` foi preservado;
- o domínio `pubsystem.com.br` e os demais registros DNS foram preservados.

### Limpeza do DNS órfão

- o tenant `hop` já não existia no banco;
- o registro específico `hop.pubsystem.com.br` permaneceu órfão;
- somente esse registro A específico foi excluído;
- o wildcard continuou ativo.

### Validação final

- `GET https://api.pubsystem.com.br/health` respondeu status `ok`;
- database respondeu status `up`;
- a exclusão do túnel não afetou a API pública.

---

## 12. Pendências futuras

### P1 — Preservação ou análise do PostgreSQL legado

Criar uma intervenção separada para:

- decidir se os dados históricos precisam ser mantidos;
- gerar backup seguro;
- realizar restore em ambiente isolado;
- documentar retenção ou descarte.

Não iniciar o cluster diretamente na VM de produção.

### P2 — Reboot planejado

Na próxima janela de manutenção, confirmar:

```bash
swapon --show
sudo iptables -S INPUT
systemctl is-active snap.docker.dockerd.service
sudo snap run docker ps
curl -fsS https://api.pubsystem.com.br/health
```

Validar:

- `/swapfile` restaurada;
- regra TCP/443 restaurada;
- Docker Snap iniciado;
- containers de produção ativos;
- backend e PostgreSQL saudáveis;
- Cloudflare retornando HTTP 200;
- Docker APT não reinstalado ou reativado.

---

## 13. Proibições permanentes relacionadas aos dados legados

Até uma autorização formal e uma estratégia de backup:

```text
NÃO executar /var/lib/docker/nuke-graph-directory.sh
NÃO executar rm -rf /var/lib/docker
NÃO executar rm -rf /var/lib/containerd
NÃO excluir pub-system_postgres_data
NÃO iniciar o PostgreSQL legado na VM de produção
NÃO montar volumes legados sobre diretórios da produção
NÃO executar prune com volumes
```

---

## 14. Conclusão

A recuperação foi concluída sem perda de dados e sem interrupção posterior da produção.

Foram resolvidos:

- bloqueio HTTPS responsável pelo Cloudflare 523;
- ausência de swap em uma VM com 1 GiB de RAM;
- duplicidade de runtimes Docker;
- consumo desnecessário de memória por Docker e containerd legados;
- proxy órfão na porta 3000;
- pacotes APT antigos sem uso.

A produção permaneceu no Docker Snap, com backend, Redis e PostgreSQL saudáveis.

Os dados legados potencialmente importantes foram preservados. A exclusão de `/var/lib/docker` e `/var/lib/containerd` permanece bloqueada até uma decisão específica sobre o cluster PostgreSQL 15 legado.
