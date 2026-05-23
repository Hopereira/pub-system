import { Logger } from '@nestjs/common';

/**
 * Eventos internos do ciclo de onboarding de um novo tenant.
 * Usados exclusivamente em logs estruturados — não há banco ou fila.
 * Não usar para analytics pesados; apenas rastreabilidade operacional.
 */
export enum OnboardingEvent {
  TENANT_CREATED = 'TENANT_CREATED',
  WELCOME_EMAIL_SENT = 'WELCOME_EMAIL_SENT',
  WELCOME_EMAIL_SKIPPED = 'WELCOME_EMAIL_SKIPPED',
  WELCOME_EMAIL_FAILED = 'WELCOME_EMAIL_FAILED',
  FIRST_ACCESS_STARTED = 'FIRST_ACCESS_STARTED',
  PASSWORD_SET = 'PASSWORD_SET',
  ONBOARDING_COMPLETED = 'ONBOARDING_COMPLETED',
  PASSWORD_RESET_REQUESTED = 'PASSWORD_RESET_REQUESTED',
  PASSWORD_RESET_LINK_GENERATED = 'PASSWORD_RESET_LINK_GENERATED',
  PASSWORD_RESET_EMAIL_THROTTLED = 'PASSWORD_RESET_EMAIL_THROTTLED',
  TOKEN_VALIDATED = 'TOKEN_VALIDATED',
  TOKEN_VALIDATION_FAILED = 'TOKEN_VALIDATION_FAILED',
}

export interface OnboardingEventPayload {
  event: OnboardingEvent;
  tenantId?: string;
  userId?: string;
  email?: string;
  slug?: string;
  tokenType?: string;
  emailStatus?: string;
  reason?: string;
}

/**
 * Mascara um token para logs — exibe apenas primeiros 8 caracteres.
 * Garante que o token completo nunca apareça em logs.
 */
export function maskToken(token: string): string {
  if (!token || token.length < 8) return '[MASKED]';
  return `${token.slice(0, 8)}...[MASKED]`;
}

/**
 * Mascara um email — exibe usuario parcialmente e domínio completo.
 * Exemplo: jo**@empresa.com
 */
export function maskEmail(email: string): string {
  if (!email || !email.includes('@')) return '[email]';
  const [user, domain] = email.split('@');
  if (user.length <= 2) return `**@${domain}`;
  return `${user.slice(0, 2)}**@${domain}`;
}

/**
 * Mascara um CPF para logs — exibe apenas 3 primeiros dígitos + ***.
 * Exemplo: 123.456.789-00 → 123.***.***-**
 * Nunca logar CPF completo — dado sensível conforme LGPD Art. 5º.
 */
export function maskCpf(cpf: string): string {
  if (!cpf) return '[cpf]';
  const digits = cpf.replace(/\D/g, '');
  if (digits.length < 3) return '***.***.***-**';
  return `${digits.slice(0, 3)}.***.***-**`;
}

/**
 * Emite um evento de onboarding como log estruturado.
 * Nunca loga senha, token completo ou secrets.
 */
export function logOnboardingEvent(
  logger: Logger,
  payload: OnboardingEventPayload,
): void {
  const safePayload = {
    event: payload.event,
    ...(payload.tenantId ? { tenantId: payload.tenantId } : {}),
    ...(payload.userId ? { userId: payload.userId } : {}),
    ...(payload.email ? { email: maskEmail(payload.email) } : {}),
    ...(payload.slug ? { slug: payload.slug } : {}),
    ...(payload.tokenType ? { tokenType: payload.tokenType } : {}),
    ...(payload.emailStatus ? { emailStatus: payload.emailStatus } : {}),
    ...(payload.reason ? { reason: payload.reason } : {}),
  };

  logger.log(`[ONBOARDING] ${payload.event} ${JSON.stringify(safePayload)}`);
}
