/**
 * Helpers puros de validação e normalização de PII (CPF, CNPJ, telefone).
 * Sem dependências externas. Usados por decorators class-validator e diretamente nos services.
 *
 * Regras de log: NUNCA logar CPF/CNPJ/telefone completo — usar maskCpf/maskCnpj/maskPhone.
 */

export function normalizeDigits(value: string): string {
  return (value ?? '').replace(/\D/g, '');
}

// ─── CPF ─────────────────────────────────────────────────────────────────────

const CPF_BLACKLIST = [
  '00000000000',
  '11111111111',
  '22222222222',
  '33333333333',
  '44444444444',
  '55555555555',
  '66666666666',
  '77777777777',
  '88888888888',
  '99999999999',
];

export function isValidCpf(value: string): boolean {
  const digits = normalizeDigits(value);
  if (digits.length !== 11) return false;
  if (CPF_BLACKLIST.includes(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) sum += parseInt(digits[i]) * (10 - i);
  let remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== parseInt(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) sum += parseInt(digits[i]) * (11 - i);
  remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  return remainder === parseInt(digits[10]);
}

// ─── CNPJ ────────────────────────────────────────────────────────────────────

const CNPJ_BLACKLIST = [
  '00000000000000',
  '11111111111111',
  '22222222222222',
  '33333333333333',
  '44444444444444',
  '55555555555555',
  '66666666666666',
  '77777777777777',
  '88888888888888',
  '99999999999999',
];

export function isValidCnpj(value: string): boolean {
  const digits = normalizeDigits(value);
  if (digits.length !== 14) return false;
  if (CNPJ_BLACKLIST.includes(digits)) return false;

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += parseInt(digits[i]) * weights1[i];
  let remainder = sum % 11;
  const d1 = remainder < 2 ? 0 : 11 - remainder;
  if (d1 !== parseInt(digits[12])) return false;

  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  sum = 0;
  for (let i = 0; i < 13; i++) sum += parseInt(digits[i]) * weights2[i];
  remainder = sum % 11;
  const d2 = remainder < 2 ? 0 : 11 - remainder;
  return d2 === parseInt(digits[13]);
}

export function isValidCpfOrCnpj(value: string): boolean {
  const digits = normalizeDigits(value);
  if (digits.length === 11) return isValidCpf(digits);
  if (digits.length === 14) return isValidCnpj(digits);
  return false;
}

// ─── Telefone brasileiro ──────────────────────────────────────────────────────

export function isValidBrazilianPhone(value: string): boolean {
  const digits = normalizeDigits(value);
  return digits.length === 10 || digits.length === 11;
}

// ─── Máscaras para logs (NUNCA logar PII completa) ────────────────────────────

export function maskCpfLog(cpf: string): string {
  const d = normalizeDigits(cpf);
  if (d.length < 3) return '***.***.***-**';
  return `${d.slice(0, 3)}.***.***-**`;
}

export function maskCnpjLog(cnpj: string): string {
  const d = normalizeDigits(cnpj);
  if (d.length < 2) return '**.***.***/****-**';
  return `${d.slice(0, 2)}.***.***/****-**`;
}

export function maskPhoneLog(phone: string): string {
  const d = normalizeDigits(phone);
  if (d.length < 2) return '(**)*****-****';
  return `(${d.slice(0, 2)})*****-****`;
}
