#!/usr/bin/env bash
set -euo pipefail

if [[ "${1:-}" == "--preflight" ]]; then
  expected="${DB_HOST:-}:${DB_PORT:-}/${DB_DATABASE:-}"
  if [[ "${DB_HOST:-}" != "localhost" || "${DB_PORT:-}" != "5432" || "${DB_BOOTSTRAP_CONFIRM:-}" != "$expected" ]]; then
    echo '::error::Refusing migration bootstrap without an exact disposable localhost database confirmation'
    exit 1
  fi
  case "$DB_DATABASE" in
    pub_system_test|pub_system_playwright_test) ;;
    *) echo '::error::Unexpected database for authenticated Playwright bootstrap'; exit 1 ;;
  esac
  echo 'PASS: migration target is the explicitly confirmed disposable localhost database'
  exit 0
fi
if [[ "${DB_HOST:-}" != "localhost" || "${DB_PORT:-5432}" != "5432" ]]; then
  echo '::error::Authenticated Playwright bootstrap must target the disposable local PostgreSQL service'
  exit 1
fi
case "${DB_DATABASE:-}" in
  pub_system_test|pub_system_playwright_test) ;;
  *) echo '::error::Unexpected database for authenticated Playwright bootstrap'; exit 1 ;;
esac

psql_test() {
  PGPASSWORD="${DB_PASSWORD:?DB_PASSWORD is required}" psql -v ON_ERROR_STOP=1 \
    -h "$DB_HOST" -p "$DB_PORT" -U "${DB_USER:?DB_USER is required}" \
    -d "$DB_DATABASE" "$@"
}

actual_database="$(psql_test -Atc 'SELECT current_database();')"
[[ "$actual_database" == "$DB_DATABASE" ]] || {
  echo '::error::Connected to an unexpected disposable database'
  exit 1
}
runtime_role="$(psql_test -Atc 'SELECT current_user;')"
[[ "$runtime_role" == "$DB_USER" ]] || {
  echo '::error::Application DB user differs from the verified runtime role'
  exit 1
}
runtime_role_privileged="$(psql_test -Atc "SELECT rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname = current_user;")"
[[ "$runtime_role_privileged" == 'f' ]] || {
  echo '::error::Application runtime role must not be superuser, bypass RLS, create databases, or create roles'
  exit 1
}

required_tables=(
  tenants funcionarios pedidos itens_pedido retiradas_itens
  legal_documents legal_acceptances cookie_preferences
  incidents incident_affected_tenants
)
for table in "${required_tables[@]}"; do
  exists="$(psql_test -Atc "SELECT to_regclass('public.$table') IS NOT NULL;")"
  [[ "$exists" == 't' ]] || {
    echo "::error::Required synthetic table missing: $table"
    exit 1
  }
  can_read="$(psql_test -Atc "SELECT has_table_privilege(current_user, 'public.$table', 'SELECT');")"
  [[ "$can_read" == 't' ]] || {
    echo "::error::Runtime DB role cannot read: $table"
    exit 1
  }
done

for table in tenants funcionarios legal_acceptances cookie_preferences incident_affected_tenants; do
  can_insert="$(psql_test -Atc "SELECT has_table_privilege(current_user, 'public.$table', 'INSERT');")"
  [[ "$can_insert" == 't' ]] || {
    echo "::error::Runtime DB role cannot insert: $table"
    exit 1
  }
done

unique_pair="$(psql_test -Atc "SELECT EXISTS (SELECT 1 FROM information_schema.table_constraints WHERE table_schema = 'public' AND table_name = 'incident_affected_tenants' AND constraint_name = 'uq_incident_affected_tenant' AND constraint_type = 'UNIQUE');")"
[[ "$unique_pair" == 't' ]] || {
  echo '::error::Expected incident/tenant uniqueness constraint missing'
  exit 1
}

tenant_count="$(psql_test -v tenant_slug="${E2E_TENANT_SLUG:?E2E_TENANT_SLUG is required}" -At <<'SQL'
SELECT count(*) FROM tenants WHERE slug = :'tenant_slug';
SQL
)"
[[ "$tenant_count" == '1' ]] || {
  echo '::error::E2E tenant fixture is missing or duplicated'
  exit 1
}

for role in SUPERADMIN ADMIN GERENTE GARCOM BARTENDER CAIXA COZINHEIRO; do
  email_var="E2E_${role}_EMAIL"
  email="${!email_var:?Missing E2E identity email}"
  user_count="$(psql_test -v e2e_email="$email" -At <<'SQL'
SELECT count(*) FROM funcionarios WHERE email = :'e2e_email';
SQL
)"
  [[ "$user_count" == '1' ]] || {
    echo "::error::E2E $role fixture is missing or duplicated"
    exit 1
  }
done

affected_count="$(psql_test -Atc 'SELECT count(*) FROM incident_affected_tenants;')"
[[ "$affected_count" == '0' ]] || {
  echo '::error::Synthetic incident/tenant fixture is unexpectedly non-empty before API startup'
  exit 1
}

echo 'PASS: required tables, migration seeds, runtime role, and unique synthetic E2E fixtures verified'
