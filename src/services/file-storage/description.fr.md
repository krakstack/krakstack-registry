## Description

`FileStorage` lit et écrit des objets privés. Choisissez un adaptateur par compartiment. Les deux adaptateurs utilisent le même code serveur, y compris `saveReport` ci-dessus. Avec [Assets](/docs/assets), l’adaptateur détermine aussi le mode de transfert du navigateur.

| Stockage | Quand l’utiliser | Transferts avec Assets |
| --- | --- | --- |
| Cloudflare R2 natif | Le Worker dispose d’une liaison `R2Bucket` | Mode direct uniquement |
| S3 avec identifiants statiques | Vous avez une clé d’accès et un secret pour AWS S3 ou un service compatible S3 | URL présignées par défaut, mode direct facultatif |
| S3 avec fournisseur d’identifiants | L’application fournit ou renouvelle les identifiants Distilled | URL présignées par défaut, mode direct facultatif |

En **mode direct**, les transferts passent par l’API Assets authentifiée. Les **URL présignées** donnent temporairement accès au compartiment. Pour obtenir des URL présignées avec Cloudflare R2, utilisez son point de terminaison compatible S3.

## Cloudflare R2 natif

Liez un compartiment privé au Worker sous le nom `FILES`. Installez `@cloudflare/workers-types` comme dépendance de développement. La liaison donne accès au compartiment sans clés S3 ni client HTTP.

```ts
import { R2FileStorage, type R2Bucket } from "@krak-stack/registry/file-storage/r2";
import { Effect } from "effect";

export const writeReport = (env: { FILES: R2Bucket }) =>
  saveReport("reports/daily.txt", "Prêt").pipe(
    Effect.provide(R2FileStorage.layer(env.FILES)),
  );
```

Réservez `asset-parts/` aux ETag temporaires des parties. R2 supprime ces données à la fin ou à l’annulation du transfert. Une règle de cycle de vie sur ce préfixe peut supprimer les données restantes après expiration du transfert. Excluez les objets publiés de cette règle.

## S3 avec identifiants statiques

Installez `@distilled.cloud/s3@1.0.0-rc.24` sur le serveur. Chargez les identifiants depuis les secrets du serveur. `S3FileStorage.layer` fournit le client HTTP.

```ts
import { S3FileStorage, type S3Config } from "@krak-stack/registry/file-storage/s3";
import { Effect } from "effect";

export const writeReport = (config: S3Config) =>
  saveReport("reports/daily.txt", "Prêt").pipe(
    Effect.provide(S3FileStorage.layer(config)),
  );
```

Fournissez `bucketName`, `region`, `accessKeyId` et `secretAccessKey`. Ajoutez `sessionToken` pour des identifiants temporaires. Omettez `endpoint` pour AWS. Pour Cloudflare R2, utilisez `region: "auto"` et `endpoint: "https://<account-id>.r2.cloudflarestorage.com"`.

## S3 avec fournisseur d’identifiants

Installez le même paquet S3. Fournissez `S3Credentials` depuis l’application et un client HTTP Effect. Si vous omettez `bucket`, l’adaptateur lit `S3_BUCKET`. Fournissez `S3Endpoint` pour un point de terminaison personnalisé.

```ts
import { S3FileStorage } from "@krak-stack/registry/file-storage/s3";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";

export const storage = S3FileStorage.layerWithCredentials({
  bucket: "reports",
}).pipe(Layer.provide(FetchHttpClient.layer));
```

`storage` nécessite encore la couche d’identifiants de l’application. Consultez [l’exemple de configuration complet](https://github.com/krakcons/krakstack/blob/main/docs/assets.md#aws-or-an-s3-compatible-endpoint).

## Utiliser le stockage directement

`get(key)` renvoie un flux d’octets ou `null` si l’objet est absent. Utilisez `exists(key)`, `size(key)` et `remove(key)` pour les métadonnées et la suppression. Vérifiez les autorisations avant d’utiliser une clé et isolez les clés de chaque organisation. Utilisez une clé unique par tentative de transfert multipartie.

Pour les téléversements depuis le navigateur, fournissez la couche choisie à `Assets.layer()`. Assets gère la vérification des parties, la publication et les téléchargements sans service de transfert supplémentaire.
