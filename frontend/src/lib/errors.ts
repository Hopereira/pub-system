/**
 * Helper central para mensagens de erro amigáveis
 *
 * Nunca expõe:
 *   - stack trace
 *   - nomes de DTO, campo interno, tabela SQL
 *   - códigos de erro técnicos em inglês
 *   - tokens ou PII
 *
 * Uso:
 *   toast.error(getFriendlyErrorMessage(error));
 *   toast.error(getFriendlyErrorMessage(error, 'Erro ao salvar produto.'));
 */

export interface ApiErrorShape {
  response?: {
    status?: number;
    data?: {
      message?: string | string[];
      error?: string;
      statusCode?: number;
    };
  };
  message?: string;
  code?: string;
}

const STATUS_MESSAGES: Record<number, string> = {
  400: 'Confira os campos destacados antes de continuar.',
  401: 'Sua sessão expirou. Faça login novamente para continuar.',
  403: 'Você não tem acesso a esta área.',
  404: 'Não encontramos o que você procura.',
  409: 'Este registro já existe ou conflita com outro existente.',
  422: 'Os dados enviados são inválidos. Confira e tente novamente.',
  429: 'Muitas tentativas em pouco tempo. Aguarde alguns minutos antes de tentar novamente.',
  500: 'Algo não saiu como esperado. Tente novamente em instantes.',
  502: 'O servidor está temporariamente indisponível. Tente novamente em instantes.',
  503: 'O serviço está temporariamente indisponível. Tente novamente em instantes.',
};

const TECHNICAL_PATTERNS = [
  /network error/i,
  /request failed with status/i,
  /cannot read propert/i,
  /undefined is not/i,
  /is not a function/i,
  /failed to fetch/i,
  /econnrefused/i,
  /etimedout/i,
  /socket hang up/i,
  /json parse error/i,
  /bad request/i,
  /internal server error/i,
  /forbidden/i,
  /unauthorized/i,
  /validation failed/i,
  /queryfailederror/i,
  /typeorm/i,
  /at object\./i,
  /at async/i,
];

function isTechnicalMessage(msg: string): boolean {
  return TECHNICAL_PATTERNS.some((pattern) => pattern.test(msg));
}

export function getFriendlyErrorMessage(
  error: unknown,
  fallback = 'Algo não saiu como esperado. Tente novamente em instantes.',
): string {
  if (!error) return fallback;

  const err = error as ApiErrorShape;
  const status = err.response?.status;

  // 1. Mensagem amigável específica do backend (já tratada lá)
  const apiMsg = err.response?.data?.message;
  if (apiMsg) {
    const msg = Array.isArray(apiMsg) ? apiMsg[0] : apiMsg;
    if (msg && !isTechnicalMessage(msg)) return msg;
  }

  // 2. Mapear por status HTTP
  if (status && STATUS_MESSAGES[status]) {
    return STATUS_MESSAGES[status];
  }

  // 3. Erro de rede (sem response)
  if (!err.response && err.message) {
    if (isTechnicalMessage(err.message)) {
      return 'Não foi possível conectar agora. Verifique sua internet e tente novamente.';
    }
    if (!isTechnicalMessage(err.message)) return err.message;
  }

  // 4. Fallback genérico seguro
  return fallback;
}
