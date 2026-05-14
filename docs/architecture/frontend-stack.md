# Stack Real do Frontend

**Criado:** 2026-05-14  
**Fonte da verdade:** `frontend/package.json` + `frontend/next.config.ts`  
**Atualizar este arquivo** sempre que houver bump de versão no `frontend/package.json`.

---

## Fonte da verdade

A versão real do frontend deve ser conferida em:

- `frontend/package.json` (dependências e scripts)
- `frontend/package-lock.json` (lockfile — versões resolvidas)

---

## Versões atuais

| Pacote | Versão |
|--------|--------|
| **Next.js** | 16.2.4 |
| **React** | 19.1.0 |
| **React DOM** | 19.1.0 |
| **TypeScript** | ^5 (devDependency) |
| **Tailwind CSS** | ^4 (devDependency) |
| **eslint-config-next** | 16.2.2 |

---

## Arquitetura

| Item | Valor |
|------|-------|
| **Usa App Router** | Sim — `frontend/src/app/` |
| **Usa Pages Router** | Não |
| **Diretório principal de rotas** | `frontend/src/app/` |
| **Build com Turbopack** | **Sim — apenas no `build`** (`next build --turbopack`) |
| **Dev com Turbopack** | **Não** — `next dev` sem flag |
| **Gerenciador de pacotes** | npm (lockfile: `package-lock.json`) |

---

## Scripts reais (`frontend/package.json`)

| Comando | Existe? | Script real |
|---------|:-------:|-------------|
| `npm run dev` | ✅ | `next dev` |
| `npm run build` | ✅ | `next build --turbopack` |
| `npm run start` | ✅ | `next start` |
| `npm run lint` | ✅ | `eslint` |
| `npm run typecheck` | ❌ | **Não existe** — usar `npx tsc --noEmit` |
| `npm test` | ✅ | `jest` |
| `npm run test:watch` | ✅ | `jest --watch` |
| `npm run test:coverage` | ✅ | `jest --coverage` |
| `npm run test:e2e` | ✅ | `playwright test` |

> **Atenção:** não existe script `typecheck` no `package.json`. O comando correto para verificação de tipos é `npx tsc --noEmit` executado dentro de `frontend/`.

---

## Configuração do Next.js

Arquivo: `frontend/next.config.ts`

- `typescript.ignoreBuildErrors: false` — erros de TS interrompem o build
- `trailingSlash: false`
- `skipTrailingSlashRedirect: true`
- Headers de segurança configurados (HSTS, X-Frame-Options, etc.)
- Imagens remotas permitidas: `localhost:3000`, `backend:3000`, `storage.googleapis.com`

---

## Hospedagem

- **Plataforma:** Vercel (Hobby)
- **URL produção:** https://pubsystem.com.br
- **Deploy:** automático via push para `main` (GitHub Actions → Vercel)
- **Node.js runtime:** 20

---

## Documentos que referenciam esta stack

Os documentos abaixo foram corrigidos para refletir Next.js 16.2.4 em 2026-05-14:

| Documento | Tipo |
|-----------|------|
| `README.md` | Ativo — corrigido |
| `docs/architecture/MASTER_ARCHITECTURE.md` | Ativo — corrigido |
| `docs/architecture/infrastructure.md` | Ativo — corrigido |
| `docs/current/ARQUITETURA.md` | Ativo — corrigido |
| `docs/IDE_MASTER_PROMPT.md` | Ativo — corrigido |
| `docs/infra/arquitetura-atual.md` | Ativo — corrigido |
| `docs/architecture/AUDITORIA_2026-03-06.md` | **Histórico** — nota adicionada |
| `docs/audits/infrastructure-audit.md` | **Histórico** — nota adicionada |
| `docs/architecture/current-system.md` | Ativo (já correto: 16.2.3→real 16.2.4, ver abaixo) |

> `docs/architecture/current-system.md` mencionava 16.2.3; a versão real instalada é 16.2.4 conforme `package.json`.
