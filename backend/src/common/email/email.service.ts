import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

export enum EmailStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  SKIPPED = 'SKIPPED',
  FAILED = 'FAILED',
}

export interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface SendEmailResult {
  status: EmailStatus;
  messageId?: string;
  error?: string;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private transporter: nodemailer.Transporter | null = null;
  private readonly enabled: boolean;

  constructor(private readonly configService: ConfigService) {
    this.enabled = this.configService.get<string>('EMAIL_ENABLED', 'false') === 'true';

    if (this.enabled) {
      const host = this.configService.get<string>('SMTP_HOST');
      const port = this.configService.get<number>('SMTP_PORT', 587);
      const user = this.configService.get<string>('SMTP_USER');
      const pass = this.configService.get<string>('SMTP_PASS');

      if (host && user && pass) {
        this.transporter = nodemailer.createTransport({
          host,
          port,
          secure: port === 465,
          auth: { user, pass },
        });
        this.logger.log(`📧 EmailService inicializado (host: ${host})`);
      } else {
        this.logger.warn('⚠️ EMAIL_ENABLED=true mas SMTP_HOST/USER/PASS não configurados — emails serão SKIPPED');
      }
    } else {
      this.logger.log('📧 EmailService desabilitado (EMAIL_ENABLED=false)');
    }
  }

  async send(options: SendEmailOptions): Promise<SendEmailResult> {
    if (!this.enabled || !this.transporter) {
      this.logger.log(`📧 Email SKIPPED (desabilitado): ${options.subject} → ${options.to}`);
      return { status: EmailStatus.SKIPPED };
    }

    try {
      const from = this.configService.get<string>('SMTP_FROM', 'Pub System <noreply@pubsystem.com.br>');

      const info = await this.transporter.sendMail({
        from,
        to: options.to,
        subject: options.subject,
        html: options.html,
        text: options.text,
      });

      this.logger.log(`✅ Email enviado: ${options.subject} → ${options.to} (${info.messageId})`);
      return { status: EmailStatus.SENT, messageId: info.messageId };
    } catch (error: any) {
      this.logger.error(`❌ Falha ao enviar email: ${options.subject} → ${options.to}: ${error.message}`, error.stack);
      return { status: EmailStatus.FAILED, error: error.message };
    }
  }

  async sendWelcomeEmail(params: {
    to: string;
    nomeEstabelecimento: string;
    slug: string;
    nomeAdmin: string;
    plano?: string;
    senhaTemporaria?: string;
    passwordSetupUrl?: string;
  }): Promise<SendEmailResult> {
    const loginUrl = `https://${params.slug}.pubsystem.com.br`;
    const frontendUrl = this.configService.get<string>('FRONTEND_URL', 'https://pubsystem.com.br');

    const planoLabel: Record<string, string> = {
      FREE: 'Gratuito',
      BASIC: 'Básico',
      PRO: 'Profissional',
      ENTERPRISE: 'Enterprise',
    };
    const planoNome = planoLabel[params.plano || ''] || params.plano || 'Gratuito';

    const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background: #f9fafb;">
  <div style="background: white; border-radius: 12px; padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 24px;">
      <h1 style="color: #f59e0b; margin: 0;">🍺 Pub System</h1>
    </div>

    <h2 style="color: #1f2937;">Bem-vindo ao Pub System, ${params.nomeAdmin}!</h2>

    <p style="color: #4b5563; line-height: 1.6;">
      Seu estabelecimento <strong>${params.nomeEstabelecimento}</strong> foi criado com sucesso na plataforma!
    </p>

    <div style="background: #fef3c7; border: 1px solid #fcd34d; border-radius: 8px; padding: 20px; margin: 20px 0;">
      <table style="width: 100%; border-collapse: collapse;">
        <tr>
          <td style="padding: 6px 0; color: #92400e; font-size: 14px; width: 140px;"><strong>🏪 Estabelecimento:</strong></td>
          <td style="padding: 6px 0; color: #1f2937; font-size: 14px;">${params.nomeEstabelecimento}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #92400e; font-size: 14px;"><strong>📧 E-mail de acesso:</strong></td>
          <td style="padding: 6px 0; color: #1f2937; font-size: 14px;">${params.to}</td>
        </tr>
        ${params.senhaTemporaria ? `
        <tr>
          <td style="padding: 6px 0; color: #92400e; font-size: 14px;"><strong>� Senha temporária:</strong></td>
          <td style="padding: 6px 0; color: #1f2937; font-size: 14px; font-family: monospace; font-weight: bold;">${params.senhaTemporaria}</td>
        </tr>` : ''}
        <tr>
          <td style="padding: 6px 0; color: #92400e; font-size: 14px;"><strong>📦 Plano contratado:</strong></td>
          <td style="padding: 6px 0; color: #1f2937; font-size: 14px;">${planoNome}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #92400e; font-size: 14px;"><strong>🔗 Seu endereço:</strong></td>
          <td style="padding: 6px 0; font-size: 14px;">
            <a href="${loginUrl}" style="color: #d97706; font-weight: bold;">${loginUrl}</a>
          </td>
        </tr>
      </table>
    </div>

    ${params.passwordSetupUrl ? `
    <div style="text-align: center; margin: 24px 0;">
      <p style="color: #4b5563; margin-bottom: 12px;">Clique no botão abaixo para definir sua senha de acesso:</p>
      <a href="${params.passwordSetupUrl}" style="display: inline-block; background: #f59e0b; color: #000; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px;">
        🔐 Definir Minha Senha
      </a>
      <p style="color: #9ca3af; font-size: 12px; margin-top: 8px;">Este link expira em 24 horas.</p>
    </div>
    ` : `
    <div style="text-align: center; margin: 24px 0;">
      <a href="${loginUrl}" style="display: inline-block; background: #f59e0b; color: #000; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px;">
        🚀 Acessar o Painel
      </a>
    </div>
    `}

    <div style="border-top: 1px solid #e5e7eb; padding-top: 16px; margin-top: 24px;">
      <p style="color: #6b7280; font-size: 14px; margin: 0 0 8px;"><strong>Próximos passos:</strong></p>
      <ol style="color: #4b5563; font-size: 14px; line-height: 1.8; margin: 0; padding-left: 20px;">
        <li>Acesse o painel com seu e-mail e senha</li>
        <li>Configure o cardápio e os ambientes do seu bar</li>
        <li>Cadastre seus funcionários</li>
        <li>Comece a atender!</li>
      </ol>
    </div>

    <div style="text-align: center; margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb;">
      <p style="color: #9ca3af; font-size: 12px;">
        ${params.nomeEstabelecimento} · Powered by <a href="${frontendUrl}" style="color: #f59e0b;">Pub System</a>
      </p>
    </div>
  </div>
</body>
</html>`;

    const senhaInfo = params.senhaTemporaria
      ? `\nSenha temporária: ${params.senhaTemporaria}`
      : params.passwordSetupUrl
      ? `\nDefina sua senha: ${params.passwordSetupUrl}`
      : '';

    const text = `Bem-vindo ao Pub System, ${params.nomeAdmin}!\n\nSeu estabelecimento "${params.nomeEstabelecimento}" foi criado com sucesso.\n\nE-mail de acesso: ${params.to}${senhaInfo}\nPlano: ${planoNome}\nURL de acesso: ${loginUrl}\n\nEquipe Pub System`;

    return this.send({
      to: params.to,
      subject: `🍺 Sua conta no Pub System foi criada — ${params.nomeEstabelecimento}`,
      html,
      text,
    });
  }

  async sendPasswordResetEmail(params: {
    to: string;
    nomeUsuario: string;
    resetUrl: string;
  }): Promise<SendEmailResult> {
    const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background: #f9fafb;">
  <div style="background: white; border-radius: 12px; padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 24px;">
      <h1 style="color: #f59e0b; margin: 0;">🍺 Pub System</h1>
    </div>
    
    <h2 style="color: #1f2937;">Definição de Senha</h2>
    
    <p style="color: #4b5563; line-height: 1.6;">
      Olá <strong>${params.nomeUsuario}</strong>, clique no botão abaixo para definir sua senha:
    </p>
    
    <div style="text-align: center; margin: 24px 0;">
      <a href="${params.resetUrl}" style="display: inline-block; background: #f59e0b; color: #000; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px;">
        Definir Senha
      </a>
    </div>
    
    <p style="color: #6b7280; font-size: 12px;">
      Se você não solicitou este email, pode ignorá-lo com segurança.<br>
      Este link expira em 24 horas.
    </p>
    
    <div style="text-align: center; margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb;">
      <p style="color: #9ca3af; font-size: 12px;">
        Powered by <a href="https://pubsystem.com.br" style="color: #f59e0b;">Pub System</a>
      </p>
    </div>
  </div>
</body>
</html>`;

    const text = `Olá ${params.nomeUsuario},\n\nClique no link abaixo para definir sua senha:\n${params.resetUrl}\n\nEste link expira em 24 horas.\n\nEquipe Pub System`;

    return this.send({
      to: params.to,
      subject: '🔐 Definição de Senha — Pub System',
      html,
      text,
    });
  }

  async sendTrialExpiringEmail(params: {
    to: string;
    nomeEstabelecimento: string;
    nomeAdmin: string;
    daysLeft: number;
    trialEndsAt: Date;
  }): Promise<SendEmailResult> {
    const frontendUrl = this.configService.get<string>('FRONTEND_URL', 'https://pubsystem.com.br');
    const dataFormatada = params.trialEndsAt.toLocaleDateString('pt-BR');
    const isToday = params.daysLeft === 0;
    const urgency = isToday
      ? '⚠️ Hoje é o último dia do seu trial!'
      : `⏳ Seu trial vence em ${params.daysLeft} dia${params.daysLeft === 1 ? '' : 's'}`;

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background: #f9fafb;">
  <div style="background: white; border-radius: 12px; padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 24px;">
      <h1 style="color: #f59e0b; margin: 0;">🍺 Pub System</h1>
    </div>
    <h2 style="color: #dc2626;">${urgency}</h2>
    <p style="color: #4b5563; line-height: 1.6;">
      Olá <strong>${params.nomeAdmin}</strong>, seu período de trial do <strong>${params.nomeEstabelecimento}</strong> vence em <strong>${dataFormatada}</strong>.
    </p>
    <div style="background: #fef2f2; border: 1px solid #fca5a5; border-radius: 8px; padding: 16px; margin: 20px 0;">
      <p style="color: #7f1d1d; margin: 0;">Após o vencimento, sua conta será suspensa e você perderá o acesso até regularizar sua assinatura.</p>
    </div>
    <div style="text-align: center; margin: 24px 0;">
      <a href="${frontendUrl}" style="display: inline-block; background: #f59e0b; color: #000; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px;">
        💳 Assinar Agora
      </a>
    </div>
    <div style="text-align: center; margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb;">
      <p style="color: #9ca3af; font-size: 12px;">Pub System · <a href="${frontendUrl}" style="color: #f59e0b;">pubsystem.com.br</a></p>
    </div>
  </div>
</body></html>`;

    const subject = isToday
      ? `⚠️ Último dia de trial — ${params.nomeEstabelecimento}`
      : `⏳ Seu trial vence em ${params.daysLeft} dia${params.daysLeft === 1 ? '' : 's'} — ${params.nomeEstabelecimento}`;

    return this.send({ to: params.to, subject, html });
  }

  async sendTrialSuspendedEmail(params: {
    to: string;
    nomeEstabelecimento: string;
    nomeAdmin: string;
    suspendedAt: Date;
  }): Promise<SendEmailResult> {
    const frontendUrl = this.configService.get<string>('FRONTEND_URL', 'https://pubsystem.com.br');
    const dataFormatada = params.suspendedAt.toLocaleDateString('pt-BR');

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background: #f9fafb;">
  <div style="background: white; border-radius: 12px; padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 24px;">
      <h1 style="color: #f59e0b; margin: 0;">🍺 Pub System</h1>
    </div>
    <h2 style="color: #dc2626;">🔒 Conta suspensa por trial vencido</h2>
    <p style="color: #4b5563; line-height: 1.6;">
      Olá <strong>${params.nomeAdmin}</strong>, a conta de <strong>${params.nomeEstabelecimento}</strong> foi suspensa em ${dataFormatada} por vencimento do período de trial.
    </p>
    <div style="background: #fef2f2; border: 1px solid #fca5a5; border-radius: 8px; padding: 16px; margin: 20px 0;">
      <p style="color: #7f1d1d; margin: 0;">Para reativar o acesso, assine um dos planos disponíveis. Seus dados estão preservados.</p>
    </div>
    <div style="text-align: center; margin: 24px 0;">
      <a href="${frontendUrl}" style="display: inline-block; background: #f59e0b; color: #000; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px;">
        💳 Reativar Conta
      </a>
    </div>
    <div style="text-align: center; margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb;">
      <p style="color: #9ca3af; font-size: 12px;">Pub System · <a href="${frontendUrl}" style="color: #f59e0b;">pubsystem.com.br</a></p>
    </div>
  </div>
</body></html>`;

    return this.send({
      to: params.to,
      subject: `🔒 Conta suspensa — ${params.nomeEstabelecimento}`,
      html,
    });
  }

  async sendScheduledDeletionWarningEmail(params: {
    to: string;
    nomeEstabelecimento: string;
    nomeAdmin: string;
    scheduledDeletionAt: Date;
  }): Promise<SendEmailResult> {
    const frontendUrl = this.configService.get<string>('FRONTEND_URL', 'https://pubsystem.com.br');
    const dataFormatada = params.scheduledDeletionAt.toLocaleDateString('pt-BR');

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background: #f9fafb;">
  <div style="background: white; border-radius: 12px; padding: 32px; box-shadow: 0 1px 3px rgba(0,0,0,0.1);">
    <div style="text-align: center; margin-bottom: 24px;">
      <h1 style="color: #f59e0b; margin: 0;">🍺 Pub System</h1>
    </div>
    <h2 style="color: #dc2626;">⚠️ Exclusão de dados programada</h2>
    <p style="color: #4b5563; line-height: 1.6;">
      Olá <strong>${params.nomeAdmin}</strong>, a conta de <strong>${params.nomeEstabelecimento}</strong> está suspensa há mais de 30 dias.
    </p>
    <div style="background: #fff7ed; border: 1px solid #fed7aa; border-radius: 8px; padding: 16px; margin: 20px 0;">
      <p style="color: #7c2d12; font-weight: bold; margin: 0 0 8px;">Os dados da conta serão removidos em: <span style="color: #dc2626;">${dataFormatada}</span></p>
      <p style="color: #7c2d12; margin: 0;">Para evitar a exclusão definitiva, reative sua conta assinando um plano antes desta data.</p>
    </div>
    <div style="text-align: center; margin: 24px 0;">
      <a href="${frontendUrl}" style="display: inline-block; background: #f59e0b; color: #000; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px;">
        🚑 Reativar e Salvar Dados
      </a>
    </div>
    <div style="text-align: center; margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb;">
      <p style="color: #9ca3af; font-size: 12px;">Pub System · <a href="${frontendUrl}" style="color: #f59e0b;">pubsystem.com.br</a></p>
    </div>
  </div>
</body></html>`;

    return this.send({
      to: params.to,
      subject: `⚠️ Dados programados para exclusão em ${dataFormatada} — ${params.nomeEstabelecimento}`,
      html,
    });
  }

  async sendTenantSuspendedEmail(params: {
    to: string;
    nomeEstabelecimento: string;
    slug: string;
    nomeAdmin?: string;
    reason?: string;
    actorEmail?: string;
  }): Promise<SendEmailResult> {
    const frontendUrl = this.configService.get<string>('FRONTEND_URL', 'https://pubsystem.com.br');
    const loginUrl = `https://${params.slug}.pubsystem.com.br`;
    const saudacao = params.nomeAdmin ? `Olá <strong>${params.nomeAdmin}</strong>,` : 'Olá,';
    const motivo = params.reason?.trim();

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#f9fafb;">
  <div style="background:white;border-radius:12px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <h1 style="color:#f59e0b;margin:0 0 24px;text-align:center;">Pub System</h1>
    <h2 style="color:#dc2626;">Seu estabelecimento foi suspenso</h2>
    <p style="color:#4b5563;line-height:1.6;">${saudacao}</p>
    <p style="color:#4b5563;line-height:1.6;">O acesso ao estabelecimento <strong>${params.nomeEstabelecimento}</strong> foi suspenso no Pub System.</p>
    ${motivo ? `<div style="background:#fef2f2;border:1px solid #fca5a5;border-radius:8px;padding:16px;margin:20px 0;"><p style="color:#7f1d1d;margin:0;"><strong>Motivo:</strong> ${motivo}</p></div>` : ''}
    <p style="color:#4b5563;line-height:1.6;">Entre em contato com o suporte ou com a administração da plataforma para entender os próximos passos.</p>
    <p style="color:#6b7280;font-size:14px;">Endereço do estabelecimento: <a href="${loginUrl}" style="color:#d97706;">${loginUrl}</a></p>
    <div style="text-align:center;margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;">
      <p style="color:#9ca3af;font-size:12px;">Pub System · <a href="${frontendUrl}" style="color:#f59e0b;">pubsystem.com.br</a></p>
    </div>
  </div>
</body></html>`;

    const text = `Olá${params.nomeAdmin ? ` ${params.nomeAdmin}` : ''},\n\nO acesso ao estabelecimento "${params.nomeEstabelecimento}" foi suspenso no Pub System.${motivo ? `\n\nMotivo: ${motivo}` : ''}\n\nEntre em contato com o suporte ou com a administração da plataforma para entender os próximos passos.\n\nEndereço: ${loginUrl}\n\nEquipe Pub System`;

    return this.send({
      to: params.to,
      subject: `Seu estabelecimento foi suspenso no Pub System — ${params.nomeEstabelecimento}`,
      html,
      text,
    });
  }

  async sendTenantDeactivatedEmail(params: {
    to: string;
    nomeEstabelecimento: string;
    slug: string;
    nomeAdmin?: string;
    reason?: string;
    actorEmail?: string;
  }): Promise<SendEmailResult> {
    const frontendUrl = this.configService.get<string>('FRONTEND_URL', 'https://pubsystem.com.br');
    const motivo = params.reason?.trim();

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#f9fafb;">
  <div style="background:white;border-radius:12px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <h1 style="color:#f59e0b;margin:0 0 24px;text-align:center;">Pub System</h1>
    <h2 style="color:#dc2626;">Seu estabelecimento foi desativado</h2>
    <p style="color:#4b5563;line-height:1.6;">Olá${params.nomeAdmin ? ` <strong>${params.nomeAdmin}</strong>` : ''},</p>
    <p style="color:#4b5563;line-height:1.6;">O estabelecimento <strong>${params.nomeEstabelecimento}</strong> foi desativado no Pub System. O acesso pode ficar indisponível enquanto essa situação permanecer.</p>
    ${motivo ? `<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:16px;margin:20px 0;"><p style="color:#7c2d12;margin:0;"><strong>Motivo:</strong> ${motivo}</p></div>` : ''}
    <p style="color:#4b5563;line-height:1.6;">Se isso não era esperado, entre em contato com o suporte ou com a administração da plataforma.</p>
    <div style="text-align:center;margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;">
      <p style="color:#9ca3af;font-size:12px;">Pub System · <a href="${frontendUrl}" style="color:#f59e0b;">pubsystem.com.br</a></p>
    </div>
  </div>
</body></html>`;

    const text = `Olá${params.nomeAdmin ? ` ${params.nomeAdmin}` : ''},\n\nO estabelecimento "${params.nomeEstabelecimento}" foi desativado no Pub System. O acesso pode ficar indisponível enquanto essa situação permanecer.${motivo ? `\n\nMotivo: ${motivo}` : ''}\n\nSe isso não era esperado, entre em contato com o suporte ou com a administração da plataforma.\n\nEquipe Pub System`;

    return this.send({
      to: params.to,
      subject: `Seu estabelecimento foi desativado no Pub System — ${params.nomeEstabelecimento}`,
      html,
      text,
    });
  }

  async sendTenantScheduledDeletionEmail(params: {
    to: string;
    nomeEstabelecimento: string;
    slug: string;
    nomeAdmin?: string;
    reason?: string;
    scheduledDeletionAt: Date;
    actorEmail?: string;
  }): Promise<SendEmailResult> {
    const frontendUrl = this.configService.get<string>('FRONTEND_URL', 'https://pubsystem.com.br');
    const dataFormatada = params.scheduledDeletionAt.toLocaleDateString('pt-BR');
    const motivo = params.reason?.trim();

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#f9fafb;">
  <div style="background:white;border-radius:12px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <h1 style="color:#f59e0b;margin:0 0 24px;text-align:center;">Pub System</h1>
    <h2 style="color:#dc2626;">Seu estabelecimento foi agendado para exclusão</h2>
    <p style="color:#4b5563;line-height:1.6;">Olá${params.nomeAdmin ? ` <strong>${params.nomeAdmin}</strong>` : ''},</p>
    <p style="color:#4b5563;line-height:1.6;">A exclusão definitiva do estabelecimento <strong>${params.nomeEstabelecimento}</strong> foi agendada para <strong>${dataFormatada}</strong>.</p>
    <div style="background:#fef2f2;border:1px solid #fca5a5;border-radius:8px;padding:16px;margin:20px 0;">
      <p style="color:#7f1d1d;margin:0;">Após a exclusão definitiva, os dados operacionais podem não ser recuperáveis.</p>
    </div>
    ${motivo ? `<p style="color:#4b5563;line-height:1.6;"><strong>Motivo:</strong> ${motivo}</p>` : ''}
    <p style="color:#4b5563;line-height:1.6;">Se houver engano, entre em contato com urgência com o suporte ou com a administração da plataforma antes da data agendada.</p>
    <div style="text-align:center;margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;">
      <p style="color:#9ca3af;font-size:12px;">Pub System · <a href="${frontendUrl}" style="color:#f59e0b;">pubsystem.com.br</a></p>
    </div>
  </div>
</body></html>`;

    const text = `Olá${params.nomeAdmin ? ` ${params.nomeAdmin}` : ''},\n\nA exclusão definitiva do estabelecimento "${params.nomeEstabelecimento}" foi agendada para ${dataFormatada}. Após a exclusão definitiva, os dados operacionais podem não ser recuperáveis.${motivo ? `\n\nMotivo: ${motivo}` : ''}\n\nSe houver engano, entre em contato com urgência com o suporte ou com a administração da plataforma antes da data agendada.\n\nEquipe Pub System`;

    return this.send({
      to: params.to,
      subject: `Seu estabelecimento foi agendado para exclusão — ${params.nomeEstabelecimento}`,
      html,
      text,
    });
  }

  async sendSupportReplyEmail(params: {
    to: string;
    recipientName?: string;
    ticketTitle: string;
    eventType: 'reply' | 'resolved' | 'closed' | 'waiting_customer';
    frontendUrl?: string;
  }): Promise<SendEmailResult> {
    const base = params.frontendUrl ?? this.configService.get<string>('FRONTEND_URL', 'https://pubsystem.com.br');
    const supportUrl = `${base}/dashboard/suporte`;

    const messages: Record<typeof params.eventType, { subject: string; heading: string; body: string }> = {
      reply: {
        subject: `O suporte respondeu seu chamado — Pub System`,
        heading: `Você tem uma nova resposta`,
        body: `O suporte respondeu ao seu chamado <strong>${params.ticketTitle}</strong>. Acesse o painel para ver a resposta e continuar o atendimento.`,
      },
      resolved: {
        subject: `Chamado resolvido — Pub System`,
        heading: `Seu chamado foi resolvido`,
        body: `Seu chamado <strong>${params.ticketTitle}</strong> foi marcado como resolvido pelo suporte. Se o problema persistir, abra um novo chamado.`,
      },
      closed: {
        subject: `Chamado encerrado — Pub System`,
        heading: `Seu chamado foi encerrado`,
        body: `Seu chamado <strong>${params.ticketTitle}</strong> foi encerrado. Você pode consultar o histórico completo no painel de suporte.`,
      },
      waiting_customer: {
        subject: `Aguardando sua resposta — Pub System`,
        heading: `O suporte aguarda sua resposta`,
        body: `O suporte está aguardando mais informações sobre o chamado <strong>${params.ticketTitle}</strong>. Acesse o painel para responder.`,
      },
    };

    const { subject, heading, body } = messages[params.eventType];
    const saudacao = params.recipientName ? `Olá, ${params.recipientName}!` : 'Olá!';

    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#f9fafb;">
  <div style="background:white;border-radius:12px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,0.1);">
    <div style="text-align:center;margin-bottom:24px;">
      <h1 style="color:#f59e0b;margin:0;">🍺 Pub System</h1>
    </div>
    <h2 style="color:#1f2937;">${heading}</h2>
    <p style="color:#4b5563;line-height:1.6;">${saudacao}</p>
    <p style="color:#4b5563;line-height:1.6;">${body}</p>
    <div style="text-align:center;margin:24px 0;">
      <a href="${supportUrl}" style="display:inline-block;background:#3b82f6;color:white;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:16px;">
        Ver Chamado
      </a>
    </div>
    <div style="text-align:center;margin-top:24px;padding-top:16px;border-top:1px solid #e5e7eb;">
      <p style="color:#9ca3af;font-size:12px;">Pub System · <a href="${base}" style="color:#f59e0b;">pubsystem.com.br</a></p>
    </div>
  </div>
</body></html>`;

    const text = `${saudacao}\n\n${body.replace(/<[^>]+>/g, '')}\n\nAcesse: ${supportUrl}\n\nEquipe Pub System`;

    return this.send({ to: params.to, subject, html, text });
  }

  isEnabled(): boolean {
    return this.enabled && !!this.transporter;
  }
}
