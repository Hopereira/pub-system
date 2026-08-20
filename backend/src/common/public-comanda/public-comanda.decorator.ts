import { SetMetadata } from '@nestjs/common';
import { PUBLIC_COMANDA_ACCESS_METADATA_KEY } from './public-comanda.constants';

export type PublicComandaIdSource = 'param' | 'body';

export interface PublicComandaAccessOptions {
  comandaIdFrom: PublicComandaIdSource;
  key: string;
}

function isValidOptions(options: PublicComandaAccessOptions): boolean {
  return (
    !!options &&
    (options.comandaIdFrom === 'param' || options.comandaIdFrom === 'body') &&
    typeof options.key === 'string' &&
    options.key.trim().length > 0
  );
}

/**
 * Declares the explicit request location used to bind a route to a comanda.
 * The guard fails closed when this metadata is absent or malformed.
 */
export const PublicComandaAccess = (options: PublicComandaAccessOptions) => {
  if (!isValidOptions(options)) {
    throw new TypeError('Configuração de capability pública inválida');
  }

  return SetMetadata(PUBLIC_COMANDA_ACCESS_METADATA_KEY, options);
};

export { isValidOptions as isValidPublicComandaAccessOptions };
