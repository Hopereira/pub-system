const assert = require('node:assert/strict');
const { DataSource } = require(require('node:path').join(process.cwd(), 'node_modules', 'typeorm'));
const config = (username, max) => new DataSource({
  type: 'postgres', host: '127.0.0.1', port: 55491,
  username, database: 'gate7_proof', logging: false,
  extra: { max, connectionTimeoutMillis: 3000 },
});
const A = 'tenant-A';
const B = 'tenant-B';
async function getRunner(ds) {
  const runner = ds.createQueryRunner();
  await runner.connect();
  return runner;
}
async function finish(runner) {
  if (runner.isTransactionActive) await runner.rollbackTransaction();
  if (!runner.isReleased) await runner.release();
}
async function expectPolicyDenial(operation) {
  let error;
  try { await operation(); } catch (caught) { error = caught; }
  assert.equal(error?.code, '42501', 'candidate RLS policy must deny this write');
}

(async () => {
  const admin = config('postgres', 2);
  await admin.initialize();
  const identity = (await admin.query("SELECT current_setting('server_version') AS version, inet_server_addr()::text AS server_addr"))[0];
  assert.match(identity.version, /^17\.9\b/);
  assert.ok(identity.server_addr, 'PostgreSQL should report its internal listener address; the client host is pinned to 127.0.0.1 below');

  await admin.query('CREATE ROLE op41_rls_owner NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT');
  await admin.query('CREATE ROLE op41_rls_runtime LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT');
  await admin.query('CREATE TABLE public.op41_gate7_rows (id text PRIMARY KEY, tenant_id text NOT NULL, value text NOT NULL)');
  await admin.query('ALTER TABLE public.op41_gate7_rows OWNER TO op41_rls_owner');
  await admin.query('ALTER TABLE public.op41_gate7_rows ENABLE ROW LEVEL SECURITY');
  await admin.query('ALTER TABLE public.op41_gate7_rows FORCE ROW LEVEL SECURITY');
  await admin.query("CREATE POLICY op41_gate7_tenant_policy ON public.op41_gate7_rows TO op41_rls_runtime USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')) WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), ''))");
  await admin.query('GRANT USAGE ON SCHEMA public TO op41_rls_runtime');
  await admin.query('GRANT SELECT, INSERT, UPDATE, DELETE ON public.op41_gate7_rows TO op41_rls_runtime');
  await admin.query("INSERT INTO public.op41_gate7_rows (id, tenant_id, value) VALUES ('a-seed','tenant-A','seed-A'), ('b-seed','tenant-B','seed-B')");

  const runtime = config('op41_rls_runtime', 1);
  await runtime.initialize();
  const role = (await runtime.query("SELECT r.rolsuper, r.rolbypassrls, pg_get_userbyid(c.relowner) AS table_owner, current_user AS runtime_user FROM pg_roles r JOIN pg_class c ON c.oid = 'public.op41_gate7_rows'::regclass WHERE r.rolname = current_user"))[0];
  assert.deepEqual(role, { rolsuper: false, rolbypassrls: false, table_owner: 'op41_rls_owner', runtime_user: 'op41_rls_runtime' });

  const qA = await getRunner(runtime);
  let pidA;
  try {
    await qA.startTransaction();
    pidA = Number((await qA.query('SELECT pg_backend_pid() AS pid'))[0].pid);
    await qA.query("SELECT set_config('app.current_tenant_id', $1, true)", [A]);
    const visible = await qA.query('SELECT id, tenant_id FROM public.op41_gate7_rows ORDER BY id');
    assert.deepEqual(visible.map(row => row.tenant_id), [A]);
    await qA.query("INSERT INTO public.op41_gate7_rows (id, tenant_id, value) VALUES ('a-committed', $1, 'write-A')", [A]);
    assert.equal((await qA.query('SELECT count(*)::int AS n FROM public.op41_gate7_rows'))[0].n, 2);
    assert.equal(Number((await qA.query('SELECT pg_backend_pid() AS pid'))[0].pid), pidA);
    await qA.commitTransaction();
  } finally { await finish(qA); }

  const qReused = await getRunner(runtime);
  let reusedPid;
  try {
    reusedPid = Number((await qReused.query('SELECT pg_backend_pid() AS pid'))[0].pid);
    assert.equal(reusedPid, pidA, 'max=1 TypeORM pool should reuse the released backend connection');
    await qReused.startTransaction();
    const context = (await qReused.query("SELECT current_setting('app.current_tenant_id', true) AS value"))[0].value;
    assert.notEqual(context, A, 'tenant A setting leaked after transaction commit');
    assert.notEqual(context, B, 'tenant B setting leaked after transaction commit');
    assert.deepEqual(await qReused.query('SELECT id FROM public.op41_gate7_rows ORDER BY id'), []);
    await expectPolicyDenial(() => qReused.query("INSERT INTO public.op41_gate7_rows (id, tenant_id, value) VALUES ('no-context-write', 'tenant-A', 'denied')"));
  } finally { await finish(qReused); }

  const qB = await getRunner(runtime);
  let pidB;
  try {
    await qB.startTransaction();
    pidB = Number((await qB.query('SELECT pg_backend_pid() AS pid'))[0].pid);
    await qB.query("SELECT set_config('app.current_tenant_id', $1, true)", [B]);
    const visible = await qB.query('SELECT id, tenant_id FROM public.op41_gate7_rows ORDER BY id');
    assert.deepEqual(visible.map(row => row.tenant_id), [B]);
    await qB.query("INSERT INTO public.op41_gate7_rows (id, tenant_id, value) VALUES ('b-committed', $1, 'write-B')", [B]);
    await qB.commitTransaction();
  } finally { await finish(qB); }

  const qMismatch = await getRunner(runtime);
  try {
    await qMismatch.startTransaction();
    await qMismatch.query("SELECT set_config('app.current_tenant_id', $1, true)", [A]);
    await expectPolicyDenial(() => qMismatch.query("INSERT INTO public.op41_gate7_rows (id, tenant_id, value) VALUES ('a-writes-b', $1, 'denied')", [B]));
  } finally { await finish(qMismatch); }
  await runtime.destroy();

  const concurrent = config('op41_rls_runtime', 2);
  await concurrent.initialize();
  const [qa, qb] = await Promise.all([getRunner(concurrent), getRunner(concurrent)]);
  let pids;
  try {
    await Promise.all([qa.startTransaction(), qb.startTransaction()]);
    pids = await Promise.all([qa, qb].map(async runner => Number((await runner.query('SELECT pg_backend_pid() AS pid'))[0].pid)));
    assert.notEqual(pids[0], pids[1]);
    await Promise.all([
      (async () => { await qa.query("SELECT set_config('app.current_tenant_id', $1, true)", [A]); await qa.query("INSERT INTO public.op41_gate7_rows (id, tenant_id, value) VALUES ('a-concurrent', $1, 'parallel-A')", [A]); await qa.query('SELECT pg_sleep(0.25)'); const rows = await qa.query('SELECT DISTINCT tenant_id FROM public.op41_gate7_rows'); assert.deepEqual(rows.map(row => row.tenant_id), [A]); })(),
      (async () => { await qb.query("SELECT set_config('app.current_tenant_id', $1, true)", [B]); await qb.query("INSERT INTO public.op41_gate7_rows (id, tenant_id, value) VALUES ('b-concurrent', $1, 'parallel-B')", [B]); await qb.query('SELECT pg_sleep(0.25)'); const rows = await qb.query('SELECT DISTINCT tenant_id FROM public.op41_gate7_rows'); assert.deepEqual(rows.map(row => row.tenant_id), [B]); })(),
    ]);
    await Promise.all([qa.commitTransaction(), qb.commitTransaction()]);
  } finally { await Promise.all([finish(qa), finish(qb)]); await concurrent.destroy(); }

  const totals = await admin.query("SELECT tenant_id, count(*)::int AS n FROM public.op41_gate7_rows GROUP BY tenant_id ORDER BY tenant_id");
  assert.deepEqual(totals, [{ tenant_id: A, n: 3 }, { tenant_id: B, n: 3 }]);
  await admin.destroy();
  console.log(JSON.stringify({ result: 'PASS', postgresVersion: identity.version, serverAddress: identity.server_addr, runtimeRole: role, queryRunnerPidPinned: true, releasedConnectionReused: reusedPid === pidA, postCommitContext: 'absent or empty and no tenant rows visible', noContextWrite: 'denied', ownTenantReadsWrites: 'A and B passed', crossTenantWrite: 'denied', concurrentAB: { distinctBackendPids: pids, isolation: 'passed' }, syntheticRowsByTenant: totals }));
})().catch(error => {
  console.error(JSON.stringify({ result: 'FAIL', name: error?.name, code: error?.code, message: error?.message }));
  process.exitCode = 1;
});
