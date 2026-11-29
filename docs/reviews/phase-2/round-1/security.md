# Security and privacy · phase 2 · round 1
Score: 9/10. Nothing Blocking. Electron hardening unchanged; new preload API narrow (ids, indexes, bytes only); input checks solid (isScanId, size limits, lstat); no API key; env cleaned; only line pictures / song text leave the PC.

## Polish
1. scanArgs.ts, simplifyArgs.ts, check.ts: the Claude calls still load Bar's own Claude Code settings/MCP. Add `--strict-mcp-config`, `--setting-sources project`, `--disable-slash-commands`; confirm sign-in still works on Bar's PC; extend arg tests.
2. check.ts: the "Claude ready" check uses `--tools Read` in the shared temp folder. Use `--tools ""` or a private folder.
3. pdfPages.ts:91-101: pass `isEvalSupported: false` and `enableXfa: false` to pdf.js `getDocument`; add a test.
4. A scan and a simplify run use separate locks, so two Claude processes can run at once. One shared "Claude is busy" lock with a plain reply.
