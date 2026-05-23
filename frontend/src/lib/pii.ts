/**
 * Helpers de validação e máscara de PII para uso no frontend.
 * Espelha a lógica do backend (pii.validators.ts) para validação client-side.
 *
 * Regras de uso:
 * - Validar no onBlur e no submit.
 * - Mascarar enquanto digita (onChange) para melhor UX.
 * - NUNCA logar CPF/CNPJ/telefone/e-mail completo.
 */

// ─── Utilitários ──────────────────────────────────────────────────────────────

export function onlyDigits(value: string): string {
  return (value ?? '').replace(/\D/g, '');
}

// ─── Máscaras (para exibição e input) ────────────────────────────────────────

export function formatCpf(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export function formatCnpj(value: string): string {
  const d = onlyDigits(value).slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function formatCpfOrCnpj(value: string): string {
  const d = onlyDigits(value);
  return d.length <= 11 ? formatCpf(d) : formatCnpj(d);
}

export function formatPhoneBR(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

// ─── Validadores ─────────────────────────────────────────────────────────────

const CPF_BLACKLIST = [
  '00000000000', '11111111111', '22222222222', '33333333333', '44444444444',
  '55555555555', '66666666666', '77777777777', '88888888888', '99999999999',
];

export function isValidCpf(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 11 || CPF_BLACKLIST.includes(d)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(d[i]) * (10 - i);
  let rem = (sum * 10) % 11;
  if (rem === 10 || rem === 11) rem = 0;
  if (rem !== parseInt(d[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(d[i]) * (11 - i);
  rem = (sum * 10) % 11;
  if (rem === 10 || rem === 11) rem = 0;
  return rem === parseInt(d[10]);
}

const CNPJ_BLACKLIST = [
  '00000000000000', '11111111111111', '22222222222222', '33333333333333',
  '44444444444444', '55555555555555', '66666666666666', '77777777777777',
  '88888888888888', '99999999999999',
];

export function isValidCnpj(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 14 || CNPJ_BLACKLIST.includes(d)) return false;
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += parseInt(d[i]) * w1[i];
  let rem = sum % 11;
  const dig1 = rem < 2 ? 0 : 11 - rem;
  if (dig1 !== parseInt(d[12])) return false;
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  sum = 0;
  for (let i = 0; i < 13; i++) sum += parseInt(d[i]) * w2[i];
  rem = sum % 11;
  const dig2 = rem < 2 ? 0 : 11 - rem;
  return dig2 === parseInt(d[13]);
}

export function isValidCpfOrCnpj(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length === 11) return isValidCpf(d);
  if (d.length === 14) return isValidCnpj(d);
  return false;
}

export function isValidPhoneBR(value: string): boolean {
  const d = onlyDigits(value);
  return d.length === 10 || d.length === 11;
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((value ?? '').trim());
}

// ─── Mensagens amigáveis ──────────────────────────────────────────────────────

export const PII_MESSAGES = {
  cpf: {
    required: 'Informe o CPF para continuar.',
    invalid: 'O CPF informado não parece estar correto. Confira os números e tente novamente.',
  },
  cnpj: {
    required: 'Informe o CNPJ para continuar.',
    invalid: 'O CNPJ informado não parece estar correto. Confira os números e tente novamente.',
  },
  cpfOrCnpj: {
    required: 'Informe o CPF ou CNPJ para continuar.',
    invalid: 'Informe um CPF com 11 números ou um CNPJ com 14 números.',
  },
  phone: {
    required: 'Informe um celular com DDD para contato.',
    invalid: 'O celular informado não parece estar correto. Use um número com DDD.',
    noDdd: 'Inclua o DDD no número do celular.',
  },
  email: {
    required: 'Informe um e-mail para contato.',
    invalid: 'O e-mail informado não parece estar correto. Confira e tente novamente.',
  },
};
