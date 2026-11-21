# AI Documentation Index

Ponto de entrada oficial para agentes de IA e desenvolvedores no PubSystem.

O PubSystem está em produção. Antes de qualquer análise, alteração, commit ou deploy, use este índice para localizar a documentação obrigatória e siga a ordem abaixo.

## Ordem Obrigatória

**READ_MEMORY_FIRST (issue #493):** ao carregar esta worktree, seguir o bootstrap de `AGENTS.md` e consultar o relatório contínuo antes de planejar, delegar ou editar. O mesmo arquivo é atualizado pelo coordenador no encerramento. Se o commit da memória não estiver nesta worktree, registrar que o baseline não foi sincronizado; não inventar leitura.

1. `AGENTS.md` (ponto de entrada da raiz)
2. `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md` (estado vivo + último fechamento)
3. `docs/current/STATUS_PROJETO.md`
4. `.agents/README.md` (este índice)
5. `.agents/core/Agents.md`
6. `.agents/core/AGENTE_IDE_ROADMAP.md`
7. `.agents/core/PROTOCOLO_FERRAMENTAS.md`
8. `docs/sessions` recentes relevantes para a tarefa
9. `docs/current` relacionados
10. `docs/architecture` relacionados
11. Checklist adequado:
   - Frontend: `.agents/core/CHECKLIST_FRONTEND.md`
   - Backend: `.agents/core/CHECKLIST_BACKEND.md`
   - Deploy: `.agents/core/CHECKLIST_DEPLOY.md`
   - PR: `.agents/core/CHECKLIST_PR.md`
   - UI: `.agents/core/PADROES_UI.md`
12. Playbook específico, quando existir em `.agents/playbooks/`
13. Código atual de `origin/main` ou do branch autorizado
14. Testes e validações compatíveis com o risco
15. Runtime/produção somente quando explicitamente autorizado

Antes de qualquer edição, registrar obrigatoriamente:

```bash
git status --short
git branch --show-current
git rev-parse HEAD
git rev-parse origin/main
git log -1 --oneline origin/main
```

Classificar o baseline como:

```text
BASELINE_DOCUMENTAL
BASELINE_LOCAL
BASELINE_ORIGIN_MAIN
```

Se a branch local, o worktree ou a documentação divergirem de `origin/main`, registrar explicitamente. Nunca analisar uma branch local divergente como se fosse produção.

## Quando Usar Cada Documento

- `docs/current/STATUS_PROJETO.md`: fonte de hipóteses, histórico e prioridades. Não prova funcionamento sozinha.
- `.agents/core/Agents.md`: constituição de IA do projeto; regras globais e ordem obrigatória.
- `.agents/core/AGENTE_IDE_ROADMAP.md`: roadmap estratégico, fases e priorização.
- `.agents/core/PROTOCOLO_FERRAMENTAS.md`: papel oficial das ferramentas e hierarquia de evidência.
- `.agents/core/CHECKLIST_FRONTEND.md`: antes de alterar frontend.
- `.agents/core/CHECKLIST_BACKEND.md`: antes de alterar backend.
- `.agents/core/CHECKLIST_PR.md`: antes de finalizar tarefa, commit, PR ou microsprint.
- `.agents/core/CHECKLIST_DEPLOY.md`: antes de qualquer impacto em produção ou deploy.
- `.agents/core/PADROES_UI.md`: antes de criar ou modificar interface, componente visual ou fluxo de UX.
- `.agents/playbooks/`: instruções específicas por módulo ou operação.
- `.agents/knowledge/`: base futura de conhecimento consolidado.
- `.agents/templates/`: modelos futuros de relatórios, prompts e artefatos.
- `.agents/archive/`: documentos históricos de agentes que não devem ficar no fluxo principal.

## Fluxo Oficial da IA

```text
docs/current/STATUS_PROJETO.md
        |
        v
.agents/README.md
        |
        v
.agents/core/Agents.md
        |
        v
.agents/core/AGENTE_IDE_ROADMAP.md
        |
        v
Checklist adequado
        |
        v
Playbook do módulo
        |
        v
Ferramentas estruturadas
        |
        v
Código/testes/runtime/produção
```

Se qualquer documento obrigatório estiver ausente, contraditório ou desatualizado, parar e registrar o bloqueio antes de implementar.

## Hierarquia de Evidência

Use a hierarquia oficial detalhada em `.agents/core/PROTOCOLO_FERRAMENTAS.md`.

Resumo:

1. Runtime/produção diretamente observado.
2. E2E reproduzível.
3. Integration test.
4. Unit test.
5. Código atual de `origin/main`.
6. Graphify/Serena como evidência estrutural.
7. Context7 para comportamento atual de bibliotecas externas.
8. Documentação atual PubSystem.
9. Codebase Memory.
10. Documentação histórica.

Regras permanentes:

- Memória não é verdade.
- Documentação não é verdade sozinha.
- Graphify não é runtime.
- Serena não é teste.
- Context7 não prova implementação.
- CI verde não prova jornada.
- Tela visível não prova backend.
- Health 200 não prova negócio.
- Código existente não prova funcionamento.
- Produção não deve ser alterada para fazer a auditoria passar.
