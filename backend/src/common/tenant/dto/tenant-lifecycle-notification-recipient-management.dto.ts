import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
export class AssignLifecycleNotificationRecipientDto { @IsUUID() tenantId: string; @IsUUID() funcionarioId: string; @IsIn(['BILLING_CONTACT','SECURITY_CONTACT']) role: 'BILLING_CONTACT'|'SECURITY_CONTACT'; @IsString() @Length(1,128) idempotencyKey: string; }
export class RevokeLifecycleNotificationRecipientDto { @IsUUID() tenantId: string; @IsUUID() recipientAssignmentId: string; @IsIn(['BILLING_CONTACT','SECURITY_CONTACT']) expectedRole: 'BILLING_CONTACT'|'SECURITY_CONTACT'; @IsString() @Length(1,128) idempotencyKey: string; }
export class TransferPrimaryOwnerDto { @IsUUID() tenantId: string; @IsUUID() newFuncionarioId: string; @IsOptional() @IsUUID() expectedCurrentOwnerAssignmentId?: string | null; @IsIn(['TRANSFER_PRIMARY_OWNER']) confirmation: 'TRANSFER_PRIMARY_OWNER'; @IsString() @Length(1,128) idempotencyKey: string; }
export class RecipientManagementStateQuery { @IsUUID() tenantId: string; }
