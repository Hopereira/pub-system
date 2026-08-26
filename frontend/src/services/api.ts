// Caminho: frontend/src/services/api.ts
import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import axiosRetry from 'axios-retry';
import { logger } from '@/lib/logger';

const isServer = typeof window === 'undefined';

// URL da API - BFF Proxy para evitar CORS/Cloudflare issues
// No browser: usa /api/proxy (same-origin BFF)
// No servidor: chama backend via variável de ambiente (nunca IP hardcoded)
const getApiBaseUrl = () => {
  if (isServer) {
    // Server-side: usa variável de ambiente ou fallback para local apenas
    // NUNCA colocar IP de produção hardcoded aqui
    return process.env.API_URL_SERVER || 'http://localhost:3000';
  }
  // Browser: usa BFF proxy (same-origin) para evitar CORS
  return '/api/proxy';
};

/**
 * Extrai o slug do tenant do subdomínio atual
 * Ex: casarao-pub-423.pubsystem.com.br → casarao-pub-423
 */
export const getTenantSlugFromHostname = (): string | null => {
  if (isServer) return null;
  
  const hostname = window.location.hostname.toLowerCase();
  const tenantDomain = '.pubsystem.com.br';

  // Hosts locais, apex, infraestrutura e previews não representam tenants.
  if (
    hostname === 'localhost'
    || hostname === '127.0.0.1'
    || hostname === 'pubsystem.com.br'
    || hostname === 'www.pubsystem.com.br'
    || hostname === 'pub-system.vercel.app'
    || hostname.endsWith('.vercel.app')
  ) {
    return null;
  }

  // Só o subdomínio direto do domínio oficial identifica um tenant.
  if (!hostname.endsWith(tenantDomain)) return null;

  const subdomain = hostname.slice(0, -tenantDomain.length);
  if (!subdomain || subdomain.includes('.') || subdomain === 'www' || subdomain === 'api') {
    return null;
  }

  return subdomain;
};

// --- Instância 1: API Autenticada (para o admin) ---
const api = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 60000, // 60 segundos (uploads com imagem via GCS podem levar ~20s na Oracle VM)
  withCredentials: true, // Envia httpOnly cookies (refresh_token)
});

// --- Token refresh state (module-level, não exportado) ---
let isRefreshing = false;
let failedQueue: Array<{ resolve: (token: string) => void; reject: (err: unknown) => void }> = [];
let isRedirectingToLogin = false;

function redirectToLoginOnce() {
  if (!isRedirectingToLogin && window.location.pathname !== '/login') {
    isRedirectingToLogin = true;
    window.location.href = '/login';
  }
}

const processQueue = (error: unknown, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (token) prom.resolve(token);
    else prom.reject(error);
  });
  failedQueue = [];
};

// Configurar retry logic
axiosRetry(api, {
  retries: 3, // Tentar até 3 vezes
  retryDelay: axiosRetry.exponentialDelay, // Delay exponencial (1s, 2s, 4s)
  retryCondition: (error) => {
    // Nunca retentar 429 (rate limit) — agrava o problema
    if (error.response?.status === 429) return false;
    // Nunca retentar POST/PATCH com multipart/form-data — operações não idempotentes
    // (evita criar produto duplicado quando o upload GCS é lento e o cliente dá timeout)
    const method = error.config?.method?.toUpperCase();
    const contentType = error.config?.headers?.['Content-Type'] as string | undefined;
    if ((method === 'POST' || method === 'PATCH') && contentType?.includes('multipart/form-data')) {
      return false;
    }
    // Retry apenas em métodos idempotentes. POST/PATCH/PUT/DELETE podem
    // executar efeitos colaterais no backend e não devem ser repetidos aqui.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method ?? '')) {
      return false;
    }

    // Retry apenas em erros de rede ou 5xx idempotentes
    return axiosRetry.isNetworkOrIdempotentRequestError(error) ||
           (error.response?.status ? error.response.status >= 500 : false);
  },
  onRetry: (retryCount, error, requestConfig) => {
    logger.warn(`Tentativa ${retryCount} de retry`, {
      module: 'API',
      data: { url: requestConfig.url, error: error.message }
    });
  }
});

// Interceptor de Requisição - Log e autenticação
api.interceptors.request.use(
  (config) => {
    // Adiciona timestamp para calcular duração
    (config as any).metadata = { startTime: Date.now() };
    
    if (!isServer) {
      // SECURITY: Token do sessionStorage (isolado por aba) tem prioridade sobre cookie.
      // O cookie httpOnly é compartilhado entre abas — se usarmos apenas ele,
      // o último login (ex: cozinheiro) sobrescreve a sessão do admin em outra aba.
      const accessToken = sessionStorage.getItem('access_token');
      if (accessToken) {
        config.headers['Authorization'] = `Bearer ${accessToken}`;
      }

      // Envia o slug do tenant via X-Tenant-ID para garantir resolução correta no backend
      // (necessário porque o BFF proxy usa IP direto, sem subdomínio de tenant)
      // O TenantInterceptor detecta automaticamente se o valor é UUID ou slug (passo 4)
      const tenantSlug = getTenantSlugFromHostname();
      if (tenantSlug) {
        config.headers['X-Tenant-ID'] = tenantSlug;
      }
    }
    
    // Log da requisição
    logger.api('request', {
      method: config.method?.toUpperCase(),
      url: config.url,
    });
    
    return config;
  },
  (error: AxiosError) => {
    logger.error('Erro ao preparar requisição', { 
      module: 'API', 
      error: error as Error 
    });
    return Promise.reject(error);
  }
);

// Interceptor de Resposta - Log de sucesso/erro
api.interceptors.response.use(
  (response) => {
    const config = response.config as InternalAxiosRequestConfig & { metadata?: { startTime: number } };
    const duration = config.metadata ? Date.now() - config.metadata.startTime : 0;
    
    logger.api('response', {
      method: config.method?.toUpperCase(),
      url: config.url,
      status: response.status,
      duration,
    });
    
    return response;
  },
  async (error: AxiosError) => {
    const config = error.config as InternalAxiosRequestConfig & { metadata?: { startTime: number } };
    const duration = config?.metadata ? Date.now() - config.metadata.startTime : 0;
    
    // Log detalhado de erros
    if (error.response) {
      // Erro do servidor (4xx, 5xx)
      logger.api('error', {
        method: config?.method?.toUpperCase(),
        url: config?.url,
        status: error.response.status,
        duration,
        error: error.response.data,
      });
      
      // Logs específicos por tipo de erro
      if (error.response.status === 401) {
        const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

        // Não tentar refresh em rotas de auth (evita loop)
        const isAuthRoute = originalRequest?.url?.includes('/auth/');
        if (!isAuthRoute && originalRequest && !originalRequest._retry && !isServer) {
          // A sessão desta aba é a única autorização para usar refresh. Nunca
          // recupere uma sessão pelo cookie compartilhado quando ela não existe.
          const sessionToken = sessionStorage.getItem('access_token');
          if (!sessionToken) {
            sessionStorage.removeItem('access_token');
            redirectToLoginOnce();
            return Promise.reject(new Error('Sessão ausente nesta aba'));
          }

          if (isRefreshing) {
            // Já está refreshing — enfileira esta request
            return new Promise((resolve, reject) => {
              failedQueue.push({
                resolve: (newToken: string) => {
                  resolve(api(originalRequest));
                },
                reject,
              });
            });
          }

          originalRequest._retry = true;
          isRefreshing = true;

          try {
            // Se esta aba tem token isolado no sessionStorage, NÃO usar refresh global.
            // O refresh_token cookie pertence ao último login (pode ser outro usuário).
            // Nesse caso, redirecionar para login para preservar isolamento multi-sessão.
            if (sessionToken) {
              processQueue(null, null);
              logger.warn('Token desta aba expirado — redirecionando para login (sessão isolada)', {
                module: 'API',
                data: { url: originalRequest?.url, method: originalRequest?.method, responseData: error.response.data },
              });
              sessionStorage.removeItem('access_token');
              redirectToLoginOnce();
              return Promise.reject(new Error('Sessão expirada'));
            }

            // Sem token isolado: é uma aba nova/única — refresh global é seguro
            // BFF Proxy: chama mesma-origem (/api/auth/refresh) que faz proxy para backend
            const refreshRes = await axios.post(
              '/api/auth/refresh',
              {},
              { withCredentials: true },
            );
            const newToken = refreshRes.data.access_token || refreshRes.data.accessToken;

            // Notifica AuthContext para sincronizar estado em memória + sessionStorage.
            window.dispatchEvent(new CustomEvent('authTokenRefreshed', { detail: { token: newToken } }));

            processQueue(null, newToken);

            // Retry da request original — o cookie httpOnly já está atualizado
            return api(originalRequest);
          } catch (refreshError) {
            processQueue(refreshError, null);
            logger.warn('Refresh token expirado — redirecionando para login', { module: 'API' });
            window.location.href = '/login';
            return Promise.reject(refreshError);
          } finally {
            isRefreshing = false;
          }
        }

        // Fallback: se é rota de auth ou já tentou retry
        logger.warn('Sessão expirada - Token inválido', {
          module: 'API',
          data: { url: originalRequest?.url, method: originalRequest?.method, responseData: error.response.data },
        });
        if (!isServer) {
          window.location.href = '/login';
        }
      } else if (error.response.status === 403) {
        const data = error.response.data as any;
        if (data?.error === 'PLAN_LIMIT_REACHED') {
          logger.warn(`Limite do plano atingido: ${data.limitType} (${data.current}/${data.limit})`, { module: 'API' });
          // Emite evento global para que componentes possam mostrar modal de upgrade
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('plan-limit-reached', { detail: data }));
          }
        } else {
          logger.warn('Acesso negado - Permissão insuficiente', { module: 'API' });
        }
      } else if (error.response.status === 413) {
        logger.warn('Upload rejeitado por payload muito grande (413)', {
          module: 'API',
          data: { url: config?.url, method: config?.method },
        });
        if (!isServer) {
          import('@/lib/client-error-reporter').then(({ reportApiError }) => {
            reportApiError({
              statusCode: 413,
              url: config?.url ?? '',
              method: config?.method?.toUpperCase() ?? 'POST',
              requestId: (error.response!.headers as any)?.['x-request-id'],
              message: 'Upload rejeitado por tamanho acima do permitido',
              metadata: { feature: 'upload', safeReason: 'payload_too_large' },
            });
          }).catch(() => {});
        }
      } else if (error.response.status === 429) {
        logger.warn('Rate limit atingido (429)', {
          module: 'API',
          data: { url: config?.url, method: config?.method },
        });
        if (!isServer) {
          import('@/lib/client-error-reporter').then(({ reportApiError }) => {
            reportApiError({
              statusCode: 429,
              url: config?.url ?? '',
              method: config?.method?.toUpperCase() ?? 'GET',
              requestId: (error.response!.headers as any)?.['x-request-id'],
              message: 'Rate limit atingido',
              metadata: { safeReason: 'rate_limited' },
            });
          }).catch(() => {});
        }
      } else if (error.response.status >= 500) {
        logger.error('Erro interno do servidor', { 
          module: 'API', 
          data: error.response.data 
        });
        if (!isServer) {
          import('@/lib/client-error-reporter').then(({ reportApiError }) => {
            reportApiError({
              statusCode: error.response!.status,
              url: config?.url ?? '',
              method: config?.method?.toUpperCase() ?? 'GET',
              requestId: (error.response!.headers as any)?.['x-request-id'],
              message: `API ${error.response!.status}: ${config?.url}`,
            });
          }).catch(() => {});
        }
      }
    } else if (error.request) {
      // Requisição enviada mas sem resposta (timeout/rede)
      logger.error('Sem resposta do servidor - Timeout ou erro de rede', {
        module: 'API',
        data: { url: config?.url, code: error.code },
      });
    } else {
      // Erro ao configurar a requisição
      logger.error('Erro ao configurar requisição', {
        module: 'API',
        error: error as Error,
      });
    }
    
    return Promise.reject(error);
  }
);

export default api;

// --- Instância 2: API Pública (para o cliente) ---
export const publicApi = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 60000, // 60 segundos
});

// Adiciona os mesmos interceptors de logging na API pública
publicApi.interceptors.request.use(
  (config) => {
    (config as any).metadata = { startTime: Date.now() };
    
    // Adiciona X-Tenant-ID baseado no subdomínio atual
    const tenantSlug = getTenantSlugFromHostname();
    if (tenantSlug) {
      config.headers['X-Tenant-ID'] = tenantSlug;
    }
    
    logger.api('request', {
      method: config.method?.toUpperCase(),
      url: config.url,
    });
    return config;
  },
  (error: AxiosError) => {
    logger.error('Erro ao preparar requisição pública', { 
      module: 'PublicAPI', 
      error: error as Error 
    });
    return Promise.reject(error);
  }
);

publicApi.interceptors.response.use(
  (response) => {
    const config = response.config as InternalAxiosRequestConfig & { metadata?: { startTime: number } };
    const duration = config.metadata ? Date.now() - config.metadata.startTime : 0;
    
    logger.api('response', {
      method: config.method?.toUpperCase(),
      url: config.url,
      status: response.status,
      duration,
    });
    
    return response;
  },
  (error: AxiosError) => {
    const config = error.config as InternalAxiosRequestConfig & { metadata?: { startTime: number } };
    const duration = config?.metadata ? Date.now() - config.metadata.startTime : 0;
    
    if (error.response) {
      logger.api('error', {
        method: config?.method?.toUpperCase(),
        url: config?.url,
        status: error.response.status,
        duration,
        error: error.response.data,
      });
    } else if (error.request) {
      logger.error('Sem resposta do servidor público - Timeout ou erro de rede', {
        module: 'PublicAPI',
        data: { url: config?.url, code: error.code },
      });
    }
    
    return Promise.reject(error);
  }
);
