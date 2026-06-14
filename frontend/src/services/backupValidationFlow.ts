import { ValidationResult } from './superAdminBackupService';

interface ValidationNotifier {
  success(message: string): void;
  warning(message: string): void;
  error(message: string): void;
}

export async function runBackupValidationFlow(input: {
  backupId: string;
  validate: (id: string) => Promise<ValidationResult>;
  refresh: () => Promise<unknown>;
  notify: ValidationNotifier;
}): Promise<ValidationResult | null> {
  try {
    const result = await input.validate(input.backupId);
    if (result.integrityStatus === 'valid') {
      input.notify.success('Backup validado com sucesso.');
    } else if (result.integrityStatus === 'invalid') {
      input.notify.warning(`Validação executada, mas backup inválido: ${result.statusReason ?? 'integridade inválida'}`);
    } else {
      input.notify.warning(`Validação executada, mas o resultado é inconclusivo: ${result.statusReason ?? 'integridade não confirmada'}`);
    }
    await input.refresh();
    return result;
  } catch {
    input.notify.error('Não foi possível executar a validação.');
    return null;
  }
}
