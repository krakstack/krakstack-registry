# Package releases

Changesets manages versions and release notes for these independently versioned
packages:

| Package                     | Directory                |
| --------------------------- | ------------------------ |
| `@krak-stack/registry`      | `packages/registry`      |
| `@krak-stack/notifications` | `packages/notifications` |

Pushing a registry version bump to `main` publishes `@krak-stack/registry` to npm.
Notifications releases remain manual. The private site is never published.

## Record changes

From the repository root, run:

```sh
bun run changeset
```

Select the affected package or packages, choose patch by default,
and describe the consumer-facing changes. Commit the generated Markdown file
with the implementation. Do not manually bump package versions.

A changeset can cover several packages. Unrelated packages do not need to be
released together. Changesets only coordinates dependencies declared with the
`workspace:` protocol; existing published-version pins remain unchanged.

Registry source and metadata changes still require `bun run registry:build` as
described in `PROJECT_AGENTS.md`. Changesets does not replace that build.

## Prepare a release

```sh
bun run changeset status
bun run version:packages
bun install
```

Versioning consumes pending changesets, updates the affected package manifests,
and creates or updates a `CHANGELOG.md` in each affected package. Review and commit
the versions, changelogs, and `bun.lock` together with the release changes.

Until those changes are committed, `changeset status` may report changed packages
without changesets. Do not add another bump or an empty changeset to silence that
warning; review and commit the prepared release instead.

The initial setup does not bump versions or reconstruct historical changelogs.
Package changelogs start with the first release prepared through Changesets.

## Publish the registry

Review the release commit before merging it into `main`. The
[Publish registry workflow](../.github/workflows/registry-release.yml) checks
that the stable version increased, runs the registry build and import checks
through `prepack`, and dry-runs the tarball. A separate job publishes that
same tarball with provenance.

To retry or publish a version already prepared on `main`, choose **Actions →
Publish registry → Run workflow** on `main`. This packages the current branch
contents. If npm's `latest` already matches, the workflow skips publishing.

The npm trusted publisher for `@krak-stack/registry` uses `krakstack/registry`,
workflow `registry-release.yml`, and GitHub environment `npm-registry` restricted
to `main`. Keep these settings in sync if renaming them. No npm token is needed.

## Publish notifications manually

From `packages/notifications`:

```sh
bun publish --dry-run --access public
bun publish --access public
```

Run the dry run first and inspect the package contents. Notifications requires
`TEST_DATABASE_URL` for its `prepack` release checks. Never substitute
`DATABASE_URL` for the test database.

Publish only the packages whose versions changed. If a release introduces a
dependency on another newly versioned workspace package, publish that dependency
first. Bun resolves `workspace:` dependencies into publishable version ranges.

Each generated changelog is tracked in Git and included in the npm package.
npmjs.com does not automatically display it as a release-notes page. Optional Git
tags can use `<package-name>@<version>`; no GitHub Release is created automatically.
