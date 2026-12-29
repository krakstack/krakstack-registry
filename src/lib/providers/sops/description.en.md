Install the `sops` CLI on the deployment machine and give it access to the decryption key. Keep the key outside the repository. Paths are relative to the deployment working directory.

Add `Sops.File("secrets/shared.enc.json")` to the stack's `secrets` list. `File` detects `.json`, `.yaml`, `.yml`, `.ini`, `.env` and `.dotenv`. For other filenames, choose the format explicitly. Every provider accepts a path or a callback that selects a file by stage.

- `Yaml` and `Json` preserve nested mappings and lists. Use a single document with a mapping at its root. SOPS converts only the first YAML document to JSON.
- `Ini` exposes sections as nested keys. Unsectioned values are under `DEFAULT`. Read `database.password` with `Config.Redacted("password").pipe(Config.nested("database"))`.
- `DotEnv` uses Effect's dotenv parser.
- `Sops.Binary("client.enc.bin", "CLIENT_BASE64")` exposes the decrypted bytes as one Base64 string. Always choose a key explicitly for binary files.

Alchemy loads every listed file during planning and deployment, even when the shell supplies overrides.

Read sensitive values with `Config.Redacted`. Later providers take precedence, and Alchemy checks process environment variables last by default. The provider reads decrypted data in memory without setting environment variables or writing a plaintext file.

If loading fails, check the path, the `sops` executable on `PATH`, and the deployer's decryption permissions. The provider suppresses CLI diagnostics because they can contain secret values.
