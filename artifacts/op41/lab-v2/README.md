# Op41 synthetic lab v2

Run from `C:\tmp\pubsystem-gate7-retomada-07` with PowerShell 7. `New-Op41Lab.ps1` validates the pinned backend image and creates fresh synthetic secrets under `%TEMP%\pubsystem-op41-lab-v2\<project>` with owner/SYSTEM-only ACLs. Keep the printed secret-directory path; do not copy env-file contents into logs or Git.

```powershell
pwsh -NoProfile -File .\artifacts\op41\lab-v2\New-Op41Lab.ps1
pwsh -NoProfile -File .\artifacts\op41\lab-v2\Start-Op41Lab.ps1 -SecretDirectory '<protected path>'
pwsh -NoProfile -File .\artifacts\op41\lab-v2\Start-Op41LabFrontend.ps1 -SecretDirectory '<protected path>'
```

The backend, frontend, PostgreSQL 17, and normal-TLS proxy publish only on loopback. Their defaults are `127.0.0.1:3000`, `127.0.0.1:3012`, `127.0.0.1:55493`, and `127.0.0.1:3443`; `-ProxyPort` optionally selects a distinct HTTPS port and automatically sets the protected `FRONTEND_URL` and all launcher probes/BFF requests to `https://localhost:<port>`. The local proxy script is SHA-pinned in this package, keeps normal certificate validation, and binds only `IPAddress.Loopback`; no TLS bypass, certificate change, or public tunnel is introduced. Redis has no published port. The database/Redis network is internal. The app and seed bridge networks are non-internal so Docker Desktop can publish loopback ports; lab services have no Mercado Pago credential configured. Treat this as a synthetic local lab, not as a provider-integrated or production-safe deployment.

The backend image is pinned to `6d5bdf8e`; frontend context is that same candidate. The official E2E seed creates helper identities; an official SUPER_ADMIN provisioning API call creates the complete synthetic tenant/company/ADMIN used for tenant login. New credentials and operation markers remain in the protected directory.

To use another exact backend candidate, first build its image separately from that SHA's `backend` context and label it with `org.opencontainers.image.revision=<full SHA>`. Pass the backend context, full revision, local image tag, and immutable Docker image ID to `New-Op41Lab.ps1`; it rejects a context whose Git HEAD or image ID/revision differs. The protected Compose config stores those pins, both migration and backend services use that same image, and the host-side official seed runs from that same backend context. Pass the same pin arguments to `Start-Op41Lab.ps1` when explicitly selecting a candidate, or omit them to use the protected values. Legacy configs without pin fields are accepted only for the fixed 6d5bdf8e image/context contract.

For an isolated concurrent clone, pass three distinct `/24` subnets in `10.249.x.0/24` via `LabSubnet`, `AppSubnet`, and `SeedSubnet`. Compose consumes the protected values; Start checks Docker network assignments before any service action and refuses a subnet used by another network. Choose distinct free loopback ports for PostgreSQL, backend, frontend, and HTTPS proxy. Example: `New-Op41Lab.ps1 -ProxyPort 35443` uses `https://localhost:35443`; omit `FrontendOrigin` so the matching origin is derived. If explicitly supplied, `FrontendOrigin` must be HTTPS localhost with the same port.

To stop or recover, use the named project scripts. `Stop-Op41Lab.ps1` stops only the named Compose project and also stops the TLS proxy only when its configured loopback listener, script hash, executable, owner, and `-ListenPort` match. `Start-Op41Lab.ps1` reruns readiness, migrations and E2E seed; Compose removes only the completed one-shot migration container (`run --rm`). Before rerunning `Start-Op41LabFrontend.ps1`, run the stop script so its verified proxy listener is released. No command removes persistent services, networks, volumes, or backups. Preserve the lab project and secret directory until its evidence is archived.

Rollback means stopping the named services and returning to their pinned image/configuration. It does not roll back database content. Do not run `docker compose down -v`, `docker volume rm`, or prune. The app bridge currently allows outbound egress; the loopback binding prevents unsolicited inbound access, but this topology does not prove egress isolation.
