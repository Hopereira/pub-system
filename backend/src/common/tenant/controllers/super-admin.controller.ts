import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Param,
  Body,
  Req,
  UseGuards,
  ForbiddenException,
} from '@nestjs/common';
import { Request } from 'express';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { SuperAdminGuard } from '../../guards/super-admin.guard';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { SuperAdminService, TenantHealth, BackupStatus, DashboardSummary } from '../services/super-admin.service';
import { TenantProvisioningService, CreateTenantDto } from '../services/tenant-provisioning.service';
import { TenantDeletionService } from '../services/tenant-deletion.service';
import { PasswordResetService } from '../../../auth/password-reset.service';
import { EmailService } from '../../../common/email/email.service';
import { PasswordResetType } from '../../../auth/entities/password-reset.entity';
import { SkipThrottle } from '@nestjs/throttler';
import { SkipTenantGuard } from '../guards/tenant.guard';
import { SkipRateLimit } from '../guards/tenant-rate-limit.guard';
import { validateReason } from '../dto/super-admin-critical-actions.dto';
import { AuditService } from '../../../modulos/audit/audit.service';
import { AuditAction } from '../../../modulos/audit/entities/audit-log.entity';

/**
 * SuperAdminController - Endpoints para gestão da plataforma
 * 
 * Todos os endpoints requerem:
 * 1. Autenticação JWT
 * 2. Cargo SUPER_ADMIN
 * 
 * Os endpoints ignoram o filtro de tenant (SkipTenantGuard)
 */
@ApiTags('Super Admin')
@ApiBearerAuth()
@Controller('super-admin')
@UseGuards(JwtAuthGuard, SuperAdminGuard)
@SkipTenantGuard()
@SkipRateLimit()
@SkipThrottle()
export class SuperAdminController {
  constructor(
    private readonly superAdminService: SuperAdminService,
    private readonly provisioningService: TenantProvisioningService,
    private readonly passwordResetService: PasswordResetService,
    private readonly emailService: EmailService,
    private readonly auditService: AuditService,
    private readonly tenantDeletionService: TenantDeletionService,
  ) {}

  private getActor(user: any, req: Request) {
    return {
      id: user.id ?? user.sub ?? '',
      email: user.email ?? '',
      ip: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.socket?.remoteAddress ?? '',
      userAgent: req.headers['user-agent'] ?? '',
    };
  }

  /**
   * Verifica se o usuário é SUPER_ADMIN
   */
  private checkSuperAdmin(user: any): void {
    if (user.cargo !== 'SUPER_ADMIN') {
      throw new ForbiddenException(
        'Acesso negado. Apenas SUPER_ADMIN pode acessar este recurso.',
      );
    }
  }

  /**
   * Métricas globais da plataforma
   */
  @Get('metrics')
  @ApiOperation({ summary: 'Obtém métricas globais da plataforma' })
  @ApiResponse({ status: 200, description: 'Métricas retornadas com sucesso' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async getMetrics(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.superAdminService.getPlatformMetrics();
  }

  /**
   * Lista todos os tenants
   */
  @Get('tenants')
  @ApiOperation({ summary: 'Lista todos os tenants da plataforma' })
  @ApiResponse({ status: 200, description: 'Lista de tenants' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async listTenants(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.superAdminService.listTenants();
  }

  /**
   * Detalhes de um tenant específico
   */
  @Get('tenants/:id')
  @ApiOperation({ summary: 'Obtém detalhes de um tenant' })
  @ApiResponse({ status: 200, description: 'Detalhes do tenant' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async getTenantDetails(@CurrentUser() user: any, @Param('id') id: string) {
    this.checkSuperAdmin(user);
    return this.superAdminService.getTenantDetails(id);
  }

  /**
   * Cria um novo tenant (provisioning)
   */
  @Post('tenants')
  @ApiOperation({ summary: 'Cria um novo tenant' })
  @ApiResponse({ status: 201, description: 'Tenant criado com sucesso' })
  @ApiResponse({ status: 400, description: 'Dados inválidos' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 409, description: 'Slug já em uso' })
  async createTenant(@CurrentUser() user: any, @Body() dto: CreateTenantDto) {
    this.checkSuperAdmin(user);
    return this.provisioningService.provisionTenant(dto);
  }

  /**
   * Suspende um tenant
   */
  @Post('tenants/:id/suspend')
  @ApiOperation({ summary: 'Suspende um tenant' })
  @ApiResponse({ status: 200, description: 'Tenant suspenso' })
  @ApiResponse({ status: 400, description: 'Motivo obrigatório' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async suspendTenant(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.suspendTenant(id, validReason, this.getActor(user, req));
  }

  /**
   * Reativa um tenant suspenso
   */
  @Post('tenants/:id/reactivate')
  @ApiOperation({ summary: 'Reativa um tenant suspenso' })
  @ApiResponse({ status: 200, description: 'Tenant reativado' })
  @ApiResponse({ status: 400, description: 'Motivo obrigatório' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async reactivateTenant(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.reactivateTenant(id, validReason, this.getActor(user, req));
  }

  /**
   * Altera o plano de um tenant
   */
  @Patch('tenants/:id/plan')
  @ApiOperation({ summary: 'Altera o plano de um tenant' })
  @ApiResponse({ status: 200, description: 'Plano alterado' })
  @ApiResponse({ status: 400, description: 'Motivo obrigatório' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async changePlan(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('plano') plano: string,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.changeTenantPlan(id, plano, validReason, this.getActor(user, req));
  }

  /**
   * Verifica disponibilidade de slug
   */
  @Get('slugs/:slug/available')
  @ApiOperation({ summary: 'Verifica se um slug está disponível' })
  @ApiResponse({ status: 200, description: 'Disponibilidade verificada' })
  async checkSlugAvailability(@CurrentUser() user: any, @Param('slug') slug: string) {
    this.checkSuperAdmin(user);
    const available = await this.provisioningService.isSlugAvailable(slug);
    const suggestions = available ? [] : await this.provisioningService.suggestSlugs(slug);
    return { slug, available, suggestions };
  }

  /**
   * Atualiza dados de um tenant
   */
  @Put('tenants/:id')
  @ApiOperation({ summary: 'Atualiza dados de um tenant' })
  @ApiResponse({ status: 200, description: 'Tenant atualizado' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async updateTenant(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() data: { nome?: string; cnpj?: string; config?: any; reason?: string },
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const { reason, ...tenantData } = data;
    return this.superAdminService.updateTenant(id, tenantData, reason, this.getActor(user, req));
  }

  /**
   * Reseta a senha do admin de um tenant
   */
  @Post('tenants/:id/reset-admin-password')
  @ApiOperation({ summary: 'Reseta a senha do admin de um tenant' })
  @ApiResponse({ status: 200, description: 'Senha resetada' })
  @ApiResponse({ status: 400, description: 'Motivo obrigatório' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant ou admin não encontrado' })
  async resetAdminPassword(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('novaSenha') novaSenha: string,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.resetAdminPassword(id, novaSenha, validReason, this.getActor(user, req));
  }

  /**
   * Lista funcionários de um tenant
   */
  @Get('tenants/:id/funcionarios')
  @ApiOperation({ summary: 'Lista funcionários de um tenant' })
  @ApiResponse({ status: 200, description: 'Lista de funcionários' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async listTenantFuncionarios(@CurrentUser() user: any, @Param('id') id: string) {
    this.checkSuperAdmin(user);
    return this.superAdminService.listTenantFuncionarios(id);
  }

  /**
   * Deleta um tenant (soft delete - muda status para INATIVO)
   */
  @Delete('tenants/:id')
  @ApiOperation({ summary: 'Deleta um tenant (soft delete)' })
  @ApiResponse({ status: 200, description: 'Tenant deletado' })
  @ApiResponse({ status: 400, description: 'Motivo obrigatório' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async deleteTenant(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.deleteTenant(id, validReason, this.getActor(user, req));
  }

  /**
   * Reenvia email de boas-vindas para o admin de um tenant
   */
  @Post('tenants/:id/resend-welcome-email')
  @ApiOperation({ summary: 'Reenvia email de boas-vindas' })
  @ApiResponse({ status: 200, description: 'Email reenviado' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async resendWelcomeEmail(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('reason') reason?: string,
    @Req() req?: Request,
  ) {
    this.checkSuperAdmin(user);
    const details = await this.superAdminService.getTenantDetails(id);
    if (!details.admin) {
      return { success: false, error: 'Admin não encontrado para este tenant' };
    }
    const result = await this.emailService.sendWelcomeEmail({
      to: details.admin.email,
      nomeEstabelecimento: details.nome,
      slug: details.slug,
      nomeAdmin: details.admin.nome,
    });
    await this.auditService.log({
      action: AuditAction.WELCOME_EMAIL_RESENT,
      entityName: 'Tenant',
      entityId: id,
      description: `E-mail de boas-vindas reenviado para ${details.admin.email} (tenant: ${details.slug})`,
      reason,
      tenantId: id,
      funcionarioEmail: user.email ?? '',
      actorId: user.id ?? user.sub ?? '',
      ipAddress: req ? ((req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.socket?.remoteAddress ?? '') : '',
      userAgent: req?.headers['user-agent'] ?? '',
    });
    return { success: true, emailStatus: result.status };
  }

  /**
   * Gera link de definição de senha para um funcionário de um tenant
   */
  @Post('tenants/:id/generate-password-link')
  @ApiOperation({ summary: 'Gera link de definição de senha para o admin' })
  @ApiResponse({ status: 200, description: 'Link gerado' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async generatePasswordLink(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('funcionarioId') funcionarioId?: string,
    @Body('reason') reason?: string,
    @Req() req?: Request,
  ) {
    this.checkSuperAdmin(user);
    const details = await this.superAdminService.getTenantDetails(id);

    let targetId = funcionarioId;
    if (!targetId) {
      if (!details.admin) {
        return { success: false, error: 'Admin não encontrado' };
      }
      targetId = details.admin.id;
    }

    const { url, emailSent } = await this.passwordResetService.sendResetEmail(
      targetId,
      PasswordResetType.SETUP,
    );
    await this.auditService.log({
      action: AuditAction.PASSWORD_LINK_GENERATED,
      entityName: 'Funcionario',
      entityId: targetId,
      description: `Link de definição de senha gerado para funcionario ${targetId} (tenant: ${details.slug})`,
      reason,
      tenantId: id,
      funcionarioEmail: user.email ?? '',
      actorId: user.id ?? user.sub ?? '',
      ipAddress: req ? ((req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.socket?.remoteAddress ?? '') : '',
      userAgent: req?.headers['user-agent'] ?? '',
    });
    return { success: true, url, emailSent };
  }

  /**
   * Obtém dados da empresa de um tenant
   */
  @Get('tenants/:id/empresa')
  @ApiOperation({ summary: 'Obtém dados da empresa de um tenant' })
  @ApiResponse({ status: 200, description: 'Dados da empresa' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant ou empresa não encontrada' })
  async getTenantEmpresa(@CurrentUser() user: any, @Param('id') id: string) {
    this.checkSuperAdmin(user);
    return this.superAdminService.getEmpresaByTenantId(id);
  }

  /**
   * Atualiza dados da empresa de um tenant
   */
  @Patch('tenants/:id/empresa')
  @ApiOperation({ summary: 'Atualiza dados da empresa de um tenant' })
  @ApiResponse({ status: 200, description: 'Empresa atualizada' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant ou empresa não encontrada' })
  async updateTenantEmpresa(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() data: {
      nomeFantasia?: string;
      razaoSocial?: string;
      cnpj?: string;
      telefone?: string;
      email?: string;
      endereco?: string;
      reason?: string;
    },
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const { reason, ...empresaData } = data;
    return this.superAdminService.updateEmpresaByTenantId(id, empresaData, reason, this.getActor(user, req));
  }

  /**
   * Saúde detalhada de um tenant (alertas calculados, métricas, score)
   */
  @Get('tenants/:id/health')
  @ApiOperation({ summary: 'Retorna saúde detalhada e alertas de um tenant' })
  @ApiResponse({ status: 200, description: 'Saúde do tenant' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async getTenantHealth(@CurrentUser() user: any, @Param('id') id: string): Promise<TenantHealth> {
    this.checkSuperAdmin(user);
    return this.superAdminService.getTenantHealth(id);
  }

  /**
   * Status do último backup
   */
  @Get('backups/status')
  @ApiOperation({ summary: 'Retorna o status do último backup do sistema' })
  @ApiResponse({ status: 200, description: 'Status do backup' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async getBackupStatus(@CurrentUser() user: any): Promise<BackupStatus> {
    this.checkSuperAdmin(user);
    return this.superAdminService.getBackupStatus();
  }

  @Get('tenants/:id/backups/overview')
  @ApiOperation({ summary: 'Retorna política e recovery points persistidos de um tenant' })
  async getTenantBackupOverview(@CurrentUser() user: any, @Param('id') id: string) {
    this.checkSuperAdmin(user);
    return this.superAdminService.getTenantBackupOverview(id);
  }

  /**
   * Resumo do dashboard para o Super Admin
   */
  @Get('dashboard/summary')
  @ApiOperation({ summary: 'Resumo agregado do dashboard Super Admin' })
  @ApiResponse({ status: 200, description: 'Dashboard summary' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async getDashboardSummary(@CurrentUser() user: any): Promise<DashboardSummary> {
    this.checkSuperAdmin(user);
    return this.superAdminService.getDashboardSummary();
  }

  /**
   * Retorna métricas de trial (trials ativos, vencidos, suspensos, demos)
   */
  @Get('trial-metrics')
  @ApiOperation({ summary: 'Métricas de trial para cards do painel Pagamentos SaaS' })
  @ApiResponse({ status: 200, description: 'Métricas de trial' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async getTrialMetrics(@CurrentUser() user: any) {
    this.checkSuperAdmin(user);
    return this.superAdminService.getTrialMetrics();
  }

  /**
   * Estende o trial de um tenant por N dias
   */
  @Post('tenants/:id/extend-trial')
  @ApiOperation({ summary: 'Estende o trial de um tenant por N dias' })
  @ApiResponse({ status: 200, description: 'Trial estendido' })
  @ApiResponse({ status: 400, description: 'Dias inválidos ou tenant não está em TRIAL' })
  @ApiResponse({ status: 403, description: 'Acesso negado ou tenant DEMO_INTERNAL' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async extendTrial(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('days') days: number,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.extendTrial(id, Number(days), validReason, this.getActor(user, req));
  }

  /**
   * Encerra o trial de um tenant manualmente → INATIVO
   */
  @Post('tenants/:id/end-trial')
  @ApiOperation({ summary: 'Encerra o trial de um tenant manualmente (→ INATIVO)' })
  @ApiResponse({ status: 200, description: 'Trial encerrado' })
  @ApiResponse({ status: 400, description: 'Tenant não está em TRIAL' })
  @ApiResponse({ status: 403, description: 'Acesso negado ou tenant DEMO_INTERNAL' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async endTrial(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.endTrial(id, validReason, this.getActor(user, req));
  }

  /**
   * Suspende um tenant por trial vencido (manual)
   */
  @Post('tenants/:id/suspend-by-trial')
  @ApiOperation({ summary: 'Suspende tenant por trial vencido (apenas se trial já expirou)' })
  @ApiResponse({ status: 200, description: 'Tenant suspenso por trial vencido' })
  @ApiResponse({ status: 400, description: 'Trial ainda não venceu ou tenant não está em TRIAL' })
  @ApiResponse({ status: 403, description: 'Acesso negado ou tenant DEMO_INTERNAL' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async suspendByTrial(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.suspendByTrial(id, validReason, this.getActor(user, req));
  }

  /**
   * Marca um tenant como DEMO_INTERNAL (protegido contra suspend/delete)
   */
  @Post('tenants/:id/mark-as-demo')
  @ApiOperation({ summary: 'Marca tenant como Demo Interno (protegido contra suspend/delete)' })
  @ApiResponse({ status: 200, description: 'Tenant marcado como DEMO_INTERNAL' })
  @ApiResponse({ status: 400, description: 'Motivo obrigatório ou tenant já é DEMO_INTERNAL' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async markAsDemo(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.markAsDemo(id, validReason, this.getActor(user, req));
  }

  /**
   * Remove a proteção DEMO_INTERNAL de um tenant
   */
  @Post('tenants/:id/unmark-as-demo')
  @ApiOperation({ summary: 'Remove proteção Demo Interno de um tenant' })
  @ApiResponse({ status: 200, description: 'Proteção DEMO_INTERNAL removida' })
  @ApiResponse({ status: 400, description: 'Motivo obrigatório ou tenant não é DEMO_INTERNAL' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  @ApiResponse({ status: 404, description: 'Tenant não encontrado' })
  async unmarkAsDemo(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.unmarkAsDemo(id, validReason, this.getActor(user, req));
  }

  /**
   * Agenda a exclusão permanente de um tenant (INATIVO ou SUSPENSO).
   * NÃO apaga dados — apenas define scheduledDeletionAt e deletionNoticeSentAt.
   * O hard delete só é possível após a data vencer e com as flags ativas.
   */
  @Post('tenants/:id/schedule-deletion')
  @ApiOperation({ summary: 'Agenda exclusão permanente do tenant (INATIVO/SUSPENSO) — NÃO apaga dados' })
  @ApiResponse({ status: 200, description: 'Exclusão agendada com sucesso' })
  @ApiResponse({ status: 400, description: 'Reason inválido, tenant ATIVO ou TRIAL' })
  @ApiResponse({ status: 403, description: 'Acesso negado ou tenant DEMO_INTERNAL' })
  async scheduleTenantDeletion(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Body('daysUntilDeletion') daysUntilDeletion: number,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    const validReason = validateReason(reason);
    return this.superAdminService.scheduleTenantDeletion(
      id,
      validReason,
      daysUntilDeletion ?? 15,
      this.getActor(user, req),
    );
  }

  /**
   * Relatório de exclusão (dry-run) — mostra o que seria apagado sem executar
   */
  @Get('tenants/:id/deletion-report')
  @ApiOperation({ summary: 'Gera relatório dry-run do que seria excluído (sem alterar dados)' })
  @ApiResponse({ status: 200, description: 'Relatório gerado' })
  @ApiResponse({ status: 403, description: 'Acesso negado' })
  async getDeletionReport(
    @CurrentUser() user: any,
    @Param('id') id: string,
  ) {
    this.checkSuperAdmin(user);
    return this.tenantDeletionService.generateDeletionReport(id, true);
  }

  /**
   * Hard delete controlado — requer:
   *   - confirmationToken = slug exato do tenant
   *   - confirmText = 'EXCLUIR DEFINITIVAMENTE'
   *   - reason ≥ 10 chars
   *   - autorização temporária válida
   *   - kill switch SUPER_ADMIN_HARD_DELETE_KILL_SWITCH !== 'true'
   * Bloqueado por: DEMO_INTERNAL, ATIVO, TRIAL, assinatura ativa, scheduledDeletionAt futuro.
   */
  @Delete('tenants/:id/hard')
  @ApiOperation({ summary: 'Hard delete controlado de tenant (IRREVERSÍVEL) — requer confirmationToken + confirmText' })
  @ApiResponse({ status: 200, description: 'Tenant removido permanentemente' })
  @ApiResponse({ status: 400, description: 'Confirmação inválida ou tenant não encontrado' })
  @ApiResponse({ status: 403, description: 'Acesso negado, kill switch ativo ou bloqueio ativo' })
  async hardDeleteTenant(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body('reason') reason: string,
    @Body('confirmationToken') confirmationToken: string,
    @Body('confirmText') confirmText: string,
    @Req() req: Request,
  ) {
    this.checkSuperAdmin(user);
    return this.tenantDeletionService.executeHardDelete(id, {
      confirmationToken: confirmationToken ?? '',
      confirmText: confirmText ?? '',
      reason: reason ?? '',
      actor: this.getActor(user, req),
    });
  }
}
