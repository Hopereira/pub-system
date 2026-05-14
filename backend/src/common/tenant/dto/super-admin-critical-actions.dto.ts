import { BadRequestException } from '@nestjs/common';

/**
 * Valida o campo reason para ações críticas do Super Admin.
 * Lança BadRequestException se inválido.
 */
export function validateReason(reason: unknown, fieldName = 'reason'): string {
  if (typeof reason !== 'string' || reason.trim().length < 5) {
    throw new BadRequestException(
      `O campo "${fieldName}" é obrigatório e deve ter no mínimo 5 caracteres.`,
    );
  }
  if (reason.trim().length > 500) {
    throw new BadRequestException(
      `O campo "${fieldName}" não pode ultrapassar 500 caracteres.`,
    );
  }
  return reason.trim();
}

export interface SuspendTenantDto {
  reason: string;
}

export interface ReactivateTenantDto {
  reason: string;
}

export interface ChangePlanDto {
  plano: string;
  reason: string;
}

export interface UpdateTenantDto {
  nome?: string;
  cnpj?: string;
  config?: any;
  reason: string;
}

export interface ResetAdminPasswordDto {
  novaSenha: string;
  reason: string;
}

export interface SoftDeleteTenantDto {
  reason: string;
}

export interface HardDeleteTenantDto {
  reason: string;
  confirmSlug: string;
  confirmText: string;
}

export interface ResendWelcomeEmailDto {
  reason?: string;
}

export interface GeneratePasswordLinkDto {
  funcionarioId?: string;
  reason?: string;
}

export interface UpdateEmpresaDto {
  nomeFantasia?: string;
  razaoSocial?: string;
  cnpj?: string;
  telefone?: string;
  email?: string;
  endereco?: string;
  reason?: string;
}

export const HARD_DELETE_CONFIRM_TEXT = 'EXCLUIR DEFINITIVAMENTE';
