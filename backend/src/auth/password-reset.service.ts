import { Injectable, Logger, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThan } from 'typeorm';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcrypt';
import { PasswordReset, PasswordResetType } from './entities/password-reset.entity';
import { Funcionario } from '../modulos/funcionario/entities/funcionario.entity';
import { EmailService } from '../common/email/email.service';
import { ConfigService } from '@nestjs/config';
import {
  OnboardingEvent,
  logOnboardingEvent,
  maskToken,
  maskEmail,
} from '../common/onboarding/onboarding-events';

const PASSWORD_RESET_NEUTRAL_MESSAGE =
  'Se os dados estiverem corretos, enviaremos as instruções de recuperação em instantes.';

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    @InjectRepository(PasswordReset)
    private readonly passwordResetRepository: Repository<PasswordReset>,
    @InjectRepository(Funcionario)
    private readonly funcionarioRepository: Repository<Funcionario>,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
  ) {}

  async createToken(
    funcionarioId: string,
    type: PasswordResetType = PasswordResetType.RESET,
  ): Promise<{ token: string; url: string }> {
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 24);

    await this.passwordResetRepository
      .createQueryBuilder()
      .update(PasswordReset)
      .set({ usedAt: new Date() })
      .where('funcionario_id = :funcionarioId AND used_at IS NULL', { funcionarioId })
      .execute();

    const reset = this.passwordResetRepository.create({
      funcionarioId,
      token,
      type,
      expiresAt,
    });
    await this.passwordResetRepository.save(reset);

    const frontendUrl = this.configService.get<string>('FRONTEND_URL', 'https://pubsystem.com.br');
    const url = `${frontendUrl}/definir-senha?token=${token}`;

    logOnboardingEvent(this.logger, {
      event: OnboardingEvent.PASSWORD_RESET_LINK_GENERATED,
      userId: funcionarioId,
      tokenType: type,
      reason: `token=${maskToken(token)}`,
    });
    return { token, url };
  }

  async validateToken(token: string): Promise<{ valid: boolean; funcionarioId?: string; type?: string; error?: string }> {
    const reset = await this.passwordResetRepository.findOne({
      where: { token },
    });

    if (!reset) {
      logOnboardingEvent(this.logger, {
        event: OnboardingEvent.TOKEN_VALIDATION_FAILED,
        reason: 'Token não encontrado',
        tokenType: maskToken(token),
      });
      return { valid: false, error: 'Token não encontrado' };
    }
    if (reset.isUsed()) {
      logOnboardingEvent(this.logger, {
        event: OnboardingEvent.TOKEN_VALIDATION_FAILED,
        userId: reset.funcionarioId,
        tokenType: reset.type,
        reason: 'Token já utilizado',
      });
      return { valid: false, error: 'Token já foi utilizado' };
    }
    if (reset.isExpired()) {
      logOnboardingEvent(this.logger, {
        event: OnboardingEvent.TOKEN_VALIDATION_FAILED,
        userId: reset.funcionarioId,
        tokenType: reset.type,
        reason: 'Token expirado',
      });
      return { valid: false, error: 'Token expirado' };
    }

    logOnboardingEvent(this.logger, {
      event: OnboardingEvent.TOKEN_VALIDATED,
      userId: reset.funcionarioId,
      tokenType: reset.type,
    });
    return { valid: true, funcionarioId: reset.funcionarioId, type: reset.type };
  }

  async resetPassword(token: string, novaSenha: string): Promise<{ success: boolean }> {
    const validation = await this.validateToken(token);
    if (!validation.valid) {
      throw new BadRequestException(validation.error);
    }

    const funcionario = await this.funcionarioRepository.findOne({
      where: { id: validation.funcionarioId },
    });
    if (!funcionario) {
      throw new NotFoundException('Funcionário não encontrado');
    }

    const senhaHash = await bcrypt.hash(novaSenha, 10);
    funcionario.senha = senhaHash;
    await this.funcionarioRepository.save(funcionario);

    const reset = await this.passwordResetRepository.findOne({ where: { token } });
    reset.usedAt = new Date();
    await this.passwordResetRepository.save(reset);

    logOnboardingEvent(this.logger, {
      event: OnboardingEvent.PASSWORD_SET,
      userId: funcionario.id,
      email: maskEmail(funcionario.email),
    });
    return { success: true };
  }

  async sendResetEmail(
    funcionarioId: string,
    type: PasswordResetType = PasswordResetType.RESET,
  ): Promise<{ url: string; emailSent: boolean; throttled?: boolean }> {
    const funcionario = await this.funcionarioRepository.findOne({
      where: { id: funcionarioId },
    });
    if (!funcionario) {
      throw new NotFoundException('Funcionário não encontrado');
    }

    const cooldownMinutes = this.configService.get<number>('PASSWORD_RESET_EMAIL_COOLDOWN_MINUTES', 5);
    const cooldownSince = new Date(Date.now() - cooldownMinutes * 60 * 1000);
    const recentReset = await this.passwordResetRepository.findOne({
      where: {
        funcionarioId,
        createdAt: MoreThan(cooldownSince),
      },
    });

    if (recentReset) {
      logOnboardingEvent(this.logger, {
        event: OnboardingEvent.PASSWORD_RESET_EMAIL_THROTTLED,
        userId: funcionario.id,
        email: maskEmail(funcionario.email),
        tokenType: type,
        reason: `cooldown_${cooldownMinutes}min`,
      });
      return { url: '', emailSent: false, throttled: true };
    }

    const { token, url } = await this.createToken(funcionarioId, type);

    const emailResult = await this.emailService.sendPasswordResetEmail({
      to: funcionario.email,
      nomeUsuario: funcionario.nome,
      resetUrl: url,
    });

    logOnboardingEvent(this.logger, {
      event: OnboardingEvent.PASSWORD_RESET_REQUESTED,
      userId: funcionario.id,
      email: maskEmail(funcionario.email),
      tokenType: type,
      emailStatus: emailResult.status === 'SENT' ? 'SENT' : 'SKIPPED_OR_FAILED',
    });
    return { url, emailSent: emailResult.status === 'SENT' };
  }

  async createSetupTokenForAdmin(funcionarioId: string): Promise<{ token: string; url: string }> {
    return this.createToken(funcionarioId, PasswordResetType.SETUP);
  }
}
