import {
  registerDecorator,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';
import { isValidCpf, isValidCnpj, isValidCpfOrCnpj, isValidBrazilianPhone } from './pii.validators';

// ─── CPF ─────────────────────────────────────────────────────────────────────

@ValidatorConstraint({ name: 'IsCpf', async: false })
export class IsCpfConstraint implements ValidatorConstraintInterface {
  validate(value: any): boolean {
    if (value === undefined || value === null || value === '') return true;
    return isValidCpf(String(value));
  }
  defaultMessage(): string {
    return 'O CPF informado não parece estar correto. Confira os números e tente novamente.';
  }
}

export function IsCpf(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsCpfConstraint,
    });
  };
}

// ─── CNPJ ────────────────────────────────────────────────────────────────────

@ValidatorConstraint({ name: 'IsCnpj', async: false })
export class IsCnpjConstraint implements ValidatorConstraintInterface {
  validate(value: any): boolean {
    if (value === undefined || value === null || value === '') return true;
    return isValidCnpj(String(value));
  }
  defaultMessage(): string {
    return 'O CNPJ informado não parece estar correto. Confira os números e tente novamente.';
  }
}

export function IsCnpj(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsCnpjConstraint,
    });
  };
}

// ─── CPF ou CNPJ ─────────────────────────────────────────────────────────────

@ValidatorConstraint({ name: 'IsCpfOrCnpj', async: false })
export class IsCpfOrCnpjConstraint implements ValidatorConstraintInterface {
  validate(value: any): boolean {
    if (value === undefined || value === null || value === '') return true;
    return isValidCpfOrCnpj(String(value));
  }
  defaultMessage(args: ValidationArguments): string {
    const digits = String(args.value ?? '').replace(/\D/g, '');
    if (digits.length !== 11 && digits.length !== 14) {
      return 'Informe um CPF com 11 números ou um CNPJ com 14 números.';
    }
    return digits.length === 11
      ? 'O CPF informado não parece estar correto. Confira os números e tente novamente.'
      : 'O CNPJ informado não parece estar correto. Confira os números e tente novamente.';
  }
}

export function IsCpfOrCnpj(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsCpfOrCnpjConstraint,
    });
  };
}

// ─── Telefone brasileiro ──────────────────────────────────────────────────────

@ValidatorConstraint({ name: 'IsBrazilianPhone', async: false })
export class IsBrazilianPhoneConstraint implements ValidatorConstraintInterface {
  validate(value: any): boolean {
    if (value === undefined || value === null || value === '') return true;
    return isValidBrazilianPhone(String(value));
  }
  defaultMessage(): string {
    return 'O celular informado não parece estar correto. Use um número com DDD (ex: 11987654321).';
  }
}

export function IsBrazilianPhone(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsBrazilianPhoneConstraint,
    });
  };
}
