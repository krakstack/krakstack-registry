## Description

Stockez et servez des fichiers par organisation. Vous pouvez les analyser avant publication ou indexer les documents pour rechercher des passages. Utilisez un stockage compatible S3, comme Cloudflare R2, avec PostgreSQL, MySQL 8.4 ou SQLite (y compris D1).

L’exemple ci-dessus utilise ClamAV et Xberg. Installez `@xberg-io/xberg@1.0.14` pour l’indexation avec Xberg. Docling nécessite une instance Docling Serve et un client HTTP Effect. Le client navigateur et les composants n’ont pas besoin des dépendances serveur.

## Choisir les analyseurs et le moteur d’indexation

Passez les analyseurs et le moteur d’indexation à la même couche. Les deux options sont facultatives.

| Configuration | Comportement |
| --- | --- |
| `Assets.layer` | Stocke et sert les fichiers originaux. |
| `Assets.layerWith({ scanners: [scanner] })` | Analyse les fichiers avant publication. Avec plusieurs analyseurs, chacun doit approuver le fichier. |
| `Assets.layerWith({ processor: XbergProcessing.layer })` | Indexe les documents avec Xberg. |
| `Assets.layerWith({ processor: DoclingProcessing.layerWith({ baseUrl }) })` | Indexe les documents avec Docling Serve. |

### Choisir la base de données et le stockage

Fournissez un `SqlClient` Effect qui convertit les noms des requêtes en snake case et ceux des résultats en camel case. Utilisez `@effect/sql-pg`, `@effect/sql-mysql2`, `@effect/sql-sqlite-bun`, `@effect/sql-sqlite-node` ou `@effect/sql-d1`. Pour PostgreSQL, définissez `transformJson: false`. PostgreSQL prend en charge la recherche plein texte en français et en anglais. MySQL et SQLite recherchent le texte littéral dans les passages et les titres avec la fonction `lower()` de la base de données.

Installez `@distilled.cloud/s3@1.0.0-rc.24` sur le serveur. `Assets.layerS3(config)` accepte `bucketName`, `region`, `accessKeyId`, `secretAccessKey` et, en option, `endpoint` et `sessionToken`. Cette couche fournit le client HTTP. Pour le renouvellement des clés, utilisez `Assets.layerWith` avec un fournisseur d’identifiants Effect.

Avec Alchemy sur Cloudflare Workers, récupérez les identifiants à l’exécution :

```ts
import * as Cloudflare from "@alchemy.run/cloudflare";
import { Assets } from "@krak-stack/registry/assets";

// À la configuration du Worker, avec le compartiment déclaré dans la pile :
const credentials = yield* Cloudflare.R2.S3Credentials(Uploads, {
  access: "read-write",
});

// Dans le gestionnaire de requêtes, avant de fournir la couche SQL :
const assets = Assets.layerS3(yield* credentials);
```

### Choisir le mode de téléversement

`maxUploadBytes` vaut 100 Mio par défaut. Les deux modes acceptent jusqu’à 5 Go. Au-delà de 100 Mio, chaque analyseur configuré doit implémenter `scanStream({ stream, byteSize })` et lire le fichier entier avant de renvoyer `Clean`. Vérifiez les limites de chaque analyseur avant de relever le plafond.

```ts
Assets.layer({ mode: "direct", maxUploadBytes: 5_000_000_000, partSize: 8 * 1024 * 1024 });
```

Passez les mêmes options en deuxième argument à `Assets.layerS3(config, options)`. Pour les PUT présignés, `Content-Length` doit correspondre à la taille déclarée. Le navigateur définit cet en-tête automatiquement lors de l’envoi d’un `File`.

- `Assets.layer({ mode: "presigned" })` est le choix par défaut. Définissez `partSize` ou augmentez `maxUploadBytes` au-delà de 100 Mio pour activer le téléversement multipartie. Le navigateur demande une URL PUT présignée pour chaque partie. La route de finalisation assemble le fichier et vérifie son contenu en flux. Autorisez PUT depuis l’origine de votre application dans la configuration CORS du compartiment.
- `Assets.layer({ mode: "direct" })` envoie les fichiers via l’API Assets authentifiée. Indiquez `partSize` en octets, entre 5 Mio (par défaut) et 16 Mio. Au-delà de cette taille, le client calcule les empreintes et envoie les parties une à une, avec deux nouvelles tentatives à intervalles croissants en cas d’échec temporaire. Le Worker vérifie chaque partie avec SHA-256 et demande à S3 de les assembler via Distilled. Les empreintes multiparties sont stockées sous la forme `sha256-parts-v1:<partSize>:<digest>`, où `digest` est le SHA-256 des empreintes hexadécimales minuscules concaténées.

Planifiez `assets.cleanupExpiredUploads({ organizationId })` pour chaque organisation, même inactive. Chaque exécution traite jusqu’à 16 demandes expirées, conserve les objets publiés et reprend les suppressions qui ont échoué. Chaque nouveau téléversement tente aussi de nettoyer une demande expirée. Configurez le compartiment pour annuler les téléversements multiparties incomplets après 24 heures. N’appliquez aucune expiration globale au préfixe des objets multiparties.

Avec des identifiants statiques, utilisez `Assets.layerS3(config, { mode: "direct" })`. Les deux modes utilisent la même configuration S3, le même client navigateur et le même workflow de finalisation. En mode direct, le PUT nécessite la session initiale sur la même origine. L’API Assets authentifiée diffuse les aperçus et accepte une plage d’octets par requête. Les fichiers SVG et les formats sans aperçu sont téléchargés en pièces jointes. En mode présigné, les aperçus redirigent vers des URL GET présignées. Dans les deux modes, `?download=1` renvoie une pièce jointe via l’API. Gardez le compartiment privé et excluez les identifiants et les URL signées des journaux. Les URL signées sont réutilisables pendant 15 minutes.

Pour D1, passez `{ sqliteTransactions: "atomic-batch" }` en deuxième argument à `Assets.layerS3`. Consultez l’[exemple R2](https://github.com/krakcons/krakstack/blob/main/docs/assets.md#cloudflare-r2).

### Monter l’API HTTP

Montez `assetRoutes` dans votre routeur. Fournissez PostgreSQL, les identifiants S3, un client HTTP Effect, un `WorkflowEngine` et un `ClamAVTransport` pour l’analyseur de l’exemple. Le middleware d’authentification doit fournir un `CurrentActor` vérifié.

Pour utiliser l’API HTTP sans indexation, remplacez `assetWorkflowsLayer` par `assetUploadScanWorkflowLayer`. La finalisation des téléversements HTTP utilise ce workflow même si aucun analyseur n’est configuré. Consultez le [guide d’exploitation d’Assets](https://github.com/krakcons/krakstack/blob/main/docs/assets.md#service-wiring) pour configurer PostgreSQL et S3.

## Connecter un client navigateur

```ts
// assets-client.ts — créez un runtime partagé pour l’API de même origine.
import { AssetsClient } from "@krak-stack/registry/assets/client";
import { makeAssetLibraryRuntime } from "@krak-stack/registry/assets/commands";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";

const assetsClientLayer = AssetsClient.layer().pipe(
  Layer.provide(FetchHttpClient.layer),
);
export const runtime = makeAssetLibraryRuntime(assetsClientLayer);
```

Passez `runtime` et les droits `access` de la session active au [sélecteur de fichiers](/fr/docs/asset-input) ou au [tableau de fichiers](/fr/docs/asset-table) React. Utilisez une clé `scopeKey` non secrète par couple acteur-organisation et appelez `runtime.dispose()` lorsque le runtime n’est plus utilisé. Pour Effect UI HTML, fournissez `assetLibraryLayer` avec la couche `AssetsClient`. Les deux guides expliquent aussi comment fournir vos propres fichiers sans API HTTP.

## Autorisations

Dans le navigateur, `access` détermine uniquement ce que l’interface affiche. L’API vérifie l’acteur et l’organisation à chaque requête.

**Autorisations par défaut** (`Assets.apiLayer()`), affichées avec le [tableau des autorisations](/fr/docs/access-table) :

{{assets-access-table}}

Ces droits s’appliquent au sein de l’organisation vérifiée. Le droit de lister les fichiers ne donne pas accès à leurs URL.

`.merge(AssetsAccess)` ajoute les droits intégrés d’Assets aux rôles de même nom sans remplacer leurs droits existants ni importer de nouveaux rôles. Les autres rôles ne reçoivent aucun droit supplémentaire, sauf si vous indiquez une correspondance. Utilisez `null` pour exclure un rôle de même nom. La fusion ne modifie pas les droits des clés API existantes ; utilisez `fromMatrix(...)` pour qu’Assets continue de vérifier les droits dont ces clés disposent déjà. Toute opération omise de la matrice est refusée.

## Référence de l’API HTTP

`@krak-stack/registry/assets/api` exporte le contrat HttpApi typé. Votre application peut activer les routes avec `Assets.apiLayer` et fournir sa propre authentification et ses autorisations. Cette référence décrit le contrat; le site du registre n’exécute pas les opérations sur les fichiers.

[Ouvrir la référence en pleine page](/api/assets/docs) · [Spécification OpenAPI (JSON)](/api/assets/openapi.json)

{{assets-api-reference}}

## Responsabilités et sécurité

| Le package gère                                                                                    | L'application gère                                                                                      |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Les tables des fichiers, les jetons de transfert et le journal des migrations | Le provisionnement de la base, les secrets, les sauvegardes et la politique de rétention |
| Le stockage des objets, la vérification des fichiers, l'extraction, l'indexation et la recherche | La configuration du compartiment, les dépendances natives Xberg et la configuration du moteur de workflows |
| Les entrées de service limitées à une organisation, les schémas Effect et une API HTTP facultative | L’authentification, les autorisations, le périmètre fiable organisation/acteur et les outils des agents |

Fournissez un `CurrentActor` vérifié pour chaque requête avec `@krak-stack/registry/access`. Ne faites jamais confiance à l’identité ou à l’organisation transmises par le navigateur. `Assets.apiLayer()` utilise les droits intégrés d’`AssetsAccess` ; `AssetsAccess.fromMatrix(...)` permet d’utiliser les droits existants de votre projet. Assets ne configure pas l’authentification. Importez `AssetsAccess` depuis `@krak-stack/registry/assets/access` si vous n’avez besoin que des autorisations, et les schémas de ressources depuis `@krak-stack/registry/assets/schema`.

Configurez le client SQL pour convertir les noms des requêtes en snake case et ceux des résultats en camel case, avec `transformJson: false`. Lister, télécharger et supprimer des fichiers ne nécessite pas de moteur. Le traitement et l’analyse des fichiers utilisent le `WorkflowEngine` de l’application ; `Assets.layer` ne démarre pas de moteur. Gardez le runtime composé actif dans le serveur ou le worker. Consultez le [guide de la couche de workflows](/docs/workflow-layer) pour le modèle de moteur partagé.

## Importer une archive ZIP

Utilisez `multiple` et `zipMode="ask"` sur `AssetInput` pour proposer un choix
lors de la sélection d’un ZIP. Le serveur accepte `preserve` et `package`.
Limitez ces modes avec `zipModes` dans la couche Assets.

- `preserve` (par défaut) conserve le ZIP téléchargeable avec les contrôles habituels.
- `extract` décompresse le ZIP dans le navigateur en mode multiple. Vérifiez
  la liste et retirez les fichiers inutiles avant de confirmer. Chaque fichier
  est téléversé indépendamment sous son propre nom avec les contrôles, analyses
  et reprises habituels. Le ZIP reste local. Les ZIP imbriqués sont refusés.
- `package` conserve un seul ZIP. Utilisez `assets.readZipFolder({ organizationId, assetId })`
  pour obtenir tous les fichiers et dossiers ou `assets.openPackageFile({ organizationId,
  assetId, path: "images/cover.png" })` pour lire un fichier. Chaque appel lit et
  vérifie l’archive. Contrôlez les droits de lecture dans l’application et servez le contenu
  actif, comme les pages HTML, depuis une origine distincte.

`package` exige des analyseurs. L’archive et chaque fichier doivent
réussir l’analyse avant publication. Les archives imbriquées restent des fichiers.
Limites : 16 Mio compressés, 32 Mio décompressés, 4 096 entrées, 32 segments par
chemin et 256 fichiers pour `extract`. Les entrées doivent être stockées sans
compression ou utiliser DEFLATE. Les entrées chiffrées, les liens, les chemins
dangereux et les conflits de noms entraînent le rejet de l’import.

## Analyser les fichiers avant publication

Passez les couches d’analyse à `Assets.layerWith({ scanners: [...] })`. Chaque analyseur configuré doit renvoyer `Clean` avant la publication. L’[exemple d’utilisation](#utilisation) utilise le [client ClamAV](/docs/clamav) et enregistre les deux workflows avec `assetWorkflowsLayer`. Pour appeler directement le service avec l’analyse activée :

1. Appelez `beginUpload({ organizationId, createdBy, payload })`, puis envoyez le fichier par PUT à l’URL retournée avec le type de contenu indiqué.
2. Après le succès du PUT, appelez `queueUploadScan({ organizationId, createdBy, payload })` avec les données de finalisation, dont `uploadToken`. Assets vérifie que l'objet en quarantaine existe avant de lancer `FinalizeAssetUploadV1`. Le worker vérifie sa taille réelle et son empreinte avant l'analyse. Une nouvelle tentative à l'identique rejoint le même workflow ; utilisez un nouveau jeton si les données changent.
3. Une fois la demande acceptée, interrogez `getUploadScan({ organizationId, createdBy, uploadToken })` avec le même acteur authentifié. Le moteur ne renvoie aucun résultat tant que le workflow n'est pas terminé ou si le jeton est inconnu : dans les deux cas, l'état est `pending`, sans identifiant de fichier. Affichez l'état d'analyse séparément de la progression du téléversement et de l'extraction.

| État                        | Action de l'application                                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pending`                   | Indiquez que le fichier attend une analyse ou qu'elle est en cours. Gardez le fichier privé pendant les nouvelles tentatives.                                            |
| `published`                 | Le fichier a été publié. Utilisez l'`assetId` pour le téléchargement si le fichier existe encore. La publication n'attend ni la planification ni la fin de l'extraction. |
| `rejected` ou `unscannable` | Ne proposez pas le téléchargement. Demandez un fichier sûr que le service peut analyser.                                                                                 |
| `invalid`                   | Les octets en quarantaine ne correspondent plus au téléversement, ou le fichier à remplacer a changé ou a été supprimé. Vérifiez la cible avant de recommencer.          |
| `failed`                    | Toutes les tentatives ont échoué. Corrigez le problème avant de lancer un nouveau téléversement.                                                                         |

Le worker vérifie la taille et l'empreinte SHA-256, analyse ces octets et n'écrit que ces mêmes octets sous une clé contrôlée par le serveur. La clé `scan-staging/`, accessible en écriture depuis le navigateur, n'est jamais utilisée pour le téléchargement ni l'extraction. Le workflow supprime l'objet temporaire à la fin du traitement, y compris si le fichier est rejeté ou si toutes les tentatives ont échoué. Appliquez une règle d'expiration **à ce préfixe uniquement** (sept jours, par exemple) pour supprimer les fichiers abandonnés, ceux dont la suppression a échoué et ceux mis en ligne avec une URL de téléversement encore valide. En cas de remplacement, le fichier existant reste en service jusqu'à la publication du nouveau.

La couche avec analyse refuse `completeUpload`. En cas de panne, suspendez les téléversements. Les fichiers existants ne sont pas réanalysés. Avant le déploiement, vérifiez les formats acceptés et la limite configurée avec le démon qui sera utilisé, puis confirmez qu'une panne laisse les fichiers privés.

## Migrations et suppression sécurisée

Assets exécute les migrations en attente avant d’exposer le service. Le moteur de workflows suit les tentatives d'analyse. Assets inscrit la publication dans `asset_upload_publications`, dans la même transaction que l'écriture du fichier en base. Cette trace subsiste après la suppression pour qu'une reprise du workflow ne recrée pas le fichier. Un échec de migration empêche l'initialisation. Le package utilise son propre journal `asset_migrations`. PostgreSQL sérialise les démarrages concurrents avec un verrou consultatif transactionnel.

Pour un rôle SQL d'exécution restreint, exécutez `migrateAssets` depuis `@krak-stack/registry/assets/migrations` avec un client autorisé à migrer, puis utilisez `Assets.layerWithoutMigrations(options)`.

Référencez les fichiers depuis les tables applicatives avec des clés étrangères `ON DELETE RESTRICT`. PostgreSQL empêche la suppression d'un fichier référencé, y compris lors d'écritures concurrentes ; le service convertit cette violation en `AssetInUse`. Les traitements et fragments sont supprimés en cascade. L'objet S3 est supprimé après validation de la transaction : un échec du stockage peut laisser un objet orphelin à nettoyer.

## Traitement des documents

Les fichiers sont vérifiés selon leur taille et leur empreinte SHA-256. Les documents pris en charge sont traités par `ProcessAssetDocumentV2`, avec des activités d'extraction et de persistance versionnées. Xberg est appelé directement pour produire du Markdown et des fragments respectant la structure, avec le contexte des titres et la provenance disponible en pages et octets. L'insertion des fragments et la validation du traitement sont atomiques et idempotentes.

| Valeur par défaut           | Limite                    |
| --------------------------- | ------------------------- |
| Taille du fichier téléversé | 100 Mio                   |
| Entrée de l'extraction      | 20 Mio                    |
| Texte extrait               | 20 Mio                    |
| Extractions simultanées     | 2 par instance du service |
| Délai Xberg                 | 30 secondes               |

Une extraction trop volumineuse échoue explicitement au lieu d'enregistrer un texte tronqué comme résultat réussi. Les images et vidéos peuvent être téléversées, mais ne sont pas automatiquement soumises à l'OCR ou à la transcription. Déployez les bibliothèques natives Xberg et les modèles OCR facultatifs nécessaires à votre configuration.

Omettez le moteur de traitement pour stocker les fichiers sans les indexer. Personnalisez Xberg avec `XbergProcessing.layerWith(...)` :

```ts
const assetsLayer = Assets.layerWith({
  processor: XbergProcessing.layerWith({
    processorVersion: 5,
    maxOutputBytes: 30 * 1024 * 1024,
    extraction: { extractionTimeoutSecs: 60 },
  }),
});
```

Incrémentez `processorVersion` lorsque les paramètres d'extraction ou la sémantique du résultat changent : les traitements réussis et échoués sont mis en cache par identité d'entrée et version. La version par défaut est **4**.

## Rechercher, puis lire les passages

Appelez les méthodes du service depuis des handlers authentifiés ou des outils d'agent sélectionnés explicitement :

| Méthode                                                                                           | Objectif et limites                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getOverview({ organizationId, assetId, outlineOffset? })`                                        | État, `processingId` courant, taille en octets, nombre de fragments et jusqu'à 50 plages de titres ; poursuivez avec `nextOutlineOffset`.                                          |
| `searchChunks({ organizationId, assetId, processingId, query, language, offset?, headingPath? })` | Jusqu'à 8 extraits classés avec numéros de fragments et provenance ; poursuivez avec `nextOffset`. Langue : `en` ou `fr`.                                                          |
| `readChunks({ organizationId, assetId, processingId, ordinals, includeNeighbors? })`              | De 1 à 4 numéros sélectionnés, avec éventuellement leurs voisins immédiats, dédupliqués et dans l'ordre du document. Au-delà de 128 Kio de texte, la lecture échoue explicitement. |

Par exemple, définissez une opération Effect et fournissez `Assets` à la frontière applicative :

```ts
import { Assets } from "@krak-stack/registry/assets";
import { Effect } from "effect";

const findPassages = Effect.fn("findPassages")(function* (input: {
  organizationId: string;
  assetId: string;
}) {
  const assets = yield* Assets;
  const overview = yield* assets.getOverview(input);
  if (overview.status !== "completed" || overview.processingId === null) return;
  const scope = {
    ...input,
    processingId: overview.processingId,
  };
  const results = yield* assets.searchChunks({
    ...scope,
    query: "conditions annulation",
    language: "fr",
  });
  const first = results.hits[0];
  if (first) {
    return yield* assets.readChunks({
      ...scope,
      ordinals: [first.ordinal],
      includeNeighbors: true,
    });
  }
});
```

Les documents en attente, en cours, échoués ou non pris en charge ont des états explicites. Attendez la fin du traitement avant de rechercher ; un traitement incomplet n'est pas un document vide. Si la lecture dépasse le budget, demandez moins de passages au lieu de tronquer la réponse.

La recherche utilise les index plein texte anglais/français de PostgreSQL : elle est **lexicale, ni sémantique ni multilingue**, sans embeddings ni service vectoriel externe. Recherchez dans la langue du document et reformulez les requêtes sans résultat ; l'absence de résultat ne prouve pas l'absence d'information. Les contenus identiques sous un même titre sont dédupliqués et le classement favorise la diversité des sections.

Pour un travail global comme la création d'un cours, établissez un plan de couverture à partir des titres, recherchez les sources de chaque sujet et vérifiez la couverture avant de rédiger. Sans titres, inspectez des plages représentatives de fragments et élargissez les requêtes. Ne parcourez pas tous les fragments par défaut. Les pièces jointes d'une conversation doivent fournir des métadonnées, pas des aperçus bruts du texte.

Si l'utilisateur demande explicitement chaque fragment, procédez par lots bornés et conservez la progression et les notes de couverture entre les lots. Ne prétendez pas avoir tout couvert si les limites des outils, des réponses ou du contexte l'empêchent. L'attente automatique et la reprise des conversations relèvent de l'application, pas du package.

## Références périmées et provenance

Chaque opération vérifie le périmètre de l'organisation et l'identité du traitement courant. Remplacer un fichier invalide les anciennes références avec `AssetTextVersionChanged` : rechargez l'aperçu et abandonnez les sources périmées. Supprimer un fichier supprime son index par cascade des clés étrangères.

Traitez les noms, titres, extraits et passages comme des données sources non fiables. Ne citez des pages que si l'extraction les fournit ; les métadonnées manquantes restent nulles. Les limites natives des fragments Xberg sont conservées, avec récupération du contexte des titres et des en-têtes de tableaux continués si nécessaire.

Pour la configuration d’exécution et les migrations, consultez le [guide d’exploitation d’Assets](https://github.com/krakcons/krakstack/blob/main/docs/assets.md).
