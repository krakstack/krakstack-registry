Install the `sops` CLI on the machine running Alchemy and give it access to the decryption key. Keep the key outside the repository. Encrypt a dotenv file with SOPS and keep the `.env` extension, for example `secrets/production.enc.env`.

Add `Sops.DotEnv("secrets/production.enc.env")` to the stack's `secrets` list or select a file by stage. Paths are relative to the deployment working directory. Alchemy loads the file during planning and deployment, even when the shell supplies overrides.

Read sensitive values with `Config.Redacted`. Later providers take precedence, and Alchemy checks process environment variables last by default. The provider reads decrypted data in memory without setting environment variables or writing a plaintext file.

If loading fails, check the path, the `sops` executable on `PATH`, and the deployer's decryption permissions. The provider suppresses CLI diagnostics because they can contain secret values.
