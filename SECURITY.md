# Security Policy

## Reporting a vulnerability

If you find a security issue in `solstone-tiles-skill`, please report it privately rather than opening a public issue:

- **GitHub Security Advisories:** https://github.com/solpbc/solstone-tiles-skill/security/advisories/new
- **Email:** `security@solpbc.org`

Please include:

- The affected script, template, client file, or manifest
- A clear description of the impact
- Minimal reproduction steps or a synthetic test fixture

Do not include passwords, secrets, or real people's personal data in your report.

## Scope

`solstone-tiles-skill` provides static skill instructions, `journal.v1` schemas, the MIT `solstone-tile.js` client shim, a pure-JavaScript synthetic sample fallback runtime, and local preview/build helper scripts. Reports covering script injection, path traversal or symlink writes in `build-demo.mjs`, DOM injection in starter templates, viewer-marker bypasses, or archive packaging defects are especially welcome.

There is no bug bounty program for this repository.
