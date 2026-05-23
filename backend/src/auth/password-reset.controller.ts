import { Controller, Post, Get, Body, Query, Logger } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiQuery } from '@nestjs/swagger';
import { IsString, MinLength, IsEmail } from 'class-validator';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PasswordResetService } from './password-reset.service';
import { SkipTenantGuard } from '../common/tenant/guards/tenant.guard';
import { Public } from './decorators/public.decorator';
import { ThrottleStrict, ThrottleLogin, ThrottlePublic } from '../common/decorators/throttle.decorator';
import { Funcionario } from '../modulos/funcionario/entities/funcionario.entity';
import { EmailService } from '../common/email/email.service';
import { PasswordResetType } from './entities/password-reset.entity';
import {
  OnboardingEvent,
  logOnboardingEvent,
  maskEmail,
} from '../common/onboarding/onboarding-events';

const NEUTRAL_RESET_MESSAGE =
  'Se os dados estiverem corretos, enviaremos as instruções de recuperação em instantes.';

class ResetPasswordDto {
  @IsString()
  token: string;

  @IsString()
  @MinLength(6)
  novaSenha: string;
}

class RequestResetDto {
  @IsEmail()
  email: string;
}

@ApiTags('Senha')
@Controller('senha')
@Public()
@SkipTenantGuard()
export class PasswordResetController {
  private readonly logger = new Logger(PasswordResetController.name);

  constructor(
    private readonly passwordResetService: PasswordResetService,
    @InjectRepository(Funcionario)
    private readonly funcionarioRepository: Repository<Funcionario>,
    private readonly emailService: EmailService,
  ) {}

  @ThrottlePublic()
  @Get('validar-token')
  @ApiOperation({ summary: 'Valida um token de reset/setup de senha' })
  @ApiQuery({ name: 'token', required: true })
  @ApiResponse({ status: 200, description: 'Resultado da validação' })
  async validateToken(@Query('token') token: string) {
    if (!token) {
      return { valid: false, error: 'Token não informado. Verifique o link recebido por email.' };
    }
    if (token.length < 16) {
      return { valid: false, error: 'Token inválido. Verifique o link recebido por email.' };
    }

    logOnboardingEvent(this.logger, {
      event: OnboardingEvent.FIRST_ACCESS_STARTED,
      reason: 'validar-token chamado',
    });

    const result = await this.passwordResetService.validateToken(token);
    return { valid: result.valid, type: result.type, error: result.error };
  }

  @ThrottleLogin()
  @Post('definir')
  @ApiOperation({ summary: 'Define uma nova senha usando token' })
  @ApiResponse({ status: 200, description: 'Senha definida com sucesso' })
  @ApiResponse({ status: 400, description: 'Token inválido ou expirado' })
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.passwordResetService.resetPassword(dto.token, dto.novaSenha);
  }

  @ThrottleStrict()
  @Post('recuperar')
  @ApiOperation({ summary: 'Solicita recuperação de senha por email' })
  @ApiResponse({ status: 200, description: 'Se o email existir, um link foi enviado' })
  async requestReset(@Body() dto: RequestResetDto) {
    const emailNormalized = dto.email.trim().toLowerCase();

    const funcionario = await this.funcionarioRepository.findOne({
      where: { email: emailNormalized },
    });

    if (!funcionario) {
      this.logger.warn(`⚠️ Tentativa de reset para email não cadastrado: ${maskEmail(emailNormalized)}`);
      return { message: NEUTRAL_RESET_MESSAGE };
    }

    const { url, emailSent, throttled } = await this.passwordResetService.sendResetEmail(
      funcionario.id,
      PasswordResetType.RESET,
    );

    if (throttled) {
      logOnboardingEvent(this.logger, {
        event: OnboardingEvent.PASSWORD_RESET_EMAIL_THROTTLED,
        userId: funcionario.id,
        email: maskEmail(emailNormalized),
        reason: 'cooldown_ativo',
      });
    } else {
      logOnboardingEvent(this.logger, {
        event: OnboardingEvent.PASSWORD_RESET_REQUESTED,
        userId: funcionario.id,
        email: maskEmail(emailNormalized),
        emailStatus: emailSent ? 'SENT' : 'SKIPPED_OR_FAILED',
      });
    }

    return {
      message: NEUTRAL_RESET_MESSAGE,
      ...(process.env.NODE_ENV !== 'production' && !throttled ? { resetUrl: url } : {}),
    };
  }
}
