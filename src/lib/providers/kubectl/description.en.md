# Kubectl

Use `@krak-stack/registry/providers/kubectl` for typed kubectl commands in an
Alchemy stack. The SDK discovers all 110 documented commands and subcommands
in the pinned [kubectl v1.35 reference](https://v1-35.docs.kubernetes.io/docs/reference/kubectl/generated/).
Install `kubectl` on the machine running Alchemy. The examples use Alchemy
2.0.0-beta.88 and a POSIX shell.

The example opens a loopback-only tunnel to the Service `web` in `default`.
With `alchemy dev`, Alchemy waits for the local port before resolving `url`
and stops the tunnel when the dev session ends.

<!-- service-setup -->

## Commands

`PortForward` and `Proxy` run as loopback-only `Command.Dev` resources.
Choose a fixed local port from 1 to 65535.

Other commands run as `Command.Exec`, with a five-minute default timeout.
They run again when their command inputs change. Set `memo: false` to run
on every reconciliation, or use `memo: { include: ["manifests/**"] }` to also
track local files that the command reads.

Alchemy logs command output. `CreateToken` requires an `outputFile` and
writes its token there with owner-only permissions, without logging it.
The parent directory must exist. A failed command leaves any previous token
file intact. Use an interactive terminal for commands that need a TTY.

Supply positional arguments individually in `args`. In `flags`, use long
option names without `--`. For commands that accept a second command after
`--`, such as `Exec` and `Run`, put those tokens in `commandArgs`. Use `after`
to wait for an upstream Alchemy output.

Connection flags such as `context`, `namespace`, and `kubeconfig` are available
where kubectl supports them. Use kubeconfig for authentication. Installed
kubectl plugins are outside the pinned reference.

Use the [Kubernetes provider](/en/docs/provider-kubernetes) to declare manifests.
