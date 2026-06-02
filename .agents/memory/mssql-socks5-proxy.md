---
name: MSSQL SOCKS5 proxy
description: How to tunnel mssql connections through a SOCKS5 proxy using the tedious connector callback.
---

## Rule
When `cfg.proxyUrl` is set on an MSSQL data repository, `queryMsSqlDb` routes the connection through the SOCKS5 proxy via the `connector` option on the `mssql.ConnectionPool` config. The `socks` npm package is used (`SocksClient.createConnection` callback form).

**Why:** Replit's outbound IP changes; Azure SQL requires whitelisting. A SOCKS5 proxy gives a fixed IP so the firewall rule only needs to be set once.

**How to apply:**
- `parseSocksProxy(url)` parses `socks5://[user:pass@]host:port`
- `poolConfig.connector = (_opts, callback) => SocksClient.createConnection({...}, (err, info) => callback(err, info?.socket))`
- The `connector` uses the callback form (not Promise) because tedious expects `(options, callback)`
- `proxyUrl` is stored in `connectionConfig` (jsonb) — no schema migration needed
- Frontend: both create and edit forms have a "SOCKS5 Proxy URL" input below the SSL toggle; `buildConnCfg()` spreads `proxyUrl` into the payload only when non-empty
- `/api/system/outbound-ip` endpoint hits ipify.org to show current outbound IP in UI
