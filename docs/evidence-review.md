# Reviewing saved evidence

Use Node 22.19 or later from the repository root. No dependencies, network connection, API key or Kali installation are required for this command.

```sh
npm run --silent evidence:review -- curl /path/to/headers.txt
npm run --silent evidence:review -- windows /path/to/version.txt
npm run --silent evidence:review -- nmap /path/to/saved-report.txt
npm run test:evidence
```

Use a regular file up to 8 MiB. The command prints a JSON summary to stdout. Keep originals and summaries in a private location outside the repository. Record the asset identifier, capture time, source and reviewer separately. A SHA-256 digest identifies the exact input bytes. It cannot authenticate the source.

- `curl` accepts a response header dump, including a chain separated by blank lines. Exclude verbose logs and bodies. Review the final status before interpreting the allowlisted header names. An error page can have a different policy from a successful page. Header presence alone cannot establish policy effectiveness.
- `windows` accepts text with one full 10.0 build. Verify the device, release, servicing channel and installed update against the Microsoft advisory. Standard updates and Hotpatch can use different build numbers for the same fix.
- `nmap`, `whatweb`, `nikto` and `sslscan` only fingerprint saved reports. These source labels are supplied by the reviewer. The command never executes tools, interprets their findings, uploads reports or writes to the vault.

## Catalog results

`kev_check` matches a complete product label or an exact vendor and product pair. It ignores case and treats spaces, hyphens and underscores as equivalent. Aliases, grouped products and version suffixes can cause missed matches. A zero count leaves exposure unknown.

Both `kev_check` and `cve_lookup` keep reference information in the tool output and return no asset findings. Check advisories against inventory and update history before opening a remediation ticket. These changes do not rewrite past records or control independent model assertions.
