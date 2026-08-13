import { withSentryConfig } from '@sentry/nextjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: process.env.VERCEL ? undefined : 'standalone',

  outputFileTracingIncludes: {
    '/*': [
      'node_modules/sharp/**/*',
      'node_modules/@img/sharp-*/**/*',
    ],
  },

  typescript: {
    ignoreBuildErrors: false,
  },
  
  // Aumentar limite de body para uploads de imagem de produto (máx 5MB pelo backend)
  // O default do Next.js é 4MB — insuficiente para imagens próximas ao limite
  experimental: {
    serverActions: {
      bodySizeLimit: '6mb',
    },
  },

  // Desabilitar trailing slash para evitar problemas de redirecionamento
  trailingSlash: false,
  
  // Desabilitar redirecionamentos automáticos do Next.js
  skipTrailingSlashRedirect: true,

  // ✅ SEGURANÇA: Headers de segurança para produção
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains; preload',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(self), interest-cohort=()',
          },
        ],
      },
    ];
  },

  // A sua configuração de imagens que você me mostrou. Está correta.
  images: {
    remotePatterns: [
      {
        protocol: 'http',
        hostname: 'localhost',
        port: '3000',
        pathname: '/public/**',
      },
      {
        protocol: 'http',
        hostname: 'backend',
        port: '3000',
        pathname: '/public/**',
      },
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com',
        port: '',
        pathname: '/pub-system-media-storage/**',
      },
    ],
  },

};

module.exports = withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG ?? 'codechips',
  project: process.env.SENTRY_PROJECT ?? 'javascript-nextjs',
  authToken: process.env.SENTRY_AUTH_TOKEN,

  // Silencioso fora do CI para não poluir build local
  silent: !process.env.CI,

  // Upload de source maps apenas quando o token está disponível
  sourcemaps: {
    disable: !process.env.SENTRY_AUTH_TOKEN,
  },

  // Sem telemetria Sentry sobre o wizard
  telemetry: false,
});
