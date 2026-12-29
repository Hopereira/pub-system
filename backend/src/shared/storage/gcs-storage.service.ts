// Caminho: backend/src/shared/storage/gcs-storage.service.ts
import { Injectable, Logger, Scope, Inject, Optional } from '@nestjs/common';
import { Storage } from '@google-cloud/storage';
import { ConfigService } from '@nestjs/config';
import { Express } from 'express';
import { createHash } from 'node:crypto';
import { TenantContextService } from '../../common/tenant/tenant-context.service';

/**
 * Módulos suportados para organização de arquivos por tenant
 */
export type StorageModule = 'produtos' | 'eventos' | 'funcionarios' | 'empresas' | 'support' | 'geral';

export interface TenantStorageReport {
  prefix: string;
  objectCount: number;
  totalBytes: number;
  examples: string[];
  includedPrefixes: string[];
}

export interface TenantStorageCleanupResult extends TenantStorageReport {
  deleted: number;
  errors: number;
}

/**
 * GcsStorageService - Serviço de Storage com Isolamento por Tenant
 * 
 * Estrutura de pastas:
 * - tenants/{tenant_id}/produtos/{filename}
 * - tenants/{tenant_id}/eventos/{filename}
 * - tenants/{tenant_id}/funcionarios/{filename}
 * - tenants/{tenant_id}/empresas/{filename}
 * 
 * Isso facilita:
 * - Organização de arquivos por cliente
 * - Exclusão de dados por tenant (LGPD)
 * - Auditoria de uso de storage
 */
@Injectable({ scope: Scope.REQUEST })
export class GcsStorageService {
  private storage: Storage;
  private bucket: string;
  private readonly logger = new Logger(GcsStorageService.name);

  constructor(
    private configService: ConfigService,
    @Optional() @Inject(TenantContextService) 
    private tenantContext?: TenantContextService,
  ) {
    this.storage = new Storage({
      keyFilename: this.configService.get<string>(
        'GOOGLE_APPLICATION_CREDENTIALS',
      ),
    });
    this.bucket = this.configService.get<string>('GCS_BUCKET_NAME');
  }

  /** Fail closed: recovery objects require a dedicated bucket and configured CMEK. */
  async assertRecoveryStorageProtected(): Promise<void> {
    const recoveryBucket = this.configService.get<string>('TENANT_RECOVERY_GCS_BUCKET');
    const kmsKeyName = this.configService.get<string>('TENANT_RECOVERY_GCS_KMS_KEY');
    if (!recoveryBucket || !kmsKeyName) throw new Error('Tenant recovery storage requires a bucket and CMEK key configuration');
    await this.storage.bucket(recoveryBucket).getMetadata();
  }

  async writeTenantRecoveryObject(objectKey: string, contents: Buffer, checksumSha256: string): Promise<void> {
    this.assertTenantRecoveryKey(objectKey);
    const bucketName = this.configService.get<string>('TENANT_RECOVERY_GCS_BUCKET');
    const kmsKeyName = this.configService.get<string>('TENANT_RECOVERY_GCS_KMS_KEY');
    if (!bucketName || !kmsKeyName) throw new Error('Tenant recovery storage protection is not configured');
    const actual = createHash('sha256').update(contents).digest('hex');
    if (!/^[a-f0-9]{64}$/.test(checksumSha256) || actual !== checksumSha256) throw new Error('Tenant recovery content checksum mismatch');
    const file = this.storage.bucket(bucketName).file(objectKey);
    await file.save(contents, {
      resumable: false,
      kmsKeyName,
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: { metadata: { sha256: actual, objectScope: 'tenant-recovery' } },
    });
    const persisted = await this.readTenantRecoveryObject(objectKey);
    if (createHash('sha256').update(persisted).digest('hex') !== actual) {
      throw new Error('Persisted tenant recovery content checksum mismatch');
    }
  }

  async readTenantRecoveryObject(objectKey: string): Promise<Buffer> {
    this.assertTenantRecoveryKey(objectKey);
    const bucketName = this.configService.get<string>('TENANT_RECOVERY_GCS_BUCKET');
    if (!bucketName || !this.configService.get<string>('TENANT_RECOVERY_GCS_KMS_KEY')) throw new Error('Tenant recovery storage protection is not configured');
    const [contents] = await this.storage.bucket(bucketName).file(objectKey).download();
    const [metadata] = await this.storage.bucket(bucketName).file(objectKey).getMetadata();
    const actual = createHash('sha256').update(contents).digest('hex');
    if (metadata.metadata?.objectScope !== 'tenant-recovery' || metadata.metadata?.sha256 !== actual) throw new Error('Persisted tenant recovery integrity verification failed');
    return contents;
  }

  async listTenantRecoveryPrefix(prefix: string): Promise<string[]> {
    this.assertTenantRecoveryPrefix(prefix);
    const bucketName = this.configService.get<string>('TENANT_RECOVERY_GCS_BUCKET');
    if (!bucketName || !this.configService.get<string>('TENANT_RECOVERY_GCS_KMS_KEY')) throw new Error('Tenant recovery storage protection is not configured');
    const [files] = await this.storage.bucket(bucketName).getFiles({ prefix });
    return files.map((file) => file.name).sort();
  }

  async deleteTenantRecoveryPrefix(prefix: string): Promise<void> {
    this.assertTenantRecoveryPrefix(prefix);
    const bucketName = this.configService.get<string>('TENANT_RECOVERY_GCS_BUCKET');
    if (!bucketName || !this.configService.get<string>('TENANT_RECOVERY_GCS_KMS_KEY')) throw new Error('Tenant recovery storage protection is not configured');
    const [files] = await this.storage.bucket(bucketName).getFiles({ prefix });
    for (const file of files) await file.delete({ ignoreNotFound: true });
  }

  private assertTenantRecoveryPrefix(prefix: string): void {
    if (!/^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[a-zA-Z0-9-]{1,128}\/$/.test(prefix)) throw new Error('Invalid tenant recovery prefix');
  }

  private assertTenantRecoveryKey(objectKey: string): void {
    if (objectKey.includes('..') || objectKey.includes('\\') || objectKey.startsWith('/') || !/^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[a-zA-Z0-9-]{1,128}\/[a-zA-Z0-9._/-]{1,512}$/.test(objectKey) || objectKey.split('/').some((part) => !part || part === '.' || part === '..')) throw new Error('Invalid tenant recovery object key');
  }

  /**
   * Upload de arquivo com isolamento por tenant
   * 
   * @param file - Arquivo do Multer
   * @param module - Módulo para organização (produtos, eventos, etc)
   * @param tenantId - ID do tenant (opcional, usa contexto se não informado)
   * @returns URL pública do arquivo
   */
  async uploadFile(
    file: Express.Multer.File,
    module: StorageModule = 'geral',
    tenantId?: string,
  ): Promise<string> {
    const bucket = this.storage.bucket(this.bucket);
    const targetTenantId = tenantId || this.getTenantIdFromContext();

    // Gera nome único para o arquivo
    const uniqueFileName = this.generateUniqueFileName(file.originalname);
    
    // Monta o path com isolamento por tenant
    const filePath = this.buildTenantPath(targetTenantId, module, uniqueFileName);

    const blob = bucket.file(filePath);

    return new Promise((resolve, reject) => {
      const blobStream = blob.createWriteStream({
        resumable: false,
        contentType: file.mimetype,
        metadata: {
          // Metadados para rastreabilidade
          tenantId: targetTenantId || 'unknown',
          module: module,
          originalName: file.originalname,
          uploadedAt: new Date().toISOString(),
        },
      });

      blobStream.on('error', (err) => {
        this.logger.error(`🔴 GCS Upload Error [${module}]:`, err);
        reject(new Error(`Não foi possível fazer o upload do arquivo: ${err.message}`));
      });

      blobStream.on('finish', async () => {
        const publicUrl = `https://storage.googleapis.com/${this.bucket}/${blob.name}`;
        this.logger.log(
          `🟢 Upload bem-sucedido | Tenant: ${targetTenantId || 'global'} | Módulo: ${module} | URL: ${publicUrl}`,
        );
        resolve(publicUrl);
      });

      blobStream.end(file.buffer);
    });
  }

  /**
   * Upload para chave/caminho específico (usado por SupportAttachmentService)
   * Retorna a URL pública do GCS
   */
  async uploadFileWithKey(
    file: Express.Multer.File,
    storageKey: string,
  ): Promise<string> {
    const bucket = this.storage.bucket(this.bucket);
    const blob = bucket.file(storageKey);

    return new Promise((resolve, reject) => {
      const blobStream = blob.createWriteStream({
        resumable: false,
        contentType: file.mimetype,
      });

      blobStream.on('error', (err) => {
        this.logger.error(`GCS uploadFileWithKey error [${storageKey}]:`, err);
        reject(err);
      });

      blobStream.on('finish', () => {
        const publicUrl = `https://storage.googleapis.com/${this.bucket}/${storageKey}`;
        this.logger.log(`Upload com chave bem-sucedido: ${storageKey}`);
        resolve(publicUrl);
      });

      blobStream.end(file.buffer);
    });
  }

  /**
   * Gera URL assinada temporária para download seguro (minutos)
   */
  async getSignedUrl(storageKey: string, expiresInMinutes = 15): Promise<string> {
    const [url] = await this.storage
      .bucket(this.bucket)
      .file(storageKey)
      .getSignedUrl({
        action: 'read',
        expires: Date.now() + expiresInMinutes * 60 * 1000,
      });
    return url;
  }

  /**
   * Upload legado (compatibilidade com código existente)
   * @deprecated Use uploadFile(file, module) ao invés
   */
  async uploadFileLegacy(
    file: Express.Multer.File,
    folderPath: string = '',
  ): Promise<string> {
    const bucket = this.storage.bucket(this.bucket);
    const uniqueFileName = this.generateUniqueFileName(file.originalname);
    const filePath = folderPath ? `${folderPath}/${uniqueFileName}` : uniqueFileName;

    const blob = bucket.file(filePath);

    return new Promise((resolve, reject) => {
      const blobStream = blob.createWriteStream({
        resumable: false,
        contentType: file.mimetype,
      });

      blobStream.on('error', (err) => {
        this.logger.error('GCS Upload Error:', err);
        reject(new Error(`Não foi possível fazer o upload do arquivo: ${err.message}`));
      });

      blobStream.on('finish', async () => {
        const publicUrl = `https://storage.googleapis.com/${this.bucket}/${blob.name}`;
        this.logger.log(`Upload bem-sucedido. URL Pública: ${publicUrl}`);
        resolve(publicUrl);
      });

      blobStream.end(file.buffer);
    });
  }

  /**
   * Gera nome de arquivo único
   */
  private generateUniqueFileName(originalName: string): string {
    const sanitized = originalName.replace(/ /g, '_').replace(/[^a-zA-Z0-9._-]/g, '');
    return `${Date.now()}-${sanitized}`;
  }

  /**
   * Monta o path com isolamento por tenant
   * Estrutura: tenants/{tenant_id}/{module}/{filename}
   */
  private buildTenantPath(tenantId: string | null, module: StorageModule, fileName: string): string {
    if (tenantId) {
      return `tenants/${tenantId}/${module}/${fileName}`;
    }
    // Fallback para arquivos globais (sem tenant)
    return `global/${module}/${fileName}`;
  }

  /**
   * Obtém tenant_id do contexto da requisição
   */
  private getTenantIdFromContext(): string | null {
    try {
      if (this.tenantContext?.hasTenant()) {
        return this.tenantContext.getTenantId();
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Verify that the configured bucket is private before recovery artifacts are
   * written or read. This only inspects bucket policy; it never changes IAM.
   */
  async assertRecoveryStorageProtected(): Promise<void> {
    if (!this.bucket || typeof this.bucket !== 'string') {
      throw new Error('Recovery storage is unavailable');
    }
    try {
      const bucket = this.storage.bucket(this.bucket);
      const [metadata] = await bucket.getMetadata();
      const protection = metadata.iamConfiguration;
      if (protection?.uniformBucketLevelAccess?.enabled !== true || protection.publicAccessPrevention !== 'enforced') {
        throw new Error('Recovery storage protection is not enforced');
      }
      const [policy] = await bucket.iam.getPolicy({ requestedPolicyVersion: 3 });
      if (policy.bindings.some((binding) => binding.members.some((member) => member === 'allUsers' || member === 'allAuthenticatedUsers'))) {
        throw new Error('Recovery storage protection is not enforced');
      }
    } catch {
      throw new Error('Recovery storage protection could not be verified');
    }
  }

  async writeTenantRecoveryObject(objectKey: string, contents: Buffer, checksumSha256: string): Promise<void> {
    this.assertTenantRecoveryObjectKey(objectKey, false);
    if (!/^[a-f0-9]{64}$/.test(checksumSha256)) throw new Error('Invalid recovery artifact checksum');
    await this.storage.bucket(this.bucket).file(objectKey).save(contents, {
      resumable: false,
      contentType: 'application/octet-stream',
      metadata: {
        cacheControl: 'private, no-store',
        metadata: { purpose: 'tenant-recovery-point', sha256: checksumSha256 },
      },
      preconditionOpts: { ifGenerationMatch: 0 },
    });
  }

  async readTenantRecoveryObject(objectKey: string): Promise<Buffer> {
    this.assertTenantRecoveryObjectKey(objectKey, false);
    const [contents] = await this.storage.bucket(this.bucket).file(objectKey).download();
    return contents;
  }

  async listTenantRecoveryPrefix(prefix: string): Promise<string[]> {
    this.assertTenantRecoveryObjectKey(prefix, true);
    const [files] = await this.storage.bucket(this.bucket).getFiles({ prefix });
    return files.map((file) => file.name).sort();
  }

  async deleteTenantRecoveryPrefix(prefix: string): Promise<void> {
    this.assertTenantRecoveryObjectKey(prefix, true);
    const [files] = await this.storage.bucket(this.bucket).getFiles({ prefix });
    const results = await Promise.allSettled(files.map((file) => file.delete({ ignoreNotFound: true })));
    if (results.some((result) => result.status === 'rejected')) {
      throw new Error('Recovery artifact cleanup failed');
    }
  }

  private assertTenantRecoveryObjectKey(value: string, prefix: boolean): void {
    const hasTrailingSlash = value.endsWith('/');
    if (prefix !== hasTrailingSlash) throw new Error('Invalid tenant recovery object key');
    const normalized = prefix ? value.slice(0, -1) : value;
    const matcher = prefix
      ? /^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[0-9a-f-]{36}$/i
      : /^tenant-recovery\/tenants\/[0-9a-f-]{36}\/recovery-points\/[0-9a-f-]{36}\/(?:manifest\.json|checksums\.sha256|recovery-point\.json|database\/.+)$/i;
    const segments = normalized.split('/');
    if (!matcher.test(normalized) || value.includes('\\') || value.includes('\0') || segments.some((segment) => !segment || segment === '.' || segment === '..')) {
      throw new Error('Invalid tenant recovery object key');
    }
  }

  /**
   * Deleta arquivo do GCS
   */
  async deleteFile(publicUrl: string): Promise<void> {
    try {
      // Extrai o nome do ficheiro da URL completa
      const fileName = publicUrl.split(
        `https://storage.googleapis.com/${this.bucket}/`,
      )[1];
      if (!fileName) {
        this.logger.warn(`URL inválida para exclusão: ${publicUrl}`);
        return;
      }

      await this.storage.bucket(this.bucket).file(fileName).delete();
      this.logger.log(`🗑️ Ficheiro ${fileName} apagado com sucesso do GCS.`);
    } catch (error) {
      // Não lança um erro se o ficheiro não existir, apenas regista o aviso
      if (error.code === 404) {
        this.logger.warn(
          `Tentativa de apagar um ficheiro que não existe no GCS: ${publicUrl}`,
        );
      } else {
        this.logger.error(
          `Falha ao apagar dos ficheiro do GCS: ${publicUrl}`,
          error,
        );
      }
    }
  }

  /**
   * Lista arquivos de um tenant por módulo
   * Útil para auditoria e gestão de storage
   */
  async listTenantFiles(tenantId: string, module?: StorageModule): Promise<string[]> {
    try {
      const prefix = module 
        ? `tenants/${tenantId}/${module}/`
        : `tenants/${tenantId}/`;
      
      const [files] = await this.storage.bucket(this.bucket).getFiles({ prefix });
      
      return files.map(file => `https://storage.googleapis.com/${this.bucket}/${file.name}`);
    } catch (error) {
      this.logger.error(`Erro ao listar arquivos do tenant ${tenantId}:`, error);
      return [];
    }
  }

  /**
   * Relatório de objetos em prefixo seguro do tenant. Não remove nada.
   */
  async generateTenantStorageReport(tenantId: string, exampleLimit = 10): Promise<TenantStorageReport> {
    const prefix = this.buildTenantPrefix(tenantId);
    const [files] = await this.storage.bucket(this.bucket).getFiles({ prefix });

    let totalBytes = 0;
    const examples: string[] = [];
    const includedPrefixes = new Set<string>();

    for (const file of files) {
      const [metadata] = await file.getMetadata();
      totalBytes += parseInt(metadata.size as string, 10) || 0;

      if (examples.length < exampleLimit) {
        examples.push(file.name);
      }

      const relativePath = file.name.slice(prefix.length);
      const modulePrefix = relativePath.split('/')[0];
      if (modulePrefix) {
        includedPrefixes.add(`${prefix}${modulePrefix}/`);
      }
    }

    return {
      prefix,
      objectCount: files.length,
      totalBytes,
      examples,
      includedPrefixes: Array.from(includedPrefixes).sort(),
    };
  }

  /**
   * Deleta todos os arquivos de um tenant
   * Útil para LGPD (direito ao esquecimento) e exclusão de conta
   * 
   * ⚠️ CUIDADO: Esta operação é irreversível!
   */
  async deleteAllTenantFiles(tenantId: string): Promise<TenantStorageCleanupResult> {
    const prefix = this.buildTenantPrefix(tenantId);
    let deleted = 0;
    let errors = 0;
    let totalBytes = 0;
    const examples: string[] = [];
    const includedPrefixes = new Set<string>();

    try {
      const [files] = await this.storage.bucket(this.bucket).getFiles({ prefix });
      
      this.logger.warn(`🗑️ Iniciando exclusão de ${files.length} arquivos do tenant ${tenantId}`);

      for (const file of files) {
        try {
          const [metadata] = await file.getMetadata();
          totalBytes += parseInt(metadata.size as string, 10) || 0;
          if (examples.length < 10) {
            examples.push(file.name);
          }
          const relativePath = file.name.slice(prefix.length);
          const modulePrefix = relativePath.split('/')[0];
          if (modulePrefix) {
            includedPrefixes.add(`${prefix}${modulePrefix}/`);
          }

          await file.delete({ ignoreNotFound: true });
          deleted++;
        } catch (err) {
          if (Number((err as { code?: unknown })?.code) === 404) {
            // Another idempotent cleanup may remove the object after
            // getFiles() returns it or while its metadata is being read.
            deleted++;
            continue;
          }
          errors++;
          this.logger.error(`Erro ao deletar ${file.name}:`, err);
        }
      }

      this.logger.log(`✅ Exclusão concluída | Tenant: ${tenantId} | Deletados: ${deleted} | Erros: ${errors}`);
      return {
        prefix,
        objectCount: files.length,
        totalBytes,
        examples,
        includedPrefixes: Array.from(includedPrefixes).sort(),
        deleted,
        errors,
      };
    } catch (error) {
      this.logger.error(`Erro ao deletar arquivos do tenant ${tenantId}:`, error);
      return {
        prefix,
        objectCount: deleted,
        totalBytes,
        examples,
        includedPrefixes: Array.from(includedPrefixes).sort(),
        deleted,
        errors: errors + 1,
      };
    }
  }

  /**
   * Calcula o uso de storage de um tenant em bytes
   * Útil para billing e limites de plano
   */
  async getTenantStorageUsage(tenantId: string): Promise<{ totalBytes: number; fileCount: number }> {
    try {
      const prefix = `tenants/${tenantId}/`;
      const [files] = await this.storage.bucket(this.bucket).getFiles({ prefix });
      
      let totalBytes = 0;
      for (const file of files) {
        const [metadata] = await file.getMetadata();
        totalBytes += parseInt(metadata.size as string, 10) || 0;
      }

      return { totalBytes, fileCount: files.length };
    } catch (error) {
      this.logger.error(`Erro ao calcular storage do tenant ${tenantId}:`, error);
      return { totalBytes: 0, fileCount: 0 };
    }
  }

  private buildTenantPrefix(tenantId: string): string {
    if (!tenantId || tenantId.includes('/') || tenantId.includes('..')) {
      throw new Error('Tenant inválido para operação de storage.');
    }

    const prefix = `tenants/${tenantId}/`;
    if (!prefix.startsWith('tenants/')) {
      throw new Error('Prefixo de storage inseguro.');
    }

    return prefix;
  }
}
