# Security policy

memvault stores personal and project information, so security reports are taken seriously.

**Please don't open public issues for vulnerabilities.** Use GitHub's private
vulnerability reporting ("Report a vulnerability" under the Security tab) instead.

## Deployment checklist

- Set a long random `MEMVAULT_API_TOKEN` (`openssl rand -hex 32`) and keep it out of git.
- Never set `MEMVAULT_ALLOW_NO_AUTH=true` on a reachable machine.
- Expose memvault only over HTTPS (the compose `tls` profile does this).
- List only your real domain in `MEMVAULT_ALLOWED_HOSTS`.
- Back up the `pgdata` volume, and encrypt the backups.
- Don't store secrets (passwords, API keys) as memories.
