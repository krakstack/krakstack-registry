# Adaptateurs HttpApi

À partir d’une seule `HttpApi` Effect, créez une interface en ligne de commande, fournissez des outils à un agent ou enregistrez-les sur un serveur MCP. Chaque adaptateur fonctionne indépendamment. Les exemples utilisent la même requête : `GET /books/b42?edition=2`.

| Adaptateur               | Résultat                                                             |
| ------------------------ | -------------------------------------------------------------------- |
| `HttpApiAdapter.layer()` | Un catalogue des opérations sélectionnées et un client HTTP généré   |
| `Cli.fromHttpApi()`      | `{ command, run }` pour `library books get-book b42 --edition 2`     |
| `Toolkit.fromHttpApi()`  | `{ toolkit, handlers }` pour appeler `books_getBook` depuis un agent |
| `Mcp.fromHttpApi()`      | Une couche qui enregistre `books_getBook` sur votre serveur MCP      |

<!-- service-setup -->

## Sélectionner les opérations avec HttpApiAdapter

Enregistrez l’exemple dans `library.ts`. Remplacez `api` par votre définition d’API et `baseUrl` par l’adresse de votre serveur. Conservez les exports dont vous avez besoin.

**Par défaut, toutes les opérations GET, POST, PUT, PATCH et DELETE documentées sont incluses.** L’exemple limite la sélection à une seule opération GET. `include` reçoit l’identifiant OpenAPI avant sa conversion en nom de commande ou d’outil.

Pour vérifier la sélection sans envoyer de requête, ajoutez ce code à `library.ts` :

```ts
const names = Effect.gen(function* () {
  const adapter = yield* HttpApiAdapter;
  return adapter.operations.map(({ name }) => name);
}).pipe(Effect.provide(adapterLayer));
```

Si votre API exige une authentification, remplacez `FetchHttpClient.layer` par un client qui fournit les identifiants. Contrôlez les autorisations sur le serveur. Utilisez des couches distinctes si la CLI et l’agent ont des droits différents.

## Exécuter une commande avec Cli

Pour Node, installez la version de `@effect/platform-node` compatible avec votre version d’Effect. Enregistrez ce point d’entrée dans `cli.ts` :

```ts
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { runCli } from "./library";

runCli(process.argv.slice(2)).pipe(
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
```

```sh
npx tsx cli.ts list
npx tsx cli.ts books get-book --help
npx tsx cli.ts books get-book b42 --edition 2
```

Utilisez une version de Node ou un exécuteur TypeScript configuré pour les imports du projet. `b42` remplace `:id` et la CLI convertit `--edition 2` en entier. Les en-têtes, les paramètres de requête et les champs de premier niveau du corps deviennent des options. Passez les objets et les tableaux en JSON. La CLI affiche les résultats en JSON et les flux en NDJSON. Utilisez `command` pour intégrer ces commandes à une CLI Effect existante.

## Fournir des outils à un agent avec Toolkit

`askLibrary` fournit les gestionnaires générés à `LanguageModel.generateText`. Ajoutez la couche de votre modèle :

```ts
import { Effect } from "effect";
import { askLibrary } from "./library";

const answer = askLibrary("Quel est le titre du livre b42, édition 2 ?").pipe(
  Effect.provide(modelLayer),
);
```

Le modèle peut appeler `books_getBook` avec les arguments suivants. Utilisez les types décodés : `edition` est un nombre.

```json
{ "params": { "id": "b42" }, "query": { "edition": 2 } }
```

Par défaut, les écritures de l’agent nécessitent une approbation. Configurez `needsApproval`, `strict` ou `transformResult` dans `Toolkit.fromHttpApi()`. Par exemple, utilisez `transformResult` pour masquer des champs sensibles avant de transmettre les résultats au modèle. La CLI ne demande pas de confirmation.

## Enregistrer les outils avec Mcp

`Mcp.fromHttpApi()` accepte les mêmes options que `Toolkit.fromHttpApi()` et enregistre les outils avec leurs gestionnaires. L’exemple utilise `McpServer.layerHttp` pour le transport. Ajoutez `mcpLayer` aux routes de votre serveur HTTP Effect :

```ts
import { Layer } from "effect";
import { mcpLayer } from "./library";

const routes = Layer.merge(applicationRoutes, mcpLayer);
```

Connectez un client MCP à `/api/mcp`. Après l’initialisation, `tools/list` doit inclure `books_getBook`. Appelez-le avec les mêmes arguments que l’agent :

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "books_getBook",
    "arguments": { "params": { "id": "b42" }, "query": { "edition": 2 } }
  }
}
```

**Les appels MCP ne passent pas par le contrôle `needsApproval` du modèle.** Une écriture enregistrée peut donc s’exécuter sans confirmation. Conservez `methods: ["get"]` pour un serveur en lecture seule. Authentifiez les clients MCP et autorisez chaque appel dans votre application. Ne transmettez jamais d’identifiants dans les arguments des outils.
