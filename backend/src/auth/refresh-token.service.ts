import {
  Injectable,
  UnauthorizedException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository, LessThan, MoreThan, IsNull } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { RefreshToken } from './entities/refresh-token.entity';
import { Funcionario } from '../modulos/funcionario/entities/funcionario.entity';
import { normalizeCargo } from '../modulos/funcionario/enums/cargo.enum';
import { SocketSessionRegistry } from './socket-session-registry';
import * as crypto from 'crypto';

/**
 * RefreshTokenService - Gerenciamento de tokens de renovação
 * 
 * Multi-tenancy: Cada refresh token é vinculado a um tenant específico.
 * Na renovação, o tenantId do token deve corresponder ao tenant da requisição.
 */
@Injectable()
export class RefreshTokenService {
  private readonly logger = new Logger(RefreshTokenService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly socketSessionRegistry: SocketSessionRegistry,
  ) {}

  /**
   * Gera um novo refresh token
   * @param funcionario - Funcionário autenticado
   * @param ipAddress - IP da requisição
   * @param userAgent - User agent do navegador
   * @param tenantId - ID do tenant (bar) para isolamento
   */
  async generateRefreshToken(
    funcionario: Funcionario,
    ipAddress: string,
    userAgent?: string,
    tenantId?: string,
  ): Promise<RefreshToken> {
    const refreshToken = await this.dataSource.transaction((manager) =>
      this.persistRefreshTokenInTransaction(
        manager,
        funcionario,
        ipAddress,
        userAgent,
        tenantId,
      ),
    );

    this.logger.log(
      `🔑 Refresh token gerado para usuário ${funcionario.email}${tenantId ? ` [tenant: ${tenantId}]` : ''}`,
    );

    return refreshToken;
  }

  /**
   * Persists a login session and signs its access token before releasing the
   * per-user transaction lock, so logout-all cannot land between those steps.
   */
  async generateLoginSession(
    funcionario: Funcionario,
    ipAddress: string,
    userAgent: string | undefined,
    tenantId: string | null | undefined,
    signAccessToken: (refreshToken: RefreshToken) => string,
  ): Promise<{ refreshToken: RefreshToken; accessToken: string }> {
    const session = await this.dataSource.transaction(async (manager) => {
      const refreshToken = await this.persistRefreshTokenInTransaction(
        manager,
        funcionario,
        ipAddress,
        userAgent,
        tenantId,
      );
      return { refreshToken, accessToken: signAccessToken(refreshToken) };
    });

    this.logger.log(
      `🔑 Refresh token gerado para usuário ${funcionario.email}${tenantId ? ` [tenant: ${tenantId}]` : ''}`,
    );

    return session;
  }

  /**
   * Valida e retorna um refresh token
   * @param token - Token string
   * @param tenantId - ID do tenant para validação de isolamento (opcional)
   */
  async validateRefreshToken(token: string, tenantId?: string): Promise<RefreshToken> {
    const expectedTenantId = tenantId ?? null;
    const refreshToken = await this.dataSource.transaction(async (manager) => {
      await this.setTenantLocalContext(manager, expectedTenantId);
      return manager.getRepository(RefreshToken).findOne({
        where: {
          token,
          tenantId: expectedTenantId === null ? IsNull() : expectedTenantId,
        },
        relations: ['funcionario'],
      });
    });

    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token inválido');
    }

    if (!refreshToken.isActive) {
      throw new UnauthorizedException('Refresh token expirado ou revogado');
    }

    return refreshToken;
  }

  /**
   * Renova o access token usando refresh token
   * @param token - Refresh token string
   * @param ipAddress - IP da requisição
   * @param tenantId - ID do tenant para validação de isolamento
   */
  async refreshAccessToken(
    token: string,
    ipAddress: string,
    tenantId?: string,
  ): Promise<{ access_token: string; refresh_token?: string; tenant_id?: string }> {
    const refreshToken = await this.validateRefreshToken(token, tenantId);

    const rotateRefreshToken = this.configService.get(
      'ROTATE_REFRESH_TOKEN',
      'true',
    );

    const activeSessionId = refreshToken.id;

    if (rotateRefreshToken === 'true') {
      const rotation = await this.dataSource.transaction(async (manager) => {
        await this.setTenantLocalContext(manager, refreshToken.tenantId);
        await this.lockRefreshSessions(manager, refreshToken.funcionario.id);
        const repository = manager.getRepository(RefreshToken);
        const newRefreshToken = this.createRefreshTokenEntity(
          repository,
          refreshToken.funcionario,
          ipAddress,
          refreshToken.userAgent,
          refreshToken.tenantId,
        );
        const persistedNewRefreshToken = await repository.save(newRefreshToken);

        // Create and sign the replacement inside the transaction. The final
        // conditional update consumes the old row only once; a losing
        // concurrent rotation throws and rolls its replacement back.
        const accessToken = this.jwtService.sign(
          {
            sub: refreshToken.funcionario.id,
            email: refreshToken.funcionario.email,
            cargo: normalizeCargo(refreshToken.funcionario.cargo),
            tenantId: refreshToken.tenantId,
            sid: persistedNewRefreshToken.id,
          },
          { expiresIn: '1h' },
        );

        const revokedAt = new Date();
        const revokeResult = await repository.update(
          {
            id: refreshToken.id,
            token,
            funcionario: { id: refreshToken.funcionario.id },
            revoked: false,
            expiresAt: MoreThan(revokedAt),
            tenantId: refreshToken.tenantId ?? IsNull(),
          },
          {
            revoked: true,
            revokedAt,
            revokedByIp: ipAddress,
            replacedByToken: persistedNewRefreshToken.id,
          },
        );
        if (revokeResult.affected !== 1) {
          throw new UnauthorizedException('Refresh token expirado, revogado ou já utilizado');
        }

        return { revokedAt, newRefreshToken: persistedNewRefreshToken, accessToken };
      });

      refreshToken.revoked = true;
      refreshToken.revokedAt = rotation.revokedAt;
      refreshToken.revokedByIp = ipAddress;
      refreshToken.replacedByToken = rotation.newRefreshToken.id;
      const accessToken = rotation.accessToken;
      this.socketSessionRegistry.disconnectSession(refreshToken.id);

      this.logger.log(
        `🔄 Access token renovado e refresh token rotacionado para ${refreshToken.funcionario.email}` +
        `${refreshToken.tenantId ? ` [tenant: ${refreshToken.tenantId}]` : ''}`,
      );

      return {
        access_token: accessToken,
        refresh_token: rotation.newRefreshToken.token,
        tenant_id: refreshToken.tenantId,
      };
    }

    const accessToken = await this.dataSource.transaction(async (manager) => {
      await this.setTenantLocalContext(manager, refreshToken.tenantId);
      await this.lockRefreshSessions(manager, refreshToken.funcionario.id);
      const repository = manager.getRepository(RefreshToken);
      const currentSession = await repository.findOne({
        where: {
          id: activeSessionId,
          token,
          funcionario: { id: refreshToken.funcionario.id },
          tenantId: refreshToken.tenantId ?? IsNull(),
          revoked: false,
          expiresAt: MoreThan(new Date()),
        },
        relations: ['funcionario'],
      });

      if (!currentSession) {
        throw new UnauthorizedException('Refresh token expirado, revogado ou já utilizado');
      }

      const payload = {
        sub: currentSession.funcionario.id,
        email: currentSession.funcionario.email,
        cargo: normalizeCargo(currentSession.funcionario.cargo),
        tenantId: currentSession.tenantId,
      };

      return this.jwtService.sign(
        { ...payload, sid: currentSession.id },
        { expiresIn: '1h' },
      );
    });

    this.logger.log(
      `🔄 Access token renovado para ${refreshToken.funcionario.email}` +
      `${refreshToken.tenantId ? ` [tenant: ${refreshToken.tenantId}]` : ''}`,
    );

    return { access_token: accessToken, tenant_id: refreshToken.tenantId };
  }

  /**
   * Checks that a signed access token still belongs to an active refresh session.
   * The access-token sid is the primary key of the persisted refresh-token row.
   */
  async isActiveAccessSession(
    sessionId: string,
    funcionarioId: string,
    tenantId: string | null,
  ): Promise<boolean> {
    if (!sessionId || !funcionarioId || tenantId === undefined) return false;

    return this.dataSource.transaction(async (manager) => {
      await this.setTenantLocalContext(manager, tenantId);
      const activeSession = await manager.getRepository(RefreshToken).findOne({
        where: {
          id: sessionId,
          funcionario: { id: funcionarioId },
          tenantId: tenantId === null ? IsNull() : tenantId,
          revoked: false,
          expiresAt: MoreThan(new Date()),
        },
        select: { id: true },
      });
      return Boolean(activeSession);
    });
  }

  /**
   * Revoga um refresh token
   */
  async revokeToken(
    refreshToken: RefreshToken,
    ipAddress: string,
    reason?: string,
  ): Promise<void> {
    const funcionarioId = refreshToken.funcionario?.id;
    if (!funcionarioId) throw new NotFoundException('Sessão sem funcionário associado');

    const revokedSessionIds = await this.dataSource.transaction(async (manager) => {
      const tenantScope = refreshToken.tenantId ?? IsNull();
      await this.setTenantLocalContext(manager, refreshToken.tenantId ?? null);
      await this.lockRefreshSessions(manager, funcionarioId);
      const repository = manager.getRepository(RefreshToken);
      let current = await repository.findOne({
        where: {
          id: refreshToken.id,
          funcionario: { id: funcionarioId },
          tenantId: tenantScope,
        },
        relations: ['funcionario'],
      });
      if (!current) throw new NotFoundException('Sessão não encontrada');

      const sessionIds: string[] = [];
      const visited = new Set<string>();
      while (current && !visited.has(current.id)) {
        visited.add(current.id);
        sessionIds.push(current.id);
        if (!current.replacedByToken) break;
        current = await repository.findOne({
          where: {
            id: current.replacedByToken,
            funcionario: { id: funcionarioId },
            tenantId: tenantScope,
          },
          relations: ['funcionario'],
        });
      }

      const revokedAt = new Date();
      const changedIds: string[] = [];
      for (const sessionId of sessionIds) {
        const result = await repository.update(
          {
            id: sessionId,
            funcionario: { id: funcionarioId },
            tenantId: tenantScope,
            revoked: false,
          },
          { revoked: true, revokedAt, revokedByIp: ipAddress },
        );
        if (result.affected === 1) changedIds.push(sessionId);
      }
      return changedIds;
    });

    for (const sessionId of revokedSessionIds) {
      this.socketSessionRegistry.disconnectSession(sessionId);
    }

    this.logger.log(
      `🗑️ Refresh token revogado para ${refreshToken.funcionario.email}. Motivo: ${reason || 'Não especificado'}`,
    );
  }

  /**
   * Revoga um refresh token por token string
   */
  async revokeTokenByString(
    token: string,
    ipAddress: string,
    funcionarioId: string,
    tenantId: string | null,
    reason?: string,
  ): Promise<void> {
    if (typeof token !== 'string' || !token.trim() || !funcionarioId) {
      throw new UnauthorizedException('Escopo de sessão inválido');
    }
    const tenantScope = tenantId === null ? IsNull() : tenantId;
    const refreshToken = await this.dataSource.transaction(async (manager) => {
      await this.setTenantLocalContext(manager, tenantId);
      return manager.getRepository(RefreshToken).findOne({
        where: { token, funcionario: { id: funcionarioId }, tenantId: tenantScope },
        relations: ['funcionario'],
      });
    });

    if (!refreshToken) {
      throw new NotFoundException('Refresh token não encontrado');
    }

    await this.revokeToken(refreshToken, ipAddress, reason);
  }

  /**
   * Revoga todos os refresh tokens de um usuário
   */
  async revokeAllUserTokens(
    funcionarioId: string,
    tenantId: string | null,
    ipAddress: string,
  ): Promise<void> {
    const revokedSessionIds = await this.dataSource.transaction(async (manager) => {
      await this.setTenantLocalContext(manager, tenantId);
      await this.lockRefreshSessions(manager, funcionarioId);
      const repository = manager.getRepository(RefreshToken);
      const tenantScope = tenantId === null ? IsNull() : tenantId;
      const activeSessions = await repository.find({
        where: {
          funcionario: { id: funcionarioId },
          tenantId: tenantScope,
          revoked: false,
        },
        select: { id: true },
      });

      const revokedAt = new Date();
      const changedIds: string[] = [];
      for (const session of activeSessions) {
        const result = await repository.update(
          {
            id: session.id,
            funcionario: { id: funcionarioId },
            tenantId: tenantScope,
            revoked: false,
          },
          { revoked: true, revokedAt, revokedByIp: ipAddress },
        );
        if (result.affected === 1) changedIds.push(session.id);
      }
      return changedIds;
    });

    for (const sessionId of revokedSessionIds) {
      this.socketSessionRegistry.disconnectSession(sessionId);
    }

    this.logger.log(
      `🗑️ Todos os refresh tokens revogados para usuário ${funcionarioId}. Total: ${revokedSessionIds.length}`,
    );
  }

  /**
   * Remove refresh tokens expirados (executar periodicamente)
   */
  async cleanupExpiredTokens(): Promise<number> {
    const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const count = await this.dataSource.transaction(async (manager) => {
      await this.setTenantLocalContext(manager, null);
      const repository = manager.getRepository(RefreshToken);
      const expiredResult = await repository.delete({ expiresAt: LessThan(new Date()) });
      const revokedResult = await repository.delete({ revoked: true, revokedAt: LessThan(cutoff24h) });
      return (expiredResult.affected || 0) + (revokedResult.affected || 0);
    });

    if (count > 0) {
      this.logger.log(`🧹 ${count} refresh tokens removidos (expirados ou revogados >24h)`);
    }

    return count;
  }

  /**
   * Lista sessões ativas de um usuário
   */
  async getUserActiveSessions(
    funcionarioId: string,
    tenantId: string | null,
  ): Promise<RefreshToken[]> {
    return this.dataSource.transaction(async (manager) => {
      await this.setTenantLocalContext(manager, tenantId);
      return manager.getRepository(RefreshToken).find({
        where: {
          funcionario: { id: funcionarioId },
          tenantId: tenantId === null ? IsNull() : tenantId,
          revoked: false,
          expiresAt: MoreThan(new Date()),
        },
        order: {
          createdAt: 'DESC',
        },
      });
    });
  }

  /**
   * Revoga uma sessão específica por ID
   */
  async revokeSessionById(
    sessionId: string,
    funcionarioId: string,
    tenantId: string | null,
    ipAddress: string,
  ): Promise<void> {
    const session = await this.dataSource.transaction(async (manager) => {
      await this.setTenantLocalContext(manager, tenantId);
      return manager.getRepository(RefreshToken).findOne({
        where: {
          id: sessionId,
          funcionario: { id: funcionarioId },
          tenantId: tenantId === null ? IsNull() : tenantId,
        },
        relations: ['funcionario'],
      });
    });

    if (!session) {
      throw new NotFoundException('Sessão não encontrada');
    }

    await this.revokeToken(session, ipAddress, 'Revogado pelo usuário');
  }

  private createRefreshTokenEntity(
    repository: Repository<RefreshToken>,
    funcionario: Funcionario,
    ipAddress: string,
    userAgent: string | undefined,
    tenantId?: string,
  ): RefreshToken {
    const token = crypto.randomBytes(64).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    return repository.create({
      token,
      funcionario,
      ipAddress,
      userAgent,
      expiresAt,
      tenantId,
    });
  }

  private async persistRefreshTokenInTransaction(
    manager: EntityManager,
    funcionario: Funcionario,
    ipAddress: string,
    userAgent: string | undefined,
    tenantId: string | null | undefined,
  ): Promise<RefreshToken> {
    await this.setTenantLocalContext(manager, tenantId ?? null);
    await this.lockRefreshSessions(manager, funcionario.id);
    const repository = manager.getRepository(RefreshToken);
    return repository.save(
      this.createRefreshTokenEntity(
        repository,
        funcionario,
        ipAddress,
        userAgent,
        tenantId,
      ),
    );
  }

  /**
   * Serializes refresh-session creation, rotation and revocation for one user.
   * The transaction advisory lock works across app processes without adding
   * schema state or depending on tenant RLS visibility of the user row.
   */
  private async lockRefreshSessions(
    manager: EntityManager,
    funcionarioId: string,
  ): Promise<void> {
    await manager.query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [`pubsystem:auth-refresh-session:${funcionarioId}`],
    );
  }

  private async setTenantLocalContext(
    manager: EntityManager,
    tenantId: string | null,
  ): Promise<void> {
    await manager.query(
      "SELECT set_config('app.current_tenant_id', $1, true)",
      [tenantId ?? ''],
    );
  }
}
