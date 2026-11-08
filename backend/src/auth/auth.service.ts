import { Injectable, Logger, UnauthorizedException, Optional } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { FuncionarioService } from 'src/modulos/funcionario/funcionario.service';
import { RefreshTokenService } from './refresh-token.service';
import { AuditService } from '../modulos/audit/audit.service';
import { AuditAction } from '../modulos/audit/entities/audit-log.entity';
import { TenantResolverService } from '../common/tenant/tenant-resolver.service';
import { TenantContextService } from '../common/tenant/tenant-context.service';
import { normalizeCargo } from '../modulos/funcionario/enums/cargo.enum';
import { FuncionarioStatus } from '../modulos/funcionario/enums/funcionario-status.enum';
import { FuncionariosGateway } from '../modulos/funcionario/funcionarios.gateway';
import * as bcrypt from 'bcrypt';
import { maskEmail } from '../common/onboarding/onboarding-events';
import { isUUID } from 'class-validator';

/**
 * AuthService - Serviço de autenticação com isolamento multi-tenant forte
 * 
 * O tenant é resolvido OBRIGATORIAMENTE pelo subdomain/header ANTES do login.
 * A query de busca do usuário usa email + tenant_id (nunca apenas email).
 * O JWT contém tenantId obrigatório (sem fallbacks ou ambiguidades).
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private funcionarioService: FuncionarioService,
    private jwtService: JwtService,
    private refreshTokenService: RefreshTokenService,
    private auditService: AuditService,
    private tenantResolver: TenantResolverService,
    @Optional() private tenantContext: TenantContextService,
    @Optional() private funcionariosGateway?: FuncionariosGateway,
  ) {}

  /**
   * Resolve o tenantId a partir do hostname (subdomain), header x-tenant-id ou x-tenant-slug.
   * OBRIGATÓRIO - falha se não conseguir resolver.
   */
  async resolveTenantFromRequest(host?: string, headerTenantId?: string, headerTenantSlug?: string): Promise<string> {
    const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

    // 1. Tentar header x-tenant-id (UUID direto ou slug)
    if (headerTenantId) {
      const tenant = isUuid(headerTenantId)
        ? await this.tenantResolver.resolveById(headerTenantId)
        : await this.tenantResolver.resolveBySlug(headerTenantId);
      if (tenant) return tenant.id;
    }

    // 2. Tentar header x-tenant-slug (slug enviado pelo frontend)
    if (headerTenantSlug) {
      const tenant = await this.tenantResolver.resolveBySlug(headerTenantSlug);
      if (tenant) return tenant.id;
    }

    // 3. Tentar subdomain do hostname
    if (host) {
      const slug = this.tenantResolver.extractSlugFromHostname(host);
      if (slug) {
        const tenant = await this.tenantResolver.resolveBySlug(slug);
        if (tenant) return tenant.id;
      }
    }

    throw new UnauthorizedException(
      'Não foi possível identificar o estabelecimento. Acesse pelo endereço correto.',
    );
  }

  /**
   * Tenta resolver tenant, retorna null se não encontrar (para super admin)
   */
  async resolveTenantFromRequestOptional(host?: string, headerTenantId?: string, headerTenantSlug?: string): Promise<string | null> {
    try {
      return await this.resolveTenantFromRequest(host, headerTenantId, headerTenantSlug);
    } catch {
      return null;
    }
  }

  /**
   * Valida super admin (sem tenant). Busca por email com tenantId IS NULL.
   */
  async validateSuperAdmin(email: string, pass: string, ipAddress?: string): Promise<any> {
    const user = await this.funcionarioService.findSuperAdminByEmail(email);
    if (user && (await bcrypt.compare(pass, user.senha))) {
      const { senha, ...result } = user;
      this.logger.log(`Autenticação SUPER_ADMIN bem-sucedida: ${maskEmail(email)}`);
      return result;
    }
    this.logger.warn(`Falha na autenticação SUPER_ADMIN: ${maskEmail(email)}`);
    return null;
  }

  /**
   * Seta o tenant resolvido no contexto da requisição
   */
  setTenantInContext(tenantId: string, nome?: string): void {
    try {
      if (this.tenantContext && !this.tenantContext.hasTenant()) {
        this.tenantContext.setTenantId(tenantId, nome || 'Login');
      }
    } catch {
      // Ignorar se já estiver setado
    }
  }

  /**
   * Valida credenciais do usuário DENTRO do tenant específico.
   * Busca por email + tenant_id (nunca apenas email).
   */
  async validateUser(
    email: string,
    pass: string,
    tenantId: string,
    ipAddress?: string,
  ): Promise<any> {
    const user = await this.funcionarioService.findByEmailAndTenant(email, tenantId);
    if (user && (await bcrypt.compare(pass, user.senha))) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { senha, ...result } = user;
      this.logger.log(`Autenticação bem-sucedida: ${maskEmail(email)} (${user.cargo}) [tenant: ${tenantId}]`);
      return result;
    }
    this.logger.warn(
      `Falha na autenticação: ${maskEmail(email)} [tenant: ${tenantId}] - Credenciais inválidas`,
    );

    // Registrar tentativa de login falhada
    if (ipAddress) {
      await this.auditService.log({
        funcionarioEmail: email,
        action: AuditAction.LOGIN_FAILED,
        entityName: 'Auth',
        ipAddress,
        tenantId,
        description: `Tentativa de login falhada para ${maskEmail(email)} [tenant: ${tenantId}]`,
      });
    }

    return null;
  }

  /**
   * Detecta o tipo de terminal a partir do User-Agent
   */
  private detectarTerminal(userAgent?: string): string {
    if (!userAgent) return 'WEB';
    
    const ua = userAgent.toLowerCase();
    if (ua.includes('mobile') || ua.includes('android') || ua.includes('iphone')) {
      return 'MOBILE';
    }
    if (ua.includes('tablet') || ua.includes('ipad')) {
      return 'TABLET';
    }
    return 'WEB';
  }

  /**
   * Gera JWT e refresh token para o usuário autenticado.
   * tenantId é OBRIGATÓRIO para tenants normais, null para SUPER_ADMIN (escopo plataforma).
   * 
   * I2: Auto-ativação do funcionário no login — atualiza status, terminal online,
   * e emite evento WebSocket para gestores.
   */
  async login(user: any, tenantId: string | null, ipAddress: string, userAgent?: string) {
    const cargoNormalizado = normalizeCargo(user.cargo);
    
    // I2: Auto-ativação — atualiza status do funcionário se necessário
    const terminal = this.detectarTerminal(userAgent);
    let funcionarioAtualizado = user;
    
    if (tenantId && user.id) {
      try {
        const precisaAtivacao = user.status === FuncionarioStatus.PENDENTE || user.status === FuncionarioStatus.INATIVO;
        
        if (precisaAtivacao || !user.terminalOnline || user.ultimoTerminal !== terminal) {
          funcionarioAtualizado = await this.funcionarioService.atualizarStatusLogin(
            user.id,
            {
              status: FuncionarioStatus.ATIVO,
              terminalOnline: true,
              ultimoLoginAt: new Date(),
              ultimoTerminal: terminal,
            }
          );
          
          this.logger.log(
            `✅ Funcionário ${user.nome} ativado automaticamente no login | Terminal: ${terminal} [tenant: ${tenantId}]`
          );
        }
        
        // I2: Emitir evento WebSocket para gestores (apenas para cargos operacionais)
        if (this.funcionariosGateway && tenantId) {
          this.funcionariosGateway.emitFuncionarioOnline(
            {
              funcionarioId: user.id,
              nome: user.nome,
              cargo: cargoNormalizado,
              terminal,
              timestamp: new Date(),
            },
            tenantId
          );
          
          // Registrar no gateway que funcionário está online (para tracking)
          this.funcionariosGateway.registrarFuncionarioOnline(user.id);
        }
      } catch (error) {
        // Não bloqueia o login se a atualização falhar, apenas loga
        this.logger.warn(
          `⚠️ Falha ao atualizar status do funcionário no login: ${error.message}`
        );
      }
    }
    
    const payload = {
      id: user.id,
      sub: user.id,
      email: user.email,
      nome: user.nome,
      cargo: cargoNormalizado,
      role: cargoNormalizado,
      ambienteId: user.ambienteId,
      tenantId: tenantId || null,
    };

    const accessToken = this.jwtService.sign(payload, {
      expiresIn: '1h',
    });

    const refreshToken = await this.refreshTokenService.generateRefreshToken(
      user,
      ipAddress,
      userAgent,
      tenantId,
    );

    this.logger.log(
      `🔑 Tokens gerados: ${maskEmail(user.email)} (ID: ${user.id}) [tenant: ${tenantId}]`,
    );

    // Registrar login bem-sucedido
    await this.auditService.log({
      funcionario: user,
      funcionarioEmail: user.email,
      action: AuditAction.LOGIN,
      entityName: 'Auth',
      ipAddress,
      userAgent,
      tenantId,
      description: `Login bem-sucedido [tenant: ${tenantId}] | Terminal: ${terminal}`,
    });

    return {
      access_token: accessToken,
      refresh_token: refreshToken.token,
      expires_in: 3600,
      tenant_id: tenantId,
      user: {
        id: user.id,
        nome: user.nome,
        email: user.email,
        cargo: cargoNormalizado,
        terminalOnline: funcionarioAtualizado?.terminalOnline ?? true,
        ultimoTerminal: funcionarioAtualizado?.ultimoTerminal ?? terminal,
      },
    };
  }

  async logout(refreshToken: string, ipAddress: string, user: any): Promise<void> {
    const funcionarioId = user?.sub;
    if (
      typeof funcionarioId !== 'string' ||
      !isUUID(funcionarioId, 'all') ||
      (user.id !== undefined && user.id !== funcionarioId)
    ) {
      throw new UnauthorizedException('Identidade do usuário inválida');
    }

    if (typeof refreshToken === 'string' && refreshToken.trim().length > 0) {
      await this.refreshTokenService.revokeTokenByString(
        refreshToken,
        funcionarioId,
        ipAddress,
        'Logout',
      );
    }
    
    // Registrar logout
    if (user) {
      await this.auditService.log({
        funcionario: user,
        funcionarioEmail: user.email,
        action: AuditAction.LOGOUT,
        entityName: 'Auth',
        ipAddress,
        description: `Logout realizado`,
      });
    }
    
    this.logger.log(`🚪 Logout realizado`);
  }

  async logoutAll(funcionarioId: string, ipAddress: string): Promise<void> {
    await this.refreshTokenService.revokeAllUserTokens(funcionarioId, ipAddress);
    this.logger.log(`🚪 Logout de todas as sessões realizado`);
  }
}
