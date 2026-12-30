export const TENANT_RECOVERY_MANIFEST_FORMAT_VERSION = '1';
export const TENANT_RECOVERY_REGISTRY_VERSION = '1';
export const TENANT_RECOVERY_REDACTION_POLICY_VERSION = '1';

export interface TenantRecoveryManifestEntityDescriptor {
  entityName: string; tableName: string; classification: string; path: string; count: number; sizeBytes: number; checksumSha256: string | null; futureCaptureOrder: number; excludedFields: string[]; scopeStrategy: string; dependencies: string[]; dataClassification: string[]; columnPolicies: Array<{ propertyName: string; policy: string; dataClassification: string }>;
}

export interface TenantRecoveryManifest {
  formatVersion: typeof TENANT_RECOVERY_MANIFEST_FORMAT_VERSION; packageId: string; sourceTenantId: string; createdAt: string; registryVersion: typeof TENANT_RECOVERY_REGISTRY_VERSION; redactionPolicyVersion: typeof TENANT_RECOVERY_REDACTION_POLICY_VERSION; schemaVersion: string | null; applicationVersion: string | null; migrationVersion: string | null;
  packageArtifactStorage: { stored: boolean }; tenantBusinessFiles: { included: false }; capabilities: { productionRestore: false; isolatedRestoreTest: false }; checksums: { algorithm: 'sha256' }; artifactMaterializedLocally?: boolean; dataClassifications: string[]; exclusions: Array<{ entityName: string; policy: string; justification: string }>; entities: TenantRecoveryManifestEntityDescriptor[];
}
