---
"@krak-stack/registry": patch
---

Add typed Alchemy constructors and Effect input schemas for 62 built-in Kubernetes v1.35.0 resources under `@krak-stack/registry/providers/kubernetes`. Use Alchemy's existing workload resources for Deployment, Job, and CronJob.

Add a Kubectl SDK generated from all 110 commands and subcommands in the v1.35 reference under `@krak-stack/registry/providers/kubectl`, including local port forwarding and proxy managed by `alchemy dev`.
