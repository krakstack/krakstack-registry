# ClamAV

Use `@krak-stack/registry/clamav` to scan files from a server or worker. The client works without Assets, PostgreSQL, or a workflow engine. It sends file bytes to a private [`clamd` socket](https://docs.clamav.net/manual/Usage/ClamdProtocol.html#instream), not to an HTTP API. The daemon does not need access to your object storage.

## Connect a backend

Run `clamd` on a private network and allow only the servers or workers that need to scan files to connect. Set `CLAMAV_HOST` to the daemon's private hostname and `CLAMAV_PORT` if it differs from `3310`. ClamAV's TCP socket has no authentication or encryption. Do not expose it publicly or call it from the browser.



In production, provide the layer once to your server or worker runtime so calls share its concurrency limit. Provide `ClamAVTransport` with `BunSocket.makeNet` from `@effect/platform-bun` or `NodeSocket.makeNet` from `@effect/platform-node`. The scanning service itself does not choose a runtime. Use `ClamAV.layerWith({ host, port })` for explicit configuration or `ClamAV.layerTest({ scan, ping })` to inject test behavior.

## Handle verdicts and errors

| Result | What it means |
| --- | --- |
| `Clean` | The daemon reported no detection. This does not guarantee that the file is safe or that every embedded object was inspected. |
| `Detected` | The daemon reported a finding and returned a `signature`. Do not release the file. |
| `Unscannable` | The input is empty or over the client limit, or the daemon reported a recognized size, scan limit, or encryption condition. Keep the file private. |
| `ClamAVError` | The scan did not return a usable verdict. Reasons: `Unavailable`, `Timeout`, `InvalidReply`, or `ScanFailed`. Never treat an error as `Clean`. |

The client defaults to **100 MiB**, two concurrent scans per layer and a 60-second scan deadline. Configure `ClamAV.layerWith({ host, port, maxScanBytes, timeoutSeconds })` or set `CLAMAV_MAX_SCAN_BYTES` and `CLAMAV_TIMEOUT_SECONDS`. The built-in `scanStream({ stream, byteSize })` sends one INSTREAM request in frames of up to 64 KiB and checks the byte count. The daemon and engine can impose stricter limits. Check `StreamMaxLength`, `MaxFileSize` and `MaxScanSize`, enable alerts on exceeded limits and verify actual scan coverage before increasing the limit. `ping()` checks connectivity only.

The client does not quarantine, retry, delete, or publish files. Keep files private until your policy allows release, and release only the exact bytes that were scanned. For presigned uploads and durable retries, use the [Assets scan workflow](/docs/assets#scan-uploads-before-publication).
