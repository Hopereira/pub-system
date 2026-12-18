# Op41 isolated HTTPS candidate bridge

Validation date: 2026-12-08

## Result

`https-candidate-proxy-integrated.ps1` is a separate bridge copy for the integrated candidate. PowerShell parser and C# compilation passed through `-ValidateOnly`. The existing `CurrentUser\My` localhost leaf was found by its pinned thumbprint and checked for subject, issuer, validity, and private-key availability; the private key was not exported. Ports 3445 and 33122 were free at validation time. No listener was started and no certificate store or existing bridge was changed.

The bridge binds only `127.0.0.1:3445` and forwards UI HTTP requests only to `127.0.0.1:33122`. It rejects Socket.IO and all HTTP Upgrade requests. It does not certify realtime/WebSocket behavior.

Validation command:

```powershell
pwsh -NoLogo -NoProfile -NonInteractive -File artifacts/op41/https-candidate-proxy-integrated.ps1 -ValidateOnly
```

Observed result:

```text
CANDIDATE_HTTPS_PROXY_VALIDATION=PASS;parser=pass;csharp=compiled;cert=[redacted local certificate thumbprint];loopback=127.0.0.1;listen_port=3445;frontend_port=33122;ports=free;listener=not_started;websocket=blocked
```

Script SHA-256: `EBC85E3FEABA03441DC87C2D7EA0EBADBFF274FAFDB1175CAA0D2149782CBF29`.


## Sanitization note

This preserved copy omits the source machine's PowerShell installation path and local certificate thumbprint. Original report SHA-256: 961A7A39034AB7E9067F9D465081A957CF0CCADE9A54D9353651DC158E9FE075. The original local file was left unchanged.
