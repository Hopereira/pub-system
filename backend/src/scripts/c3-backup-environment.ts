import * as Joi from 'joi';

export const C3_BACKUP_ENV_KEYS = [
  'NODE_ENV',
  'DB_HOST',
  'DB_PORT',
  'DB_USER',
  'DB_PASSWORD',
  'DB_DATABASE',
  'DB_SSL',
  'BACKUP_DIR',
  'BACKUP_REQUIRE_GLOBAL_ARCHIVE',
  'BACKUP_CLI_DIAGNOSTICS',
  'GCS_BUCKET_NAME',
  'TENANT_RECOVERY_GCS_BUCKET_NAME',
  'TENANT_RECOVERY_GCS_KMS_KEY',
  'GLOBAL_BACKUP_GCS_WRITE_ENABLED',
  'GOOGLE_APPLICATION_CREDENTIALS',
] as const;

const bucketName = Joi.string().min(3).max(222).pattern(/^[A-Za-z0-9._-]+$/).required();
const absoluteBackupDirectory = Joi.string()
  .min(2)
  .max(1024)
  .pattern(/^(?:\/|[A-Za-z]:[\\/])(?:[A-Za-z0-9._ -]+[\\/])*[A-Za-z0-9._ -]*$/)
  .custom((value, helpers) => {
    if (value.split(/[\\/]+/).includes('..')) return helpers.error('any.invalid');
    return value;
  })
  .required();
const globalArchiveRequired = Joi.string().valid('true', 'false').required();
const requireWhenGlobalArchive = (schema: Joi.Schema) => schema.when('BACKUP_REQUIRE_GLOBAL_ARCHIVE', {
  is: 'true',
  then: schema.required(),
  otherwise: schema.optional(),
});

export const C3_BACKUP_ENV_SCHEMA = Joi.object({
  NODE_ENV: Joi.string().valid('production').required(),
  DB_HOST: Joi.string().hostname().required(),
  DB_PORT: Joi.number().integer().min(1).max(65535).required(),
  DB_USER: Joi.string().min(1).required(),
  DB_PASSWORD: Joi.string().min(1).required(),
  DB_DATABASE: Joi.string().min(1).required(),
  DB_SSL: Joi.string().valid('true', 'false').default('false'),
  BACKUP_DIR: absoluteBackupDirectory,
  BACKUP_REQUIRE_GLOBAL_ARCHIVE: globalArchiveRequired,
  BACKUP_CLI_DIAGNOSTICS: Joi.string().valid('true').required(),
  GCS_BUCKET_NAME: requireWhenGlobalArchive(bucketName),
  TENANT_RECOVERY_GCS_BUCKET_NAME: requireWhenGlobalArchive(bucketName),
  TENANT_RECOVERY_GCS_KMS_KEY: requireWhenGlobalArchive(Joi.string()
    .pattern(/^projects\/[A-Za-z0-9._-]+\/locations\/[A-Za-z0-9._-]+\/keyRings\/[A-Za-z0-9._-]+\/cryptoKeys\/[A-Za-z0-9._-]+$/)
  ),
  GLOBAL_BACKUP_GCS_WRITE_ENABLED: requireWhenGlobalArchive(Joi.string().valid('true')),
  GOOGLE_APPLICATION_CREDENTIALS: requireWhenGlobalArchive(Joi.string().valid('/app/gcs-credentials.json')),
}).custom((value, helpers) => {
  if (value.GCS_BUCKET_NAME && value.GCS_BUCKET_NAME === value.TENANT_RECOVERY_GCS_BUCKET_NAME) {
    return helpers.error('any.invalid', { key: 'TENANT_RECOVERY_GCS_BUCKET_NAME' });
  }
  return value;
});

export type C3BackupEnvironment = {
  NODE_ENV: 'production';
  DB_HOST: string;
  DB_PORT: number;
  DB_USER: string;
  DB_PASSWORD: string;
  DB_DATABASE: string;
  DB_SSL: 'true' | 'false';
  BACKUP_DIR: string;
  BACKUP_REQUIRE_GLOBAL_ARCHIVE: 'true' | 'false';
  BACKUP_CLI_DIAGNOSTICS: 'true';
  GCS_BUCKET_NAME?: string;
  TENANT_RECOVERY_GCS_BUCKET_NAME?: string;
  TENANT_RECOVERY_GCS_KMS_KEY?: string;
  GLOBAL_BACKUP_GCS_WRITE_ENABLED?: 'true';
  GOOGLE_APPLICATION_CREDENTIALS?: '/app/gcs-credentials.json';
};

export class C3BackupEnvironmentError extends Error {
  readonly code = 'C3_BACKUP_ENV_INVALID';
  readonly invalidKeys: string[];

  constructor(invalidKeys: string[]) {
    super('C3 backup environment validation failed');
    this.name = 'C3BackupEnvironmentError';
    this.invalidKeys = [...new Set(invalidKeys)].filter((key) =>
      (C3_BACKUP_ENV_KEYS as readonly string[]).includes(key));
  }
}

export function validateC3BackupEnvironment(input: NodeJS.ProcessEnv): C3BackupEnvironment {
  const { error, value } = C3_BACKUP_ENV_SCHEMA.validate(input, {
    abortEarly: false,
    allowUnknown: true,
    convert: true,
  });
  if (error) {
    const invalidKeys = error.details.flatMap((detail) => {
      const key = detail.path[0] ?? detail.context?.key;
      return typeof key === 'string' && (C3_BACKUP_ENV_KEYS as readonly string[]).includes(key) ? [key] : [];
    });
    throw new C3BackupEnvironmentError(invalidKeys);
  }
  if (value.GCS_BUCKET_NAME && value.GCS_BUCKET_NAME === value.TENANT_RECOVERY_GCS_BUCKET_NAME) {
    throw new C3BackupEnvironmentError(['GCS_BUCKET_NAME', 'TENANT_RECOVERY_GCS_BUCKET_NAME']);
  }
  return value as C3BackupEnvironment;
}
