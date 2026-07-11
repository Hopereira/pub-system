export type RunbookSeverity = 'P0' | 'P1' | 'P2' | 'P3';
export type RunbookCategory =
  | 'DEPLOY' | 'BACKEND' | 'FRONTEND' | 'DATABASE'
  | 'BACKUP' | 'TENANT' | 'WEBSOCKET' | 'PAYMENT' | 'INFRA';

export interface SafeCommand {
  label: string;
  command: string;
  dangerLevel: 'safe-readonly' | 'safe-action' | 'dangerous-manual-approval';
  requiresConfirmation: boolean;
}

export interface RunbookDefinition {
  slug: string;
  title: string;
  severity: RunbookSeverity;
  category: RunbookCategory;
  symptoms: string[];
  firstChecks: string[];
  recommendedActions: string[];
  safeCommands?: SafeCommand[];
  escalation: string[];
  docsPath?: string;
}

export const RUNBOOKS: RunbookDefinition[] = [
  {
    slug: 'p0-global-api-down',
    title: 'API Global Indisponível',
    severity: 'P0',
    category: 'BACKEND',
    symptoms: [
      'Todos os tenants sem acesso',
      '/health externo retornando erro ou timeout',
      'Múltiplos erros 502/503/504 no Nginx',
      'Smoke check falhando',
    ],
    firstChecks: [
      'Verificar curl https://api.pubsystem.com.br/health',
      'Verificar cor ativa: cat ~/pub-system/deploy/active-color',
      'Verificar containers: docker ps',
      'Verificar logs: docker logs pub-backend-green --tail 50',
      'Verificar último deploy: cat ~/pub-system/deploy/releases.json',
    ],
    recommendedActions: [
      'Se iniciou após deploy recente: executar rollback global imediatamente',
      'Se container caiu: docker restart pub-backend-green (ou blue)',
      'Se Nginx com problema: sudo systemctl status nginx',
      'Se banco inacessível: verificar container do PostgreSQL',
    ],
    safeCommands: [
      {
        label: 'Verificar health externo',
        command: 'curl -sf https://api.pubsystem.com.br/health',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver cor ativa',
        command: 'cat ~/pub-system/deploy/active-color',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver containers rodando',
        command: 'docker ps --format "table {{.Names}}\\t{{.Status}}\\t{{.Ports}}"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Rollback global (P0)',
        command: 'ssh ubuntu@VM "bash ~/pub-system/scripts/rollback-global.sh --force"',
        dangerLevel: 'dangerous-manual-approval',
        requiresConfirmation: true,
      },
    ],
    escalation: [
      'Se rollback não resolver: investigar logs de banco e Redis',
      'Se banco inacessível: contatar DBA ou provider de infra',
      'Abrir incidente P0 e notificar equipe',
    ],
    docsPath: 'docs/operations/p0-global-rollback-runbook.md',
  },

  {
    slug: 'p0-login-down',
    title: 'Login Global ou Super Admin Quebrado',
    severity: 'P0',
    category: 'BACKEND',
    symptoms: [
      'Nenhum usuário consegue fazer login',
      'Super Admin inacessível',
      'POST /auth/login retornando 500 ou timeout',
      'Erros de client_error em /auth/login',
    ],
    firstChecks: [
      'Verificar POST /auth/login com credenciais de teste',
      'Verificar logs de autenticação: docker logs pub-backend-green --tail 100 | grep auth',
      'Verificar se JWT_SECRET está configurado',
      'Verificar se banco está acessível',
      'Verificar turnos ativos com horário expirado (guard de sessão)',
    ],
    recommendedActions: [
      'Se 500 em /auth/login: verificar logs do backend para stack trace',
      'Se JWT_SECRET mudou: restartar container com secret correto',
      'Se guard de sessão bloqueando: verificar turnos expirados no banco',
      'Se banco inacessível: verificar conexão com PostgreSQL',
    ],
    safeCommands: [
      {
        label: 'Testar login (sem credenciais reais)',
        command: 'curl -sf -X POST https://api.pubsystem.com.br/auth/login -H "Content-Type: application/json" -d \'{"email":"test@test.com","password":"x"}\' | head -c 200',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Logs de autenticação',
        command: 'ssh ubuntu@VM "docker logs pub-backend-green --tail 100 2>&1 | grep -i auth"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
    ],
    escalation: [
      'Se nenhuma correção funcionar: rollback global',
      'Se problema de banco: escalar para infra',
    ],
    docsPath: 'docs/operations/p0-global-rollback-runbook.md',
  },

  {
    slug: 'p0-orders-down',
    title: 'Pedidos / Comandas / Caixa Falhando',
    severity: 'P0',
    category: 'BACKEND',
    symptoms: [
      'Garçons não conseguem criar pedidos',
      'Caixa não consegue fechar comandas',
      'POST /pedidos ou /comandas retornando erro',
      'Erros 500 em fluxo de pedido',
    ],
    firstChecks: [
      'Verificar /health/ready — Redis e DB devem estar ok',
      'Verificar logs: docker logs pub-backend-green --tail 100 | grep -i "pedido\\|comanda"',
      'Verificar se WebSocket está operacional',
      'Verificar se algum kill switch foi alterado recentemente',
    ],
    recommendedActions: [
      'Se Redis down: verificar container do Redis',
      'Se kill switch ativado: reverter via emergency-flags.sh',
      'Se após deploy: considerar rollback global',
      'Se problema de banco: verificar locks de tabela',
    ],
    safeCommands: [
      {
        label: 'Verificar health/ready',
        command: 'curl -sf https://api.pubsystem.com.br/health/ready',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver logs de pedidos',
        command: 'ssh ubuntu@VM "docker logs pub-backend-green --tail 100 2>&1 | grep -i pedido"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver flags de emergência',
        command: 'ssh ubuntu@VM "bash ~/pub-system/scripts/emergency-flags.sh list"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
    ],
    escalation: [
      'Se Redis inacessível: escalar para infra',
      'Se problema persistir após rollback: investigar banco de dados',
    ],
  },

  {
    slug: 'p1-deploy-failed',
    title: 'Deploy Blue-Green Falhou',
    severity: 'P1',
    category: 'DEPLOY',
    symptoms: [
      'CI/CD reportou falha no deploy',
      'Health check ou smoke não passou',
      'Container candidato não ficou saudável',
      'Nginx não foi atualizado',
    ],
    firstChecks: [
      'Verificar logs do CI/CD no GitHub Actions',
      'Verificar cor ativa (não deve ter mudado)',
      'Verificar status do container candidato: docker ps -a',
      'Verificar saúde do ambiente atual',
    ],
    recommendedActions: [
      'O sistema deve estar em rollback automático ou na versão anterior',
      'Investigar logs do container candidato antes de novo deploy',
      'Corrigir o problema e fazer novo deploy',
      'Se ambiente atual estiver degradado: executar rollback manual',
    ],
    safeCommands: [
      {
        label: 'Ver cor ativa',
        command: 'cat ~/pub-system/deploy/active-color',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver logs do container candidato',
        command: 'ssh ubuntu@VM "docker logs pub-backend-blue --tail 100 2>&1 || docker logs pub-backend-green --tail 100 2>&1"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver histórico de releases',
        command: 'cat ~/pub-system/deploy/releases.json',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
    ],
    escalation: [
      'Se ambiente atual estiver degradado: executar rollback global',
      'Se problema de imagem Docker: investigar build',
    ],
    docsPath: 'docs/deploy/BLUE_GREEN_DEPLOY.md',
  },

  {
    slug: 'p0-rollback-executed',
    title: 'Rollback Global Executado',
    severity: 'P0',
    category: 'DEPLOY',
    symptoms: [
      'Rollback foi acionado (manual ou automático)',
      'Tráfego voltou para versão anterior',
      'Evento rollback_executed registrado',
    ],
    firstChecks: [
      'Verificar que a versão anterior está saudável',
      'Confirmar que /health retorna 200',
      'Identificar causa do rollback (deploy_failed, smoke_failed, manual)',
      'Verificar se banco tem inconsistências (se houve migrações no deploy revertido)',
    ],
    recommendedActions: [
      'Confirmar sistema operacional na versão anterior',
      'Investigar causa raiz do problema que causou o rollback',
      'Reverter migrações se necessário (cuidado)',
      'Comunicar equipe e abrir RCA (Root Cause Analysis)',
      'Planejar novo deploy com a correção',
    ],
    safeCommands: [
      {
        label: 'Confirmar saúde pós-rollback',
        command: 'curl -sf https://api.pubsystem.com.br/health',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver versão ativa',
        command: 'cat ~/pub-system/deploy/releases.json',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver log de rollback',
        command: 'ssh ubuntu@VM "tail -50 ~/pub-system/deploy/rollback.log"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
    ],
    escalation: [
      'Se problema persiste após rollback: escalar imediatamente',
      'Se há migrações incompatíveis: não fazer novo deploy sem revisão',
    ],
    docsPath: 'docs/operations/p0-global-rollback-runbook.md',
  },

  {
    slug: 'p0-rollback-failed',
    title: 'Rollback Global FALHOU — Intervenção Manual Necessária',
    severity: 'P0',
    category: 'DEPLOY',
    symptoms: [
      'Rollback foi tentado mas falhou',
      'Container anterior não está saudável',
      'Nginx pode não ter sido atualizado',
      'Sistema potencialmente instável',
    ],
    firstChecks: [
      'Verificar status de AMBOS os containers (blue e green)',
      'Verificar configuração atual do Nginx',
      'Verificar logs do container ativo',
      'Verificar saúde do banco',
    ],
    recommendedActions: [
      'SITUAÇÃO CRÍTICA: ambos os ambientes podem estar com problema',
      'Verificar qual container está mais saudável',
      'Apontar Nginx manualmente para o container funcional',
      'Se nenhum funcional: reiniciar container mais estável',
      'Contatar equipe de infra imediatamente',
    ],
    safeCommands: [
      {
        label: 'Ver status de todos os containers',
        command: 'ssh ubuntu@VM "docker ps -a --format \'table {{.Names}}\\t{{.Status}}\\t{{.Ports}}\'"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver config atual do Nginx',
        command: 'ssh ubuntu@VM "cat /etc/nginx/conf.d/backend-upstream.conf"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Logs do container blue',
        command: 'ssh ubuntu@VM "docker logs pub-backend-blue --tail 100 2>&1"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Logs do container green',
        command: 'ssh ubuntu@VM "docker logs pub-backend-green --tail 100 2>&1"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
    ],
    escalation: [
      'Escalar imediatamente para toda a equipe',
      'Considerar intervenção manual no Nginx',
      'Considerar reiniciar containers individualmente',
      'Contatar provider de infra se necessário',
    ],
    docsPath: 'docs/operations/p0-global-rollback-runbook.md',
  },

  {
    slug: 'p1-kill-switch-changed',
    title: 'Kill Switch Ativado ou Desativado',
    severity: 'P1',
    category: 'INFRA',
    symptoms: [
      'Feature flag alterada via emergency-flags.sh',
      'Funcionalidade pode estar desligada inesperadamente',
      'Usuários reportando funcionalidade indisponível',
    ],
    firstChecks: [
      'Verificar qual flag foi alterada e qual era o valor anterior',
      'Verificar se a flag é crítica (auth, pagamentos, pedidos)',
      'Verificar se foi intencional ou acidental',
      'Verificar impacto nos logs do backend',
    ],
    recommendedActions: [
      'Se desativação foi acidental: reativar via emergency-flags.sh enable <FLAG>',
      'Se desativação foi intencional: monitorar impacto',
      'Recarregar backend após alteração: emergency-flags.sh reload',
      'Documentar motivo da alteração no incidente',
    ],
    safeCommands: [
      {
        label: 'Ver todas as flags atuais',
        command: 'ssh ubuntu@VM "bash ~/pub-system/scripts/emergency-flags.sh list"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Reativar flag (substituir FLAG_NAME)',
        command: 'ssh ubuntu@VM "bash ~/pub-system/scripts/emergency-flags.sh enable FLAG_NAME"',
        dangerLevel: 'safe-action',
        requiresConfirmation: true,
      },
      {
        label: 'Reload após alteração',
        command: 'ssh ubuntu@VM "bash ~/pub-system/scripts/emergency-flags.sh reload"',
        dangerLevel: 'safe-action',
        requiresConfirmation: true,
      },
    ],
    escalation: [
      'Se flag crítica desligada e causando impacto em P0: tratar como P0',
      'Documentar todas as alterações de kill switch',
    ],
  },

  {
    slug: 'p2-backup-inventory-inconsistent',
    title: 'Inventário de Backups Inconsistente',
    severity: 'P2',
    category: 'BACKUP',
    symptoms: [
      'Registros históricos de backup sem arquivo físico correspondente',
      'Scan de backup reportando inconsistência de inventário',
      'Backup mais recente é válido, recente e com restore test aprovado',
      'Apenas dados antigos ausentes — não há risco de perda de dados atual',
    ],
    firstChecks: [
      'Verificar último backup válido: ls -lht ~/pub-system/backups/ | head -3',
      'Verificar se o restore test passou: verificar status no painel /super-admin/backups',
      'Verificar quantidade de registros ausentes no metadata do incidente',
      'Conferir se os arquivos antigos foram removidos por retenção (retenção padrão: 7-30 dias)',
      'Verificar se houve exclusão manual de arquivos (analisar logs)',
      'Confirmar se há backup recente válido antes de qualquer ação',
    ],
    recommendedActions: [
      'Se último backup for válido e restore test passou: tratar como inconsistência histórica',
      'Reconciliar inventário usando fluxo existente, se houver',
      'Validar registros antigos antes de excluir qualquer coisa',
      'Se os arquivos foram removidos por retenção: garantir que os registros estejam marcados como removidos/deleted',
      'NÃO criar backup manual apenas por causa de inventário inconsistente',
      'NÃO publicar na status page pública se não houver impacto real aos clientes',
      'NÃO tratar como emergência de backup se a capacidade de restauração não estiver comprometida',
    ],
    safeCommands: [
      {
        label: 'Listar backups físicos',
        command: 'ssh ubuntu@VM "ls -lht ~/pub-system/backups/ | head -20"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Conferir espaço em disco',
        command: 'ssh ubuntu@VM "df -h / && du -sh ~/pub-system/backups/"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Conferir logs de backup',
        command: 'ssh ubuntu@VM "tail -100 ~/pub-system/deploy/backup.log 2>/dev/null | grep -E (scan|inventory|missing)"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Conferir registros ausentes (somente leitura)',
        command: 'Acesse /super-admin/backups → aba "Inventário" para visualização',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
    ],
    escalation: [
      'Se não houver backup recente válido: escalar como P1/P0 imediatamente',
      'Se restore test falhar: tratar como p1-backup-degraded',
      'Se último backup válido estiver ausente: investigar como possível perda de dados',
      'Se houver evidência de exclusão manual não autorizada: escalar para segurança',
      'Se a inconsistência afetar TODOS os backups disponíveis: tratar como risco crítico',
    ],
  },

  {
    slug: 'p1-backup-degraded',
    title: 'Backup Atrasado, Falhou ou Restore Test Falhou',
    severity: 'P1',
    category: 'BACKUP',
    symptoms: [
      'Último backup há mais de 26 horas',
      'Backup reportando erro no painel /super-admin/backups',
      'Card Backup mostrando "degraded" ou "down" em /super-admin/incidentes',
      'Restore test status: "failed" no painel',
      'Alerta RESTORE_TEST_FAILED disparado pelo job semanal',
    ],
    firstChecks: [
      'Verificar BACKUP_DIR: echo $BACKUP_DIR (deve ser /backups dentro do container)',
      'Verificar quando foi o último backup: ls -lht ~/pub-system/backups/ | head -5',
      'Verificar espaço em disco: df -h /',
      'Verificar se há DB temporário remanescente: docker exec pub-postgres psql -U pubuser -c "\\l" | grep restore_test',
      'Verificar logs do backup: tail -50 ~/pub-system/deploy/backup.log 2>/dev/null',
      'Verificar conectividade com Google Cloud Storage',
    ],
    recommendedActions: [
      'Se backup atrasado: executar backup manual via painel /super-admin/backups → "Criar Backup"',
      'Se restore test não configurado: definir BACKUP_RESTORE_TEST_ENABLED=true e BACKUP_RESTORE_TEST_DATABASE_URL no .env da VM',
      'Se restore test falhou por "psql não encontrado": adicionar postgresql-client na imagem Docker do backend',
      'Se restore test falhou por backup corrompido: validar integridade via painel /super-admin/backups → "Validar"',
      'Se cleanup falhou e DB temporário ficou: dropar manualmente (ver comando abaixo — MANUAL APPROVAL)',
      'Nunca restaurar sobre o banco de produção pub-postgres/pubsystem',
      'Verificar cron de backup: crontab -l',
    ],
    safeCommands: [
      {
        label: 'Ver último backup',
        command: 'ssh ubuntu@VM_IP "ls -lht ~/pub-system/backups/ | head -10"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver espaço em disco',
        command: 'ssh ubuntu@VM_IP "df -h / && du -sh ~/pub-system/backups/ 2>/dev/null"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver log de backup',
        command: 'ssh ubuntu@VM_IP "tail -50 ~/pub-system/deploy/backup.log 2>/dev/null || echo \'Log não encontrado\'"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Verificar DBs temporários remanescentes',
        command: 'ssh ubuntu@VM_IP "docker exec pub-postgres psql -U pubuser -c \'\\\\l\' | grep restore_test"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Criar backup manual (via painel)',
        command: 'Acessar https://www.pubsystem.com.br/super-admin/backups → botão "Criar Backup"',
        dangerLevel: 'safe-action',
        requiresConfirmation: true,
      },
      {
        label: '[MANUAL APPROVAL] Dropar DB temporário remanescente',
        command: 'ssh ubuntu@VM_IP "docker exec pub-postgres dropdb -U pubuser --if-exists NOME_DO_DB_TEMPORARIO"',
        dangerLevel: 'dangerous-manual-approval',
        requiresConfirmation: true,
      },
    ],
    escalation: [
      'Se backup crítico sem dados recentes (>48h): escalar imediatamente para responsável de infra',
      'Se restore test falhou 3x consecutivas: risco real de perda de dados — P0 imediato',
      'Nunca fazer restore em produção sem: (1) backup atual válido, (2) backend parado, (3) aprovação',
      'PROIBIDO: docker system prune --volumes (apaga volume pub_postgres_data)',
    ],
  },

  {
    slug: 'p1-redis-down',
    title: 'Redis / BullMQ Indisponível',
    severity: 'P1',
    category: 'INFRA',
    symptoms: [
      '/health/ready retornando Redis unhealthy',
      'Filas BullMQ paradas',
      'Notificações em tempo real degradadas',
      'Jobs de auditoria/email enfileirados sem processar',
    ],
    firstChecks: [
      'Verificar /health/ready',
      'Verificar container do Redis: docker ps | grep redis',
      'Verificar logs: docker logs redis --tail 50',
      'Verificar memória disponível',
    ],
    recommendedActions: [
      'Reiniciar Redis se container parou: docker restart redis',
      'Verificar configuração de memória do Redis',
      'Verificar se há keys corrompidas',
      'Backend pode continuar com Redis down (auditoria usa fallback síncrono)',
    ],
    safeCommands: [
      {
        label: 'Verificar health/ready',
        command: 'curl -sf https://api.pubsystem.com.br/health/ready',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver status do Redis',
        command: 'ssh ubuntu@VM "docker ps | grep redis && docker logs redis --tail 20 2>&1"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Reiniciar Redis',
        command: 'ssh ubuntu@VM "docker restart redis"',
        dangerLevel: 'safe-action',
        requiresConfirmation: true,
      },
    ],
    escalation: [
      'Se Redis down por > 30min: investigar causa raiz',
      'Se sem persistência configurada: dados de sessão podem ser perdidos',
    ],
  },

  {
    slug: 'p1-disk-high',
    title: 'Uso de Disco Alto',
    severity: 'P1',
    category: 'INFRA',
    symptoms: [
      'Disco acima de 80% de uso',
      '/health/ready reportando disco degraded',
      'Logs crescendo descontroladamente',
    ],
    firstChecks: [
      'Verificar uso atual: df -h /',
      'Verificar maiores diretórios: du -sh /*',
      'Verificar logs Docker: docker system df',
      'Verificar backups antigos em ~/pub-system/backups/',
    ],
    recommendedActions: [
      'Limpar logs Docker antigos: docker system prune (com cuidado)',
      'Remover backups locais antigos (manter últimos 3)',
      'Limpar imagens Docker não usadas',
      'Verificar logs da aplicação em /logs/',
    ],
    safeCommands: [
      {
        label: 'Ver uso de disco',
        command: 'ssh ubuntu@VM "df -h / && du -sh /var/lib/docker/ ~/pub-system/ 2>/dev/null"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver uso Docker',
        command: 'ssh ubuntu@VM "docker system df"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Limpar imagens Docker não usadas (CUIDADO)',
        command: 'ssh ubuntu@VM "docker image prune -f"',
        dangerLevel: 'dangerous-manual-approval',
        requiresConfirmation: true,
      },
    ],
    escalation: [
      'Se disco acima de 90%: ação imediata necessária',
      'Se impossível liberar espaço: expandir volume no provider',
    ],
  },

  {
    slug: 'p1-frontend-react-errors',
    title: 'Spike de Erros no Frontend',
    severity: 'P1',
    category: 'FRONTEND',
    symptoms: [
      'Múltiplos erros críticos em /erros no painel',
      'Erros de React/JavaScript em rotas específicas',
      'Usuários reportando tela branca ou erros visíveis',
      'Sentry reportando spike de erros',
    ],
    firstChecks: [
      'Verificar painel /super-admin/erros para padrão dos erros',
      'Verificar se coincide com último deploy do frontend',
      'Verificar rota específica com problema',
      'Verificar se erro é em produção ou apenas local',
    ],
    recommendedActions: [
      'Identificar rota e componente com erro no painel de erros',
      'Verificar se é regressão de deploy recente',
      'Se frontend Vercel: verificar logs no painel da Vercel',
      'Se crítico: considerar rollback do deploy frontend na Vercel',
    ],
    safeCommands: [
      {
        label: 'Ver erros recentes no painel',
        command: 'Acesse /super-admin/erros no painel',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
    ],
    escalation: [
      'Se afeta fluxo crítico (login, pedidos): escalar como P0',
      'Rollback de frontend via Vercel dashboard',
    ],
  },

  {
    slug: 'p1-tenant-only',
    title: 'Problema em Tenant Específico',
    severity: 'P1',
    category: 'TENANT',
    symptoms: [
      'Apenas um tenant reportando problema',
      'Outros tenants funcionando normalmente',
      'Erro relacionado a dados específicos do tenant',
    ],
    firstChecks: [
      'Confirmar que outros tenants estão ok',
      'Verificar status do tenant no painel /super-admin/tenants',
      'Verificar se tenant está suspenso ou com plano expirado',
      'Verificar logs com tenantId específico',
    ],
    recommendedActions: [
      'Verificar configuração do tenant no painel',
      'Verificar se trial expirou ou pagamento pendente',
      'Verificar se RLS não está filtrando dados indevidamente',
      'Contatar tenant para mais informações',
    ],
    safeCommands: [
      {
        label: 'Ver status do tenant (substituir TENANT_ID)',
        command: 'Acesse /super-admin/tenants/[TENANT_ID] no painel',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
    ],
    escalation: [
      'Se problema de dados: não modificar diretamente sem análise',
      'Se RLS com problema: escalar para eng. backend',
    ],
  },

  {
    slug: 'p1-tenant-hard-delete',
    title: 'Hard Delete de Tenant  Operação Irreversível',
    severity: 'P1',
    category: 'TENANT',
    symptoms: [
      'Tenant em estado de exclusão agendada com prazo vencido',
      'Operação de remoção permanente solicitada pelo Super Admin',
      'Falha 409 ao executar hard delete',
      'Falha 500 durante hard delete',
      'Falha no cleanup de storage',
      'Autorização temporária expirada, revogada ou já utilizada',
    ],
    firstChecks: [
      'Confirmar tenant por ID, slug e nome',
      'Confirmar que o operador está autenticado como SUPER_ADMIN',
      'Revisar eligibility retornada pelo backend',
      'Confirmar que o tenant não está ATIVO nem em TRIAL',
      'Confirmar scheduledDeletionAt definido e vencido',
      'Confirmar ausência de assinatura ativa',
      'Revisar deletion report',
      'Revisar storage report',
      'Confirmar ausência de blockedUnsafeObjects',
      'Confirmar backup recente e restore test válido',
      'Confirmar kill switch inativo',
      'Confirmar health e readiness operacionais',
    ],
    recommendedActions: [
      'Confirmar identidade do tenant por ID, slug e nome antes de qualquer ação',
      'Revisar todos os blockers retornados pelo backend',
      'Revisar deletion report e storage report',
      'Confirmar backup e restore test',
      'Criar autorização temporária somente quando houver intenção imediata de executar',
      'Confirmar countdown e validade da autorização',
      'Executar somente pelo painel Super Admin',
      'Preencher motivo, slug exato e texto de confirmação',
      'Clicar uma única vez',
      'Se falhar, não repetir automaticamente',
      'Coletar error code, audit log, client error e incidente',
      'Após sucesso, validar listagem, auditoria global, health e readiness',
    ],
    safeCommands: [],
    escalation: [
      'Tenant ou contexto não correspondem ao solicitado',
      'Backup ou restore test não estão confiáveis',
      'Storage report contém blockedUnsafeObjects',
      'Deletion report mostra dependência inesperada',
      'DELETE retorna 409',
      'DELETE retorna 500',
      'Storage cleanup falha',
      'Health ou readiness estão degradados',
      'Há recorrência após correção já implantada',
      'Existe dúvida sobre recuperação de dados',
    ],
    docsPath: 'docs/operations/tenant-hard-delete-runbook.md',
  },

  {
    slug: 'p1-websocket-down',
    title: 'Tempo Real Falhando — REST Operacional',
    severity: 'P1',
    category: 'WEBSOCKET',
    symptoms: [
      'Pedidos não aparecem em tempo real',
      'Painel de cozinha não atualiza',
      'Erros de WebSocket no console do browser',
      'REST funcionando normalmente',
    ],
    firstChecks: [
      'Verificar /health/ready — status do Redis (BullMQ)',
      'Verificar logs de WebSocket: docker logs | grep -i socket',
      'Verificar se Redis está operacional',
      'Verificar se Nginx está com proxy_pass para WebSocket corretamente',
    ],
    recommendedActions: [
      'Reiniciar backend pode restaurar WebSocket',
      'Verificar configuração de Nginx para WebSocket (upgrade headers)',
      'Se Redis degradado: investigar Redis primeiro',
      'Usuarios podem recarregar a página para reconectar',
    ],
    safeCommands: [
      {
        label: 'Logs de WebSocket',
        command: 'ssh ubuntu@VM "docker logs pub-backend-green --tail 100 2>&1 | grep -i \'socket\\|ws\\|websocket\'"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Verificar health/ready',
        command: 'curl -sf https://api.pubsystem.com.br/health/ready',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
    ],
    escalation: [
      'Se WebSocket crítico para operação: considerar comunicar tenants',
      'REST continua funcionando — pedidos ainda podem ser feitos',
    ],
  },

  {
    slug: 'p1-payment-webhook-failing',
    title: 'Webhook de Pagamento Falhando',
    severity: 'P1',
    category: 'PAYMENT',
    symptoms: [
      'Pagamentos não sendo processados',
      'PAYMENT_WEBHOOK_INVALID no log de auditoria',
      'Provedor de pagamento reportando falhas',
      'Subscriptions não sendo atualizadas',
    ],
    firstChecks: [
      'Verificar painel de auditoria por PAYMENT_WEBHOOK_INVALID',
      'Verificar se PAYMENT_WEBHOOK_REQUIRE_SIGNATURE está correto',
      'Verificar se chave do webhook no provedor está atualizada',
      'Verificar logs de webhook no backend',
    ],
    recommendedActions: [
      'Verificar configuração do webhook no painel do provedor de pagamento',
      'Verificar variável de ambiente da chave de assinatura',
      'Se chave expirou: atualizar e restartar backend',
      'Verificar se URL do webhook está apontando para produção',
    ],
    safeCommands: [
      {
        label: 'Ver logs de pagamento',
        command: 'ssh ubuntu@VM "docker logs pub-backend-green --tail 100 2>&1 | grep -i payment"',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
      {
        label: 'Ver auditoria de webhooks',
        command: 'Acesse /super-admin/auditoria e filtre por PAYMENT_WEBHOOK_INVALID',
        dangerLevel: 'safe-readonly',
        requiresConfirmation: false,
      },
    ],
    escalation: [
      'Se pagamentos críticos afetados: contatar provedor de pagamento',
      'Não desativar PAYMENT_WEBHOOK_REQUIRE_SIGNATURE sem análise',
    ],
  },
];

export const RUNBOOKS_MAP: Map<string, RunbookDefinition> = new Map(
  RUNBOOKS.map((r) => [r.slug, r]),
);

export function getRunbook(slug: string): RunbookDefinition | undefined {
  return RUNBOOKS_MAP.get(slug);
}
