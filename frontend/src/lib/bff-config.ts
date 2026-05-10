/**
 * Configuração central de URL do backend para rotas BFF (Backend For Frontend).
 *
 * Este módulo é usado EXCLUSIVAMENTE por rotas server-side do Next.js (app/api/).
 * Nunca importe este módulo em Client Components — use NEXT_PUBLIC_API_URL nesses casos.
 *
 * Variável de ambiente: API_URL_SERVER
 * - Local:      http://localhost:3000
 * - Docker dev: http://backend:3000
 * - Produção:   https://api.pubsystem.com.br
 * - Staging:    https://api-staging.pubsystem.com.br
 *
 * Configure no Vercel: Project Settings → Environment Variables → API_URL_SERVER
 * Documentação: docs/deploy/env-frontend.md
 */
export const BACKEND_URL =
  process.env.API_URL_SERVER || 'http://localhost:3000';
