import type { Request as ExpressRequest } from 'express';
import { PUBLIC_COMANDA_SCOPE } from './public-comanda.constants';

export type PublicComandaScope = typeof PUBLIC_COMANDA_SCOPE;

export interface PublicComandaAccessContext {
  tenantId: string;
  comandaId: string;
  scope: PublicComandaScope;
  issuedAt: number;
  expiresAt: number;
}

declare module 'express-serve-static-core' {
  interface Request {
    publicComandaAccess?: PublicComandaAccessContext;
  }
}

export interface PublicComandaRequest {
  headers?: ExpressRequest['headers'];
  params?: ExpressRequest['params'];
  body?: ExpressRequest['body'];
  publicComandaAccess?: PublicComandaAccessContext;
}
