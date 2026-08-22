const STORAGE_KEY_PREFIX = 'public_comanda_capability:';
const STORAGE_VERSION = 1;

interface StoredPublicComandaCapability {
  version: typeof STORAGE_VERSION;
  token: string;
  expiresAt: string;
}

const getStorageKey = (comandaId: string): string => `${STORAGE_KEY_PREFIX}${comandaId}`;

const getSessionStorageSafely = (): Storage | null => {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

const isValidExpiry = (expiresAt: string): boolean => {
  const timestamp = Date.parse(expiresAt);
  return Number.isFinite(timestamp) && timestamp > Date.now();
};

const isValidCapabilityInput = (
  comandaId: string,
  token: string,
  expiresAt: string,
): boolean => (
  typeof comandaId === 'string'
  && comandaId.trim().length > 0
  && typeof token === 'string'
  && token.trim().length > 0
  && typeof expiresAt === 'string'
  && isValidExpiry(expiresAt)
);

export const storePublicComandaCapability = (
  comandaId: string,
  token: string,
  expiresAt: string,
): boolean => {
  if (!isValidCapabilityInput(comandaId, token, expiresAt)) {
    return false;
  }

  const storage = getSessionStorageSafely();
  if (!storage) {
    return false;
  }

  const payload: StoredPublicComandaCapability = {
    version: STORAGE_VERSION,
    token,
    expiresAt,
  };

  try {
    storage.setItem(getStorageKey(comandaId), JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
};

export const getPublicComandaCapability = (comandaId: string): string | null => {
  if (typeof comandaId !== 'string' || comandaId.trim().length === 0) {
    return null;
  }

  const storage = getSessionStorageSafely();
  if (!storage) {
    return null;
  }

  let rawValue: string | null;
  try {
    rawValue = storage.getItem(getStorageKey(comandaId));
  } catch {
    return null;
  }

  if (!rawValue) {
    return null;
  }

  try {
    const payload = JSON.parse(rawValue) as Partial<StoredPublicComandaCapability>;
    if (
      payload.version !== STORAGE_VERSION
      || typeof payload.token !== 'string'
      || typeof payload.expiresAt !== 'string'
      || !isValidCapabilityInput(comandaId, payload.token, payload.expiresAt)
    ) {
      removePublicComandaCapability(comandaId);
      return null;
    }

    return payload.token;
  } catch {
    removePublicComandaCapability(comandaId);
    return null;
  }
};

export const getPublicComandaCapabilityHeaders = (
  comandaId: string,
): Record<string, string> => {
  const token = getPublicComandaCapability(comandaId);

  return token ? { 'X-Public-Comanda-Token': token } : {};
};

export const removePublicComandaCapability = (comandaId: string): void => {
  if (typeof comandaId !== 'string' || comandaId.trim().length === 0) {
    return;
  }

  const storage = getSessionStorageSafely();
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(getStorageKey(comandaId));
  } catch {
    // Storage failures are intentionally non-fatal for the public flow.
  }
};
