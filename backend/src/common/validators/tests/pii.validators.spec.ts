import {
  isValidCpf,
  isValidCnpj,
  isValidCpfOrCnpj,
  isValidBrazilianPhone,
  normalizeDigits,
  maskCpfLog,
  maskCnpjLog,
  maskPhoneLog,
} from '../pii.validators';

describe('normalizeDigits', () => {
  it('remove pontuação de CPF formatado', () => {
    expect(normalizeDigits('123.456.789-09')).toBe('12345678909');
  });

  it('remove pontuação de CNPJ formatado', () => {
    expect(normalizeDigits('11.222.333/0001-81')).toBe('11222333000181');
  });

  it('retorna string vazia para null/undefined', () => {
    expect(normalizeDigits(null as any)).toBe('');
    expect(normalizeDigits(undefined as any)).toBe('');
  });
});

// ─── CPF ─────────────────────────────────────────────────────────────────────

describe('isValidCpf', () => {
  it('aceita CPF válido sem pontuação', () => {
    expect(isValidCpf('52998224725')).toBe(true);
    expect(isValidCpf('11144477735')).toBe(true);
  });

  it('aceita CPF válido com pontuação', () => {
    expect(isValidCpf('529.982.247-25')).toBe(true);
  });

  it('rejeita CPF com comprimento incorreto', () => {
    expect(isValidCpf('1234567890')).toBe(false);
    expect(isValidCpf('123456789012')).toBe(false);
  });

  it('rejeita CPF com todos os dígitos iguais (sequência inválida)', () => {
    for (let i = 0; i <= 9; i++) {
      expect(isValidCpf(String(i).repeat(11))).toBe(false);
    }
  });

  it('rejeita CPF com dígito verificador incorreto', () => {
    expect(isValidCpf('52998224726')).toBe(false);
    expect(isValidCpf('52998224700')).toBe(false);
  });

  it('rejeita string vazia', () => {
    expect(isValidCpf('')).toBe(false);
  });

  it('rejeita CPF com letras', () => {
    expect(isValidCpf('529a8224725')).toBe(false);
  });
});

// ─── CNPJ ────────────────────────────────────────────────────────────────────

describe('isValidCnpj', () => {
  it('aceita CNPJ válido sem pontuação', () => {
    expect(isValidCnpj('11222333000181')).toBe(true);
    expect(isValidCnpj('45997418000153')).toBe(true);
  });

  it('aceita CNPJ válido com pontuação', () => {
    expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
  });

  it('rejeita CNPJ com comprimento incorreto', () => {
    expect(isValidCnpj('1122233300018')).toBe(false);
    expect(isValidCnpj('112223330001810')).toBe(false);
  });

  it('rejeita CNPJ com todos os dígitos iguais (sequência inválida)', () => {
    for (let i = 0; i <= 9; i++) {
      expect(isValidCnpj(String(i).repeat(14))).toBe(false);
    }
  });

  it('rejeita CNPJ com dígito verificador incorreto', () => {
    expect(isValidCnpj('11222333000182')).toBe(false);
    expect(isValidCnpj('11222333000100')).toBe(false);
  });

  it('rejeita string vazia', () => {
    expect(isValidCnpj('')).toBe(false);
  });
});

// ─── CPF ou CNPJ ─────────────────────────────────────────────────────────────

describe('isValidCpfOrCnpj', () => {
  it('aceita CPF válido', () => {
    expect(isValidCpfOrCnpj('52998224725')).toBe(true);
  });

  it('aceita CNPJ válido', () => {
    expect(isValidCpfOrCnpj('11222333000181')).toBe(true);
  });

  it('rejeita valor com tamanho diferente de 11 ou 14 (após strip)', () => {
    expect(isValidCpfOrCnpj('123456789')).toBe(false);
    expect(isValidCpfOrCnpj('1234567890123')).toBe(false);
  });

  it('rejeita CPF inválido', () => {
    expect(isValidCpfOrCnpj('00000000000')).toBe(false);
  });

  it('rejeita CNPJ inválido', () => {
    expect(isValidCpfOrCnpj('00000000000000')).toBe(false);
  });

  it('rejeita string vazia', () => {
    expect(isValidCpfOrCnpj('')).toBe(false);
  });
});

// ─── Telefone ────────────────────────────────────────────────────────────────

describe('isValidBrazilianPhone', () => {
  it('aceita celular com DDD (11 dígitos)', () => {
    expect(isValidBrazilianPhone('21999998888')).toBe(true);
    expect(isValidBrazilianPhone('11987654321')).toBe(true);
  });

  it('aceita fixo com DDD (10 dígitos)', () => {
    expect(isValidBrazilianPhone('2122223333')).toBe(true);
    expect(isValidBrazilianPhone('1133334444')).toBe(true);
  });

  it('aceita número com pontuação (remove antes de validar)', () => {
    expect(isValidBrazilianPhone('(21) 99999-8888')).toBe(true);
    expect(isValidBrazilianPhone('(11) 3333-4444')).toBe(true);
  });

  it('rejeita número sem DDD (9 ou menos dígitos)', () => {
    expect(isValidBrazilianPhone('999998888')).toBe(false);
    expect(isValidBrazilianPhone('912345678')).toBe(false);
  });

  it('rejeita número com mais de 11 dígitos', () => {
    expect(isValidBrazilianPhone('219999988889')).toBe(false);
  });

  it('rejeita string vazia', () => {
    expect(isValidBrazilianPhone('')).toBe(false);
  });
});

// ─── Máscaras de log ──────────────────────────────────────────────────────────

describe('maskCpfLog', () => {
  it('oculta os últimos 8 dígitos', () => {
    const masked = maskCpfLog('52998224725');
    expect(masked).toBe('529.***.***-**');
    expect(masked).not.toContain('98224725');
  });

  it('funciona com CPF formatado', () => {
    const masked = maskCpfLog('529.982.247-25');
    expect(masked).toBe('529.***.***-**');
  });
});

describe('maskCnpjLog', () => {
  it('oculta os últimos 12 dígitos', () => {
    const masked = maskCnpjLog('11222333000181');
    expect(masked).toBe('11.***.***/****-**');
    expect(masked).not.toContain('222333000181');
  });

  it('funciona com CNPJ formatado', () => {
    const masked = maskCnpjLog('11.222.333/0001-81');
    expect(masked).toBe('11.***.***/****-**');
  });
});

describe('maskPhoneLog', () => {
  it('oculta os dígitos após o DDD', () => {
    const masked = maskPhoneLog('21999998888');
    expect(masked).toBe('(21)*****-****');
    expect(masked).not.toContain('999998888');
  });

  it('funciona com telefone formatado', () => {
    const masked = maskPhoneLog('(21) 99999-8888');
    expect(masked).toBe('(21)*****-****');
  });
});
