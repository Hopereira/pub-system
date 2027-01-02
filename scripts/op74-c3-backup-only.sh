#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077

PROJECT_DIR="${OP74_PROJECT_DIR:-${HOME}/pub-system}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

fail() {
  local stage="$1"
  FAILURE_STAGE="$stage"
  exit 1
}

CONTAINER="pub-op74-c3-${OP74_RUN_ID:-unknown}"
CONTAINER_READY="false"
TEMP_RAW=""
TEMP_FILTERED=""
TEMP_RESULT=""
TEMP_STDERR=""
TEMP_GCS=""
TEMP_ARCHIVE=""
STAGE="INPUT_VALIDATION"
C3_EXIT_CODE="unknown"

cleanup() {
  local status=$?
  local failure_stage="${FAILURE_STAGE:-$STAGE}"
  local diagnostic_json="null"
  trap - EXIT
  if [[ -n "$TEMP_STDERR" && -f "$TEMP_STDERR" ]]; then
    diagnostic_json="$(python3 "$SCRIPT_DIR/op74-c3-sanitize-diagnostic.py" parse-marker "$TEMP_STDERR" 2>/dev/null || printf 'null')"
  fi
  if [[ "$status" -ne 0 && "$C3_EXIT_CODE" =~ ^[0-9]{1,3}$ ]]; then
    :
  else
    C3_EXIT_CODE="null"
  fi
  if [[ "$CONTAINER_READY" == "true" ]] && docker ps -aq --filter "name=^/${CONTAINER}$" 2>/dev/null | grep -q .; then
    docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  fi
  [[ -z "$TEMP_RAW" ]] || rm -f -- "$TEMP_RAW"
  [[ -z "$TEMP_FILTERED" ]] || rm -f -- "$TEMP_FILTERED"
  [[ -z "$TEMP_RESULT" ]] || rm -f -- "$TEMP_RESULT"
  [[ -z "$TEMP_STDERR" ]] || rm -f -- "$TEMP_STDERR"
  [[ -z "$TEMP_GCS" ]] || rm -f -- "$TEMP_GCS"
  [[ -z "$TEMP_ARCHIVE" ]] || rm -f -- "$TEMP_ARCHIVE"
  if [[ "$status" -ne 0 ]]; then
    local run_id="${OP74_RUN_ID:-unknown}"
    local release_sha="${OP74_RELEASE_SHA:-unknown}"
    local evidence_dir="${PROJECT_DIR}/deploy/op74-evidence"
    mkdir -p "$evidence_dir"
    chmod 700 "$evidence_dir"
    local receipt_tmp="${evidence_dir}/.c3-${run_id}.failure.tmp"
    local receipt="${evidence_dir}/c3-${run_id}.failure.json"
    if [[ "$run_id" =~ ^[0-9]+$ ]] && [[ "$release_sha" =~ ^[0-9a-f]{40}$ ]]; then
      python3 - "$receipt_tmp" "$run_id" "$release_sha" "$failure_stage" "$C3_EXIT_CODE" "$diagnostic_json" <<'PY'
import json, os, re, stat, sys
path, run_id, release, stage, exit_code, diagnostic_raw = sys.argv[1:]
if not re.fullmatch(r"[0-9]{1,20}", run_id) or not re.fullmatch(r"[0-9a-f]{40}", release):
    raise SystemExit(2)
if not re.fullmatch(r"[A-Z0-9_]{1,64}", stage):
    raise SystemExit(2)
if exit_code != "null" and not re.fullmatch(r"[0-9]{1,3}", exit_code):
    raise SystemExit(2)
diagnostic = json.loads(diagnostic_raw)
receipt = {"schemaVersion": 2, "workflowRunId": run_id, "candidateSha": release,
           "state": "FAILED", "stage": stage,
           "exitCode": None if exit_code == "null" else int(exit_code),
           "diagnostic": diagnostic}
fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, stat.S_IRUSR | stat.S_IWUSR)
with os.fdopen(fd, "w", encoding="utf-8") as stream:
    json.dump(receipt, stream, sort_keys=True, separators=(",", ":"))
    stream.write("\n")
PY
      chmod 600 "$receipt_tmp"
      mv -n "$receipt_tmp" "$receipt" 2>/dev/null || rm -f "$receipt_tmp"
    fi
    printf 'OP74_C3_FAILED stage=%s\n' "$failure_stage" >&2
  fi
}
trap cleanup EXIT

require_docker_storage_path() {
  local docker_root="$1"
  [[ -n "$docker_root" ]] || fail "DOCKER_STORAGE_PATH_EMPTY"
  [[ -d "$docker_root" ]] || fail "DOCKER_STORAGE_PATH_NOT_DIRECTORY"
}

read_docker_storage_path() {
  local docker_info_status
  set +e
  docker_root="$(timeout 30 docker info --format '{{.DockerRootDir}}' 2>/dev/null)"
  docker_info_status=$?
  set -e
  if (( docker_info_status != 0 )); then
    [[ "$docker_info_status" -ne 124 ]] || fail "DOCKER_STORAGE_INFO_TIMEOUT"
    fail "DOCKER_STORAGE_INFO_FAILED"
  fi
  require_docker_storage_path "$docker_root"
}

for key in OP74_RUN_ID OP74_RELEASE_SHA OP74_IMAGE_TAG OP74_IMAGE_CONFIG_ID OP74_ARCHIVE_SHA256 OP74_WRITE_ENABLED OP74_PRIVATE_BUCKET OP74_KMS_KEY; do
  [[ -n "${!key:-}" ]] || fail "INPUT_MISSING"
done
[[ "$OP74_RUN_ID" =~ ^[0-9]+$ ]] || fail "RUN_ID_INVALID"
[[ "$OP74_RELEASE_SHA" =~ ^[0-9a-f]{40}$ ]] || fail "RELEASE_SHA_INVALID"
[[ "$OP74_IMAGE_TAG" =~ ^op74-c3-[0-9]+$ ]] || fail "IMAGE_TAG_INVALID"
[[ "$OP74_IMAGE_CONFIG_ID" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "IMAGE_CONFIG_ID_INVALID"
[[ "$OP74_ARCHIVE_SHA256" =~ ^[0-9a-f]{64}$ ]] || fail "IMAGE_ARCHIVE_HASH_INVALID"
[[ "$OP74_WRITE_ENABLED" == "true" ]] || fail "GLOBAL_WRITE_GATE_CLOSED"
[[ "$OP74_PRIVATE_BUCKET" =~ ^[A-Za-z0-9._-]{3,222}$ ]] || fail "PRIVATE_BUCKET_INVALID"
[[ "$OP74_KMS_KEY" =~ ^projects/[A-Za-z0-9._-]+/locations/[A-Za-z0-9._-]+/keyRings/[A-Za-z0-9._-]+/cryptoKeys/[A-Za-z0-9._-]+$ ]] || fail "KMS_KEY_INVALID"
[[ "${OP74_PREFLIGHT_ONLY:-false}" == "true" || "${OP74_PREFLIGHT_ONLY:-false}" == "false" ]] || fail "PREFLIGHT_MODE_INVALID"

ACTIVE_COLOR_FILE="${PROJECT_DIR}/deploy/active-color"
GCS_CREDENTIALS="${PROJECT_DIR}/gcs-credentials.json"
BACKUP_DIR="${PROJECT_DIR}/backups"
EVIDENCE_DIR="${PROJECT_DIR}/deploy/op74-evidence"
IMAGE="pub-backend:${OP74_IMAGE_TAG}"
CONTAINER="pub-op74-c3-${OP74_RUN_ID}"
CONTAINER_READY="true"
STAGE="PREFLIGHT"

mkdir -p "$EVIDENCE_DIR"
chmod 700 "$EVIDENCE_DIR"
[[ -f "${PROJECT_DIR}/.env" && -d "$BACKUP_DIR" && -w "$BACKUP_DIR" ]] || fail "RUNTIME_PATHS_UNAVAILABLE"
[[ -s "$GCS_CREDENTIALS" ]] || fail "GCS_CREDENTIALS_UNAVAILABLE"
command -v docker >/dev/null 2>&1 || fail "DOCKER_CLI_UNAVAILABLE"
command -v python3 >/dev/null 2>&1 || fail "PYTHON_UNAVAILABLE"
command -v timeout >/dev/null 2>&1 || fail "TIMEOUT_UNAVAILABLE"

STAGE="DOCKER_DAEMON"
timeout 60 docker version --format '{{.Server.Version}}' >/dev/null 2>&1 || fail "$STAGE"
timeout 30 docker image inspect postgres:17 >/dev/null 2>&1 || fail "POSTGRES_17_IMAGE_NOT_PRESENT"
color="$(tr -d '[:space:]' < "$ACTIVE_COLOR_FILE" 2>/dev/null || true)"
case "$color" in blue|green) ;; *) fail "ACTIVE_COLOR_INVALID" ;; esac
active_container="pub-backend-${color}"
running="$(timeout 30 docker inspect --format '{{.State.Running}}' "$active_container" 2>/dev/null || true)"
[[ "$running" == "true" ]] || fail "ACTIVE_BACKEND_NOT_RUNNING"
timeout 30 docker network inspect pub-network >/dev/null 2>&1 || fail "PRODUCTION_NETWORK_UNAVAILABLE"
used_percent="$(df -P "$BACKUP_DIR" | awk 'NR == 2 {gsub(/%/, "", $5); print $5}')"
[[ "$used_percent" =~ ^[0-9]+$ ]] && (( used_percent < 85 )) || fail "BACKUP_DISK_HEADROOM_LOW"
STAGE="DATABASE_CAPACITY_CHECK"
db_size_bytes="$(timeout 30 docker exec pub-postgres sh -lc 'psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT pg_database_size(current_database())"' 2>/dev/null | tr -d '[:space:]' || true)"
available_kb="$(df -Pk "$BACKUP_DIR" | awk 'NR == 2 {print $4}')"
[[ "$db_size_bytes" =~ ^[0-9]+$ && "$available_kb" =~ ^[0-9]+$ ]] || fail "$STAGE"
(( available_kb * 1024 >= db_size_bytes )) || fail "BACKUP_DISK_BELOW_DATABASE_SIZE"
STAGE="DOCKER_STORAGE_PATH_CHECK"
read_docker_storage_path
docker_available_kb="$(df -Pk "$docker_root" | awk 'NR == 2 {print $4}')"
[[ "$docker_available_kb" =~ ^[0-9]+$ ]] || fail "DOCKER_STORAGE_CAPACITY_UNAVAILABLE"
(( docker_available_kb * 1024 >= db_size_bytes * 2 )) || fail "DOCKER_STORAGE_HEADROOM_LOW"

STAGE="RUNTIME_ENV_PROJECTION"
TEMP_RAW="$(mktemp "${PROJECT_DIR}/deploy/.op74-c3-raw.${OP74_RUN_ID}.XXXXXX")"
TEMP_FILTERED="$(mktemp "${PROJECT_DIR}/deploy/.op74-c3-min.${OP74_RUN_ID}.XXXXXX")"
TEMP_RESULT="$(mktemp "${PROJECT_DIR}/deploy/.op74-c3-result.${OP74_RUN_ID}.XXXXXX")"
TEMP_STDERR="$(mktemp "${PROJECT_DIR}/deploy/.op74-c3-stderr.${OP74_RUN_ID}.XXXXXX")"
TEMP_GCS="$(mktemp "${PROJECT_DIR}/deploy/.op74-c3-gcs.${OP74_RUN_ID}.XXXXXX")"
TEMP_ARCHIVE="${BACKUP_DIR}/op74-c3-${OP74_RUN_ID}.sql.gz"
[[ ! -e "$TEMP_ARCHIVE" ]] || fail "RESTORE_ARCHIVE_ALREADY_EXISTS"
chmod 600 "$TEMP_RAW" "$TEMP_FILTERED" "$TEMP_RESULT" "$TEMP_STDERR" "$TEMP_GCS"
python3 "$SCRIPT_DIR/update-env-safe.py" render-docker-env \
  --env-file "${PROJECT_DIR}/.env" --output "$TEMP_RAW" --role runtime >/dev/null 2>&1 || fail "$STAGE"
python3 - "$TEMP_RAW" "$TEMP_FILTERED" "$OP74_WRITE_ENABLED" "$OP74_PRIVATE_BUCKET" "$OP74_KMS_KEY" <<'PY' || fail "$STAGE"
import os
import sys

source, destination, write_enabled, private_bucket, kms_key = sys.argv[1:]
values = {}
for line in open(source, encoding="utf-8"):
    line = line.rstrip("\r\n")
    if not line or line.lstrip().startswith("#") or "=" not in line:
        continue
    key, value = line.split("=", 1)
    values[key] = value

required = ("DB_USER", "DB_PASSWORD", "DB_DATABASE", "GCS_BUCKET_NAME")
if any(not values.get(key) for key in required):
    raise SystemExit(2)
if values["GCS_BUCKET_NAME"] == private_bucket:
    raise SystemExit(3)
if values.get("DB_SSL", "false") not in ("true", "false"):
    raise SystemExit(6)
if write_enabled != "true" or not private_bucket or not kms_key:
    raise SystemExit(7)

minimal = {
    "NODE_ENV": "production",
    "DB_HOST": "postgres",
    "DB_PORT": "5432",
    "DB_USER": values["DB_USER"],
    "DB_PASSWORD": values["DB_PASSWORD"],
    "DB_DATABASE": values["DB_DATABASE"],
    "DB_SSL": values.get("DB_SSL", "false"),
    "BACKUP_DIR": "/backups",
    "BACKUP_REQUIRE_GLOBAL_ARCHIVE": "true",
    "BACKUP_CLI_DIAGNOSTICS": "true",
    "GCS_BUCKET_NAME": values["GCS_BUCKET_NAME"],
    "TENANT_RECOVERY_GCS_BUCKET_NAME": private_bucket,
    "TENANT_RECOVERY_GCS_KMS_KEY": kms_key,
    "GLOBAL_BACKUP_GCS_WRITE_ENABLED": write_enabled,
    "GOOGLE_APPLICATION_CREDENTIALS": "/app/gcs-credentials.json",
}
if any(not value for value in minimal.values()):
    raise SystemExit(4)
with open(destination, "w", encoding="utf-8") as stream:
    for key, value in sorted(minimal.items()):
        if "\n" in value or "\r" in value or "\x00" in value:
            raise SystemExit(5)
        stream.write(f"{key}={value}\n")
os.chmod(destination, 0o600)
PY
python3 - "$TEMP_FILTERED" "$TEMP_GCS" <<'PY' || fail "GCS_ENV_PROJECTION"
import os
import sys
source, destination = sys.argv[1:]
allowed = {"GCS_BUCKET_NAME", "TENANT_RECOVERY_GCS_BUCKET_NAME", "TENANT_RECOVERY_GCS_KMS_KEY", "GOOGLE_APPLICATION_CREDENTIALS"}
values = {}
for line in open(source, encoding="utf-8"):
    key, sep, value = line.rstrip("\r\n").partition("=")
    if sep and key in allowed:
        values[key] = value
if set(values) != allowed or values["GCS_BUCKET_NAME"] == values["TENANT_RECOVERY_GCS_BUCKET_NAME"]:
    raise SystemExit(2)
with open(destination, "w", encoding="utf-8") as stream:
    for key, value in sorted(values.items()):
        stream.write(f"{key}={value}\n")
os.chmod(destination, 0o600)
PY

if [[ "${OP74_PREFLIGHT_ONLY:-false}" == "true" ]]; then
  STAGE="COMPLETE"
  printf 'OP74_C3_PREFLIGHT=VERIFIED\n'
  exit 0
fi

STAGE="C3_COORDINATOR"
set +e
timeout --signal=TERM 120m docker run --rm --pull=never --name "$CONTAINER" \
  --env-file "$TEMP_FILTERED" \
  -v "${GCS_CREDENTIALS}:/app/gcs-credentials.json:ro" \
  -v "${BACKUP_DIR}:/backups" \
  --network pub-network \
  "$IMAGE" backup-c3 >"$TEMP_RESULT" 2>"$TEMP_STDERR"
coordinator_status=$?
C3_EXIT_CODE="$coordinator_status"
set -e
if (( coordinator_status != 0 )); then
  coordinator_category="PROCESS_EXIT"
  [[ "$coordinator_status" -ne 124 ]] || coordinator_category="TIMEOUT"
  printf 'OP74_C3_COORDINATOR_EXIT_CODE=%s\n' "$coordinator_status"
  printf 'OP74_C3_COORDINATOR_EXIT_CATEGORY=%s\n' "$coordinator_category"
  awk '/^C3_DIAG (CLI_START|APP_CREATED|BACKUP_START|BACKUP_DONE|APP_CLOSE_START|APP_CLOSE_DONE|POST_CLOSE_T250|BEFORE_EXIT|EXIT) \+[0-9]+(\.[0-9]+)?ms([[:space:]]|$)/ {print "OP74_C3_COORDINATOR_DIAGNOSTIC=" $2}' "$TEMP_STDERR" 2>/dev/null || true
  awk '/^C3_FAILURE name=[A-Za-z][A-Za-z0-9_]* code=(UNAVAILABLE|BACKUP_DIR_NOT_WRITABLE|BACKUP_DIR_NOT_FOUND|BACKUP_DIR_NOT_CONFIGURED|PG_DUMP_NOT_FOUND|DUMP_FAILED|BACKUP_FAILED|BACKUP_EMPTY_FILE|BACKUP_INVALID_GZIP|BACKUP_CHECKSUM_FAILED|DATABASE_CONFIGURATION_FAILED|PG_DUMP_VERSION_CHECK_FAILED|PG_DUMP_VERSION_INCOMPATIBLE|COVERAGE_BATCH_CREATE_FAILED|BATCH_IMMUTABLE|SNAPSHOT_EXPORT_FAILED|MEMBERSHIP_CAPTURE_FAILED|MEMBERSHIP_LIMIT_EXCEEDED|TENANT_MEMBERSHIP_CAPTURE_FAILED|MEMBERSHIP_PERSIST_FAILED|MEMBERSHIP_PERSISTENCE_FAILED|PG_DUMP_EXECUTION_FAILED|GZIP_PIPELINE_FAILED|ARTIFACT_VALIDATION_FAILED|ARTIFACT_HASH_FAILED|ARTIFACT_CHECKSUM_FAILED|ARTIFACT_CHECKSUM_MISMATCH|MANIFEST_COUNT_MISMATCH|MANIFEST_HASH_MISMATCH|EXPORTER_DISCONNECTED|ARTIFACT_PUBLICATION_FAILED|BACKUP_RECORD_BIND_FAILED|BACKUP_RECORD_PERSISTENCE_FAILED|GCS_PUBLICATION_FAILED|GCS_READBACK_FAILED|FINAL_VERIFICATION_FAILED|C3_GLOBAL_ARCHIVE_REQUIRED) phase=(BOOTSTRAP|PRE_BACKUP|POST_BACKUP)$/ {sub(/^C3_FAILURE /, ""); print "OP74_C3_COORDINATOR_FAILURE " $0}' "$TEMP_STDERR" 2>/dev/null || true
  awk '/^C3_DIAG CLI_START / {started=1} /^C3_DIAG APP_CREATED / {created=1} END {if (started && !created) print "OP74_C3_COORDINATOR_FAILURE_STAGE=BOOTSTRAP"}' "$TEMP_STDERR" 2>/dev/null || true
  fail "$STAGE"
fi

STAGE="C3_RESULT_VERIFICATION"
source_media_bucket="$(python3 - "$TEMP_FILTERED" <<'PY'
import sys
for line in open(sys.argv[1], encoding="utf-8"):
    key, sep, value = line.rstrip("\r\n").partition("=")
    if sep and key == "GCS_BUCKET_NAME":
        print(value)
        break
PY
)"
[[ -n "$source_media_bucket" ]] || fail "$STAGE"
python3 "$SCRIPT_DIR/verify_c3_backup_result.py" \
  --result-file "$TEMP_RESULT" \
  --backup-dir "$BACKUP_DIR" \
  --release-sha "$OP74_RELEASE_SHA" \
  --workflow-run-id "$OP74_RUN_ID" \
  --archive-bucket "$OP74_PRIVATE_BUCKET" \
  --source-media-bucket "$source_media_bucket" \
  --receipt "${EVIDENCE_DIR}/c3-${OP74_RUN_ID}.json" >/dev/null 2>&1 || fail "$STAGE"

STAGE="C3_ARCHIVE_MATERIALIZATION"
read -r backup_run_id file_name database_sha database_size manifest_sha checksums_sha < <(python3 - "$TEMP_RESULT" <<'PY'
import json, re, sys
lines = [line.removeprefix("C3_BACKUP_RESULT=").strip() for line in open(sys.argv[1], encoding="utf-8") if line.startswith("C3_BACKUP_RESULT=")]
if len(lines) != 1: raise SystemExit(2)
r = json.loads(lines[0]); a = r["globalArchiveVerification"]
fields = [r["backupRunId"], r["fileName"], r["checksumSha256"], str(r["fileSizeBytes"]), a["manifestSha256"], a["checksumsSha256"]]
if not re.fullmatch(r"[a-f0-9-]{36}", fields[0]) or not re.fullmatch(r"[a-f0-9]{64}", fields[2]) or not all(re.fullmatch(r"[a-f0-9]{64}", x) for x in fields[4:]): raise SystemExit(3)
print("\t".join(fields))
PY
) || fail "$STAGE"
[[ "$database_size" =~ ^[0-9]+$ ]] || fail "$STAGE"
timeout --signal=TERM 10m docker run --rm --pull=never --network pub-network --entrypoint node \
  --env-file "$TEMP_GCS" \
  -v "${GCS_CREDENTIALS}:/app/gcs-credentials.json:ro" \
  -v "${BACKUP_DIR}:/backups" \
  "$IMAGE" /app/dist/src/scripts/op74-materialize-c3.js "$backup_run_id" "$file_name" "$database_sha" "/backups/$(basename "$TEMP_ARCHIVE")" \
  >"$TEMP_RESULT" 2>"$TEMP_STDERR" || fail "$STAGE"
grep -q "C3_ARCHIVE_MATERIALIZED_AND_VERIFIED backupRunId=${backup_run_id} databaseSha256=${database_sha} fileSizeBytes=${database_size}" "$TEMP_RESULT" || fail "$STAGE"

STAGE="C3_ISOLATED_PG17_RESTORE"
restore_name="pub-op74-restore-${OP74_RUN_ID}"
restore_script='set -eu; docker-entrypoint.sh postgres -c listen_addresses="" >/dev/null 2>&1 & server_pid=$!; trap "kill $server_pid 2>/dev/null || true; wait $server_pid 2>/dev/null || true" EXIT; for attempt in $(seq 1 60); do pg_isready -U postgres -d postgres >/dev/null 2>&1 && break; sleep 1; done; pg_isready -U postgres -d postgres >/dev/null; gzip -dc /op74/archive.sql.gz | psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres >/dev/null; table_count=$(psql -X -At -v ON_ERROR_STOP=1 -U postgres -d postgres -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = '\''public'\'' AND table_type = '\''BASE TABLE'\''"); fk_count=$(psql -X -At -v ON_ERROR_STOP=1 -U postgres -d postgres -c "SELECT count(*) FROM pg_constraint WHERE contype = '\''f'\''"); invalid_fk=$(psql -X -At -v ON_ERROR_STOP=1 -U postgres -d postgres -c "SELECT count(*) FROM pg_constraint WHERE contype = '\''f'\'' AND NOT convalidated"); echo OP74_RESTORE_RESULT=$table_count,$fk_count,$invalid_fk'
restore_result="$(timeout --signal=TERM 60m docker run --rm --name "$restore_name" --pull=never --network none \
  --mount "type=bind,source=${TEMP_ARCHIVE},target=/op74/archive.sql.gz,readonly" \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 bash -lc "$restore_script" 2>/dev/null)" || fail "$STAGE"
restore_marker="$(printf '%s\n' "$restore_result" | awk '/^OP74_RESTORE_RESULT=/ {sub(/^OP74_RESTORE_RESULT=/, ""); print; count++} END {if (count != 1) exit 1}')" || fail "$STAGE"
IFS=, read -r table_count fk_count invalid_fk <<<"$restore_marker"
[[ "$table_count" =~ ^[1-9][0-9]*$ && "$fk_count" =~ ^[0-9]+$ && "$invalid_fk" == "0" ]] || fail "$STAGE"
python3 - "$EVIDENCE_DIR/c3-${OP74_RUN_ID}-restore.json" "$OP74_RUN_ID" "$OP74_RELEASE_SHA" "$backup_run_id" "$database_sha" "$database_size" "$manifest_sha" "$checksums_sha" "$table_count" "$fk_count" <<'PY' || fail "$STAGE"
import json, os, stat, sys
p, run_id, release, backup, sha, size, manifest, checksums, tables, fks = sys.argv[1:]
receipt = {"schemaVersion":1,"workflowRunId":run_id,"candidateSha":release,"backupRunId":backup,"databaseSha256":sha,"databaseSizeBytes":int(size),"manifestSha256":manifest,"checksumsSha256":checksums,"isolatedRestore":"PASS","postgresMajor":17,"network":"none","publicBaseTableCount":int(tables),"foreignKeyConstraintCount":int(fks),"unvalidatedForeignKeyCount":0}
fd = os.open(p, os.O_WRONLY|os.O_CREAT|os.O_EXCL, stat.S_IRUSR|stat.S_IWUSR)
with os.fdopen(fd,"w",encoding="utf-8") as f: json.dump(receipt,f,sort_keys=True,separators=(",",":")); f.write("\n")
PY
rm -f -- "$TEMP_ARCHIVE"

STAGE="COMPLETE"
printf 'OP74_C3_RESULT=VERIFIED\n'
