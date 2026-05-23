import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { PasswordResetController } from '../password-reset.controller';
import { PasswordResetService } from '../password-reset.service';
import { Funcionario } from '../../modulos/funcionario/entities/funcionario.entity';
import { EmailService } from '../../common/email/email.service';
import { PasswordResetType } from '../entities/password-reset.entity';

const makeFuncionario = (overrides: Partial<Funcionario> = {}): Funcionario =>
  Object.assign(new Funcionario(), {
    id: 'func-1',
    email: 'admin@bar.com',
    nome: 'Admin Bar',
    cargo: 'ADMIN',
    tenantId: 'tenant-a',
    ...overrides,
  });

describe('PasswordResetController', () => {
  let controller: PasswordResetController;
  let mockFuncionarioRepo: any;
  let mockPasswordResetService: any;
  let mockEmailService: any;

  beforeEach(async () => {
    mockFuncionarioRepo = {
      findOne: jest.fn(),
    };
    mockPasswordResetService = {
      validateToken: jest.fn(),
      resetPassword: jest.fn(),
      sendResetEmail: jest.fn(),
    };
    mockEmailService = {
      sendPasswordResetEmail: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          { name: 'login', ttl: 900000, limit: 1000 },
          { name: 'long', ttl: 60000, limit: 1000 },
        ]),
      ],
      controllers: [PasswordResetController],
      providers: [
        { provide: PasswordResetService, useValue: mockPasswordResetService },
        { provide: getRepositoryToken(Funcionario), useValue: mockFuncionarioRepo },
        { provide: EmailService, useValue: mockEmailService },
      ],
    }).compile();

    controller = module.get<PasswordResetController>(PasswordResetController);
  });

  describe('POST /senha/recuperar', () => {
    const NEUTRAL_MSG = 'Se os dados estiverem corretos, enviaremos as instruções de recuperação em instantes.';

    it('responde com mensagem genérica mesmo quando e-mail não existe (anti-enumeração)', async () => {
      mockFuncionarioRepo.findOne.mockResolvedValue(null);

      const result = await controller.requestReset({ email: 'naoexiste@bar.com' } as any);

      expect(result.message).toBe(NEUTRAL_MSG);
      expect(mockPasswordResetService.sendResetEmail).not.toHaveBeenCalled();
    });

    it('envia e-mail e retorna mensagem genérica quando e-mail existe', async () => {
      const func = makeFuncionario();
      mockFuncionarioRepo.findOne.mockResolvedValue(func);
      mockPasswordResetService.sendResetEmail.mockResolvedValue({
        url: 'http://localhost:3001/reset?token=abc',
        emailSent: true,
        throttled: false,
      });

      const result = await controller.requestReset({ email: 'admin@bar.com' } as any);

      expect(mockPasswordResetService.sendResetEmail).toHaveBeenCalledWith(
        func.id,
        PasswordResetType.RESET,
      );
      expect(result.message).toBe(NEUTRAL_MSG);
    });

    it('retorna mensagem genérica mesmo quando cooldown ativo (anti-enumeração)', async () => {
      mockFuncionarioRepo.findOne.mockResolvedValue(makeFuncionario());
      mockPasswordResetService.sendResetEmail.mockResolvedValue({
        url: '',
        emailSent: false,
        throttled: true,
      });

      const result = await controller.requestReset({ email: 'admin@bar.com' } as any);
      expect(result.message).toBe(NEUTRAL_MSG);
    });

    it('normaliza e-mail (trim + lowercase) antes de buscar', async () => {
      mockFuncionarioRepo.findOne.mockResolvedValue(null);

      await controller.requestReset({ email: '  ADMIN@BAR.COM  ' } as any);

      expect(mockFuncionarioRepo.findOne).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'admin@bar.com' } }),
      );
    });

    it('resposta é idêntica para e-mail existente e inexistente (anti-timing)', async () => {
      mockFuncionarioRepo.findOne.mockResolvedValue(null);
      const resInexistente = await controller.requestReset({ email: 'nao@existe.com' } as any);

      mockFuncionarioRepo.findOne.mockResolvedValue(makeFuncionario());
      mockPasswordResetService.sendResetEmail.mockResolvedValue({ url: 'url', emailSent: false, throttled: false });
      const resExistente = await controller.requestReset({ email: 'admin@bar.com' } as any);

      expect(resInexistente.message).toBe(resExistente.message);
    });

    it('não expõe resetUrl em produção', async () => {
      const original = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';

      mockFuncionarioRepo.findOne.mockResolvedValue(makeFuncionario());
      mockPasswordResetService.sendResetEmail.mockResolvedValue({
        url: 'http://secret-url/reset?token=xyz',
        emailSent: true,
        throttled: false,
      });

      const result = await controller.requestReset({ email: 'admin@bar.com' } as any);
      expect((result as any).resetUrl).toBeUndefined();

      process.env.NODE_ENV = original;
    });

    it('não expõe resetUrl quando cooldown ativo (mesmo em dev)', async () => {
      const original = process.env.NODE_ENV;
      process.env.NODE_ENV = 'development';

      mockFuncionarioRepo.findOne.mockResolvedValue(makeFuncionario());
      mockPasswordResetService.sendResetEmail.mockResolvedValue({
        url: 'http://dev-url',
        emailSent: false,
        throttled: true,
      });

      const result = await controller.requestReset({ email: 'admin@bar.com' } as any);
      expect((result as any).resetUrl).toBeUndefined();

      process.env.NODE_ENV = original;
    });
  });

  describe('POST /senha/definir', () => {
    it('delega ao PasswordResetService.resetPassword', async () => {
      mockPasswordResetService.resetPassword.mockResolvedValue({ message: 'Senha alterada com sucesso.' });

      const result = await controller.resetPassword({ token: 'valid-token', novaSenha: 'nova123' } as any);

      expect(mockPasswordResetService.resetPassword).toHaveBeenCalledWith('valid-token', 'nova123');
      expect(result).toBeDefined();
    });
  });

  describe('GET /senha/validar-token', () => {
    it('retorna valid: false para token ausente', async () => {
      const result = await controller.validateToken('');
      expect(result.valid).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('retorna valid: false para token curto (< 16 chars)', async () => {
      const result = await controller.validateToken('abc');
      expect(result.valid).toBe(false);
    });

    it('delega ao PasswordResetService.validateToken para token válido', async () => {
      mockPasswordResetService.validateToken.mockResolvedValue({ valid: true, type: 'reset', error: null });

      const result = await controller.validateToken('a'.repeat(32));

      expect(mockPasswordResetService.validateToken).toHaveBeenCalled();
      expect(result.valid).toBe(true);
    });

    it('retorna valid: false quando service retorna token inválido', async () => {
      mockPasswordResetService.validateToken.mockResolvedValue({ valid: false, type: null, error: 'Expirado' });

      const result = await controller.validateToken('a'.repeat(32));
      expect(result.valid).toBe(false);
      expect(result.error).toBe('Expirado');
    });
  });

  /*
   * NOTA: a validação de que @ThrottleStrict/@ThrottleLogin/@ThrottlePublic estão aplicados
   * corretamente NÃO é feita via Reflect.getMetadata aqui, pois isso acopla os testes
   * à chave interna do @nestjs/throttler (sujeita a mudança entre versões).
   * A cobertura correta para esse comportamento é via testes E2E/integração que disparam
   * o ThrottlerGuard real. A presença visual dos decorators no controller é verificada
   * em code review e na documentação da Fase 5.
   */
});
