## Vue d’ensemble

`lint-format` installe la configuration du formateur Bun et d’Oxlint à la racine du projet.

## Fichiers inclus

- `bunfig.toml` — formatage sur 80 colonnes, tri des clés du manifeste de paquet et tri des classes Tailwind CSS
- `.oxlintrc.json` — configuration du projet qui étend `./oxlint.krakstack.json` et indique les chemins à ignorer
- `oxlint.krakstack.json` — configuration commune pour Effect, TypeScript et React
- `oxlint.plugin.mjs` — règles locales pour la portabilité, Effect et Effect UI HTML

## Règles de lint KrakStack

Le paquet et l’installation via shadcn activent les mêmes règles personnalisées. Les niveaux indiqués sont ceux par défaut. Utilisez le nom complet de la règle avec le préfixe `krak-stack/` dans les surcharges du projet et les commentaires de désactivation.

### Tous les fichiers, y compris les tests

- **Erreur — `krak-stack/no-runtime-globals`** signale les accès aux variables globales `process` et `Bun`, y compris `globalThis.Bun`. Lisez les paramètres avec `Config` et injectez les services propres à l’environnement. Par exemple, utilisez `Config.String("PORT")` pour lire une chaîne à la place de `process.env.PORT`.
- **Erreur — `krak-stack/no-runtime-imports`** signale les modules intégrés de Node comme `fs` et `node:path`, ainsi que `bun` et `bun:*`. La règle vérifie les imports, les réexportations, les imports dynamiques et les appels à la fonction globale `require`. Utilisez `FileSystem` et `Path` d’Effect dans le code partagé. Limitez les exceptions aux adaptateurs.
- **Avertissement — `krak-stack/require-suppression-reason`** signale les désactivations de diagnostics Oxlint, ESLint et TypeScript sans justification. Ajoutez `-- raison` après la règle de lint, indiquez la raison après `@ts-expect-error` ou expliquez-la à la ligne précédente.

```ts
// oxlint-disable-next-line krak-stack/no-runtime-imports -- Cet adaptateur Node crée le serveur HTTP.
import { createServer } from "node:http";
```

### Code applicatif et scripts

Ces règles couvrent les fichiers `.ts` et `.tsx` de `src/` et `packages/*/src/`, ainsi que les fichiers `.ts` de `scripts/`. Elles ignorent `components/effectcn/`, `components/ui/`, `paraglide/` et `*.generated.ts`.

- **Erreur — `krak-stack/require-openapi-annotations`** exige `title` et `description` pour les API et groupes Effect, et `summary` et `description` pour les points de terminaison. Enchaînez `.annotate()` ou `.annotateMerge(OpenApi.annotations({ ... }))` directement sur la définition. Les chaînes vides ou composées uniquement d’espaces sont refusées. La règle ignore les fichiers de test et de spécification ainsi que les groupes et points de terminaison dont l’annotation `OpenApi.Exclude` vaut `true`.

- **Erreur — `krak-stack/no-react-primitives-in-html`** signale les imports de composants React dans les vues HTML d’Effect UI, notamment les composants shadcn et les exports `/react` de KrakStack. Utilisez EffectCN ou l’export `/html` correspondant. Les imports de types seuls sont autorisés.
- **Avertissement — `krak-stack/prefer-effectcn`** signale les contrôles du kit utilisés sans leurs composants EffectCN correspondants. Dans les vues définies directement dans `Menu` et `Combobox`, la règle repère aussi les listes, les éléments de liste, les déclencheurs de menu, les champs de saisie et les groupes créés manuellement. Par exemple, remplacez `menu.list(h.div)` par `MenuList(h, menu)` de `@/components/effectcn/menu`. Les déclencheurs personnalisés de `Combobox`, les références aux composants pour les événements et `VirtualList` sont autorisés.
- **Avertissement — `krak-stack/prefer-effect-http`** signale les appels à la fonction globale `fetch()`. Utilisez `HttpClient` d’Effect et fournissez `FetchHttpClient.layer` au point d’entrée pour pouvoir remplacer le client dans les tests.
- **Avertissement — `krak-stack/prefer-schema-json`** signale les appels à `JSON.parse()`. Décodez le texte avec `Schema.decodeUnknownEffect(Schema.fromJsonString(MySchema))(text)` ou validez une réponse HTTP avec `HttpClientResponse.schemaBodyJson(MySchema)`.
- **Avertissement — `krak-stack/prefer-redacted-config`** signale les appels à `Config.String` et `Config.NonEmptyString` quand une clé littérale semble désigner un secret, comme `API_KEY` ou `DATABASE_PASSWORD`. Utilisez `Config.Redacted("API_KEY")` pour éviter de journaliser la valeur. La règle examine les noms : vérifiez séparément les clés définies dynamiquement.

### Traçage et journalisation

- **Erreur — `krak-stack/no-dynamic-span-names`** exige des noms littéraux dans `Effect.fn`, `withSpan`, `makeSpan`, leurs variantes avec portée et `useSpan`. Placez les valeurs propres à chaque requête dans des attributs de span sans données sensibles. Cette règle couvre le code applicatif et les scripts, sauf les tests et les spécifications.
- **Erreur — `krak-stack/require-named-effect-fn`** refuse les appels anonymes à `Effect.fn` dans les services. Utilisez `Effect.fn("Orders.create")(function* (input) { ... })`.
- **Erreur — `krak-stack/prefer-effect-fn`** signale les fonctions de service réutilisables qui renvoient directement `Effect.gen`, y compris avec `.pipe()`. Les fonctions de rappel en ligne, les fabriques `make` et `makeX` et les générateurs utilisant `Effect.withSpan` dans `.pipe()` sont exemptés. Réservez `Effect.fnUntraced` aux traitements fréquents ou déjà couverts par un span et documentez la raison.

Les deux règles de service couvrent les fichiers `.ts` de `src/services/`, `src/agent-examples/services/` et `packages/*/src/`, sauf les clients, les composants, les fichiers générés, les tests et les spécifications. Le préréglage traite aussi `effecttsgo/effect-fn-opportunity`, `effecttsgo/global-console` et `effecttsgo/global-console-in-effect` comme des erreurs. Utilisez `Effect.logInfo` ou `Effect.logError` pour les journaux applicatifs.

### Fichiers de test

- **Avertissement — `krak-stack/no-manual-effect-runtime-in-tests`** signale `Effect.runPromise`, `Effect.runSync`, leurs variantes `Exit` et `ManagedRuntime.make` dans les fichiers `.test.ts`, `.test.tsx`, `.spec.ts` et `.spec.tsx`. Utilisez `it.effect` de `@effect/vitest` et fournissez les couches de test avec `Effect.provide`.

### Autres vérifications

La configuration utilise également les restrictions intégrées d’Oxlint pour interdire les imports de Zod et `onDialectOrElse`. Utilisez `Schema` d’Effect et traitez chaque dialecte SQL explicitement avec `sql.onDialect`. Les [règles recommandées par Effect](https://effect.website/docs/v4/getting-started/devtools#oxlint) ajoutent des diagnostics fondés sur les types.

## Choix de configuration

- Exclut les outils installés pour les agents
- Configure le formateur intégré à Bun dans la section `[fmt]` de `bunfig.toml`, sans dépendance ni script supplémentaire
- Active `sortTailwindcss` pour les projets shadcn et Tailwind
- Désactive `eslint/require-yield`, car Effect utilise les générateurs comme langage de composition
- Active les variables globales de Vitest uniquement dans les fichiers de test

## Utilisation

Si vous utilisez `@krak-stack/registry`, vous pouvez charger la même configuration Oxlint depuis le paquet. Installez `oxlint@1.90.0`, `oxlint-tsgolint@7.0.2005` et `@effect/tsgo@0.63.0` comme dépendances de développement, exécutez `bunx effect-tsgo patch --oxlint` et utilisez ce fichier `oxlint.config.ts` :

```ts
export { default } from "@krak-stack/registry/oxlint";
```

Le paquet expose aussi le module à l’adresse `@krak-stack/registry/oxlint/plugin`. Pour installer les fichiers modifiables et les réglages du formateur Bun, utilisez l’élément du registre ci-dessous.

Utilisez Bun 1.4.4 ou une version ultérieure. Installez l’élément du registre :

```bash
bunx shadcn@latest add @krak-stack/lint-format
bunx effect-tsgo patch --oxlint
```

Appliquez le correctif après chaque installation des dépendances, par exemple dans `prepare`. Si vous avez déjà un fichier `bunfig.toml`, fusionnez sa configuration avec la section `[fmt]` fournie sans remplacer les autres réglages.

Ajoutez `"lint": "oxlint"` aux scripts de `package.json`. Pour un projet existant, remplacez les règles en double par `"extends": ["./oxlint.krakstack.json"]`. Conservez les surcharges locales et `ignorePatterns` dans `.oxlintrc.json`, car Oxlint n’hérite pas des chemins à ignorer.

Lors des mises à jour avec shadcn, acceptez le remplacement de `oxlint.krakstack.json` et de `oxlint.plugin.mjs` ensemble. Refusez le remplacement de vos fichiers locaux `.oxlintrc.json` et `bunfig.toml`.

Formatez avec Bun :

```bash
bun fmt
```

Lancez les vérifications localement ou en intégration continue :

```bash
bun fmt --check
bunx oxlint
```
