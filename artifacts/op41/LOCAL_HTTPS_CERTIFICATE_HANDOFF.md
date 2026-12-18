# Op41 local HTTPS certificate handoff

The bridge serves a public-only DER certificate at `https://localhost:3443`.

- Subject and issuer: `CN=localhost` (self-signed leaf)
- DNS SAN: `localhost`
- EKU: TLS Web Server Authentication (`1.3.6.1.5.5.7.3.1`)
- Basic constraints: not a CA
- Valid: 2026-08-15 19:22:51 UTC through 2027-08-15 19:22:51 UTC
- Thumbprint: `3FE5EFBE4DE2CF1B635CEE5343B4921612A797E6`
- SHA-256: `6F5B9278840552C06B008240A143B2292F426C5FA4264D023CBE78EBF8140C9D`
- Certificate file: `localhost-leaf-6F5B9278840552C0.cer` (785 bytes; no private key)

The certificate currently chains to `UntrustedRoot`. Chromium 158's Windows verifier reads directly trusted server leaves from **Local Machine > Trusted People**; it does not list the ordinary Current User > Trusted People store. The Chrome Certificate Manager does not provide a server-leaf trust UI, so importing through that UI is not an established alternative.

Installing this exact certificate in Local Machine > Trusted People requires an elevated owner session and grants machine-wide trust for this localhost leaf. It does not install a root CA. No certificate store was changed by preparing this handoff.

After owner approval, open an elevated PowerShell window in this directory and run:

```powershell
.\install-localhost-leaf-trust.ps1
```

The install script checks the exact SHA-1 thumbprint and SHA-256 fingerprint, subject/issuer, DNS name, server-auth EKU, non-CA constraints, validity, and absence of a private key. It imports only to Local Machine > Trusted People and verifies the result.

To remove this exact leaf later, from an elevated PowerShell window run:

```powershell
.\remove-localhost-leaf-trust.ps1
```

The removal script repeats the SHA-256 check, requires typing `REMOVE`, and deletes only the pinned certificate from Local Machine > Trusted People. Neither script writes to a Trusted Root store or exports a private key.
