'use strict';

const REQUIRED_GROUPS = Object.freeze({
  admin: ['E2E_ADMIN_EMAIL', 'E2E_ADMIN_PASSWORD', 'E2E_TENANT_SLUG'],
  superadmin: ['E2E_SUPERADMIN_EMAIL', 'E2E_SUPERADMIN_PASSWORD'],
  garcom: ['E2E_GARCOM_EMAIL', 'E2E_GARCOM_PASSWORD'],
  other_tenant: ['E2E_OTHER_TENANT_EMAIL', 'E2E_OTHER_TENANT_PASSWORD', 'E2E_OTHER_TENANT_SLUG'],
});

const REQUIRED_CASE_IDS = Object.freeze([
  'rc02_profile_tabs',
  'rc02_admin_superadmin_contexts',
  'rc02_independent_contexts',
  'rc02_inflight_admin_request',
  'rc02_stale_admin_tab',
  'rc02_logout_all_other_tenant',
]);

function isLoopbackHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  } catch {
    return false;
  }
}

function authPreflight(env) {
  const missingGroups = Object.entries(REQUIRED_GROUPS)
    .filter(([, keys]) => keys.some((key) => typeof env[key] !== 'string' || env[key].trim().length === 0))
    .map(([group]) => group);
  if (!isLoopbackHttps(env.PLAYWRIGHT_BASE_URL)) missingGroups.push('runtime');
  return { ok: missingGroups.length === 0, missingGroups };
}

module.exports = { authPreflight, REQUIRED_CASE_IDS, REQUIRED_GROUPS };
