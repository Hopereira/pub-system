import {
  isOperationalCargo,
  isEmployeeSessionExpired,
  getEmployeeSessionExpiresAt,
  OPERATIONAL_SESSION_DURATION_MS,
  SESSION_EXPIRED_CODE,
} from './employee-session.helper';

describe('employee-session.helper', () => {
  describe('isOperationalCargo', () => {
    it('retorna true para GARCOM', () => {
      expect(isOperationalCargo('GARCOM')).toBe(true);
    });

    it('retorna true para COZINHEIRO', () => {
      expect(isOperationalCargo('COZINHEIRO')).toBe(true);
    });

    it('retorna true para COZINHA (alias legado)', () => {
      expect(isOperationalCargo('COZINHA')).toBe(true);
    });

    it('retorna true para CAIXA', () => {
      expect(isOperationalCargo('CAIXA')).toBe(true);
    });

    it('retorna true para BARTENDER', () => {
      expect(isOperationalCargo('BARTENDER')).toBe(true);
    });

    it('retorna false para ADMIN', () => {
      expect(isOperationalCargo('ADMIN')).toBe(false);
    });

    it('retorna false para GERENTE', () => {
      expect(isOperationalCargo('GERENTE')).toBe(false);
    });

    it('retorna false para SUPER_ADMIN', () => {
      expect(isOperationalCargo('SUPER_ADMIN')).toBe(false);
    });
  });

  describe('getEmployeeSessionExpiresAt', () => {
    it('retorna checkIn + 8 horas', () => {
      const checkIn = new Date('2025-01-01T10:00:00Z');
      const expiresAt = getEmployeeSessionExpiresAt(checkIn);
      expect(expiresAt.toISOString()).toBe('2025-01-01T18:00:00.000Z');
    });
  });

  describe('isEmployeeSessionExpired', () => {
    it('retorna false para checkIn há 7h59min (ainda válido)', () => {
      const checkIn = new Date(Date.now() - (8 * 60 * 60 * 1000 - 60 * 1000)); // 7h59min atrás
      expect(isEmployeeSessionExpired(checkIn)).toBe(false);
    });

    it('retorna true para checkIn há 8h01min (expirado)', () => {
      const checkIn = new Date(Date.now() - (8 * 60 * 60 * 1000 + 60 * 1000)); // 8h01min atrás
      expect(isEmployeeSessionExpired(checkIn)).toBe(true);
    });

    it('retorna false para checkIn agora mesmo', () => {
      const checkIn = new Date();
      expect(isEmployeeSessionExpired(checkIn)).toBe(false);
    });

    it('retorna true para checkIn há exatamente 8h + 1ms', () => {
      const checkIn = new Date(Date.now() - OPERATIONAL_SESSION_DURATION_MS - 1);
      expect(isEmployeeSessionExpired(checkIn)).toBe(true);
    });
  });

  describe('SESSION_EXPIRED_CODE', () => {
    it('é SESSION_EXPIRED_OPERATIONAL', () => {
      expect(SESSION_EXPIRED_CODE).toBe('SESSION_EXPIRED_OPERATIONAL');
    });
  });
});
