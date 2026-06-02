---
name: Data Lake sync errors
description: How Azure SQL firewall errors surface in the Lake Data tab and how to resolve them.
---

## Rule
When `deployToMongoDB` (sync-now endpoint) fails to connect to an MSSQL source, the error message contains the blocked IP as `IP address 'x.x.x.x'`. The sync result panel and persistent `errorMessage` both regex-match this pattern and display two resolution options: whitelist the IP or configure a SOCKS5 proxy URL on the source repository.

**Why:** Replit's outbound IP (`8.231.159.59` as of June 2026) is not whitelisted on `integrumcorehrms.database.windows.net`. All 38 table syncs are skipped silently without the error surface.

**How to apply:**
- `syncResult.errors[]` and `(displayLake as any).errorMessage` both split on `\n` and check for `IP address '...'`
- Option A shown: whitelist in Azure Portal → SQL Server → Networking → Firewall rules
- Option B shown: set SOCKS5 proxy URL in Data Repository → Connection Settings
