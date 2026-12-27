## Description

Utilisez `FileStorage` dans une tâche, une API ou un service applicatif. L’application hôte choisit l’adaptateur. La lecture et l’écriture privées ne nécessitent ni Assets ni SQL.

## Écrire un fichier

```ts
import { FileStorage } from "@krak-stack/registry/file-storage";
import { Effect } from "effect";

const save = (key: string, bytes: Uint8Array) =>
  FileStorage.use(files => files.put(key, bytes, "text/plain"));

const example = save("reports/demo.txt", new TextEncoder().encode("bonjour"))
  .pipe(Effect.provide(FileStorage.layerMemory));
```

`get(key)` renvoie un flux d’octets Effect ou `null`. `exists(key)` consulte les métadonnées. `remove(key)` supprime l’objet. Pour les tests, fournissez la couche mémoire au programme entier pour partager les données entre lectures et écritures.

## Stocker des fichiers sur disque

`FileStorage.layerFileSystem` utilise les services `FileSystem` et `Path` d’Effect. Installez `@effect/platform-node` pour Node.js. Avec Bun, utilisez `BunServices.layer` depuis `@effect/platform-bun`.

```ts
import { NodeServices } from "@effect/platform-node";
import { Layer } from "effect";

const disk = FileStorage.layerFileSystem({ directory: "./private/files" })
  .pipe(Layer.provide(NodeServices.layer));

const write = save("reports/demo.txt", new TextEncoder().encode("bonjour"))
  .pipe(Effect.provide(disk));
```

Réservez un répertoire sur un volume persistant où seule l’application peut écrire. La couche le crée au besoin. Le nom du fichier est l’empreinte SHA-256 de la clé encodée en UTF-8. Les barres obliques ne créent donc aucun sous-répertoire. L’adaptateur conserve uniquement les octets, lit les fichiers en flux et les remplace en renommant un fichier temporaire sur le même volume. Sur un Worker sans disque persistant, utilisez un compartiment lié.

## Lier un client Effect

Avec [Alchemy](https://alchemy.run/workerd/r2), déclarez `Uploads` dans votre infrastructure et fournissez `Workerd.R2.ReadWriteBucketBinding` au Worker. Obtenez le compartiment dans ce contexte :

```ts
import * as Workerd from "@alchemy.run/workerd";

const storage = FileStorage.layerBinding(
  Workerd.R2.ReadWriteBucket(Uploads),
);
```

Pour un client déjà disponible, utilisez `FileStorage.layerBucket(bucket)`. Le contrat `BucketBinding` attend des opérations Effect : `get(key)` renvoie `{ body }` avec un flux d’octets Effect ou `null`, `head(key)` renvoie les métadonnées ou `null`, puis `put(key, bytes)` et `delete(key)` modifient les objets. Cet adaptateur transmet uniquement les octets. Fournissez les services nécessaires lors de la création de la couche.

## Autres adaptateurs

- **Liaison Worker native :** importez `layerR2` depuis `@krak-stack/registry/file-storage/r2` et fournissez `layerR2(env.FILES)`. Aucun identifiant n’est requis.
- **S3 :** installez `@distilled.cloud/s3@1.0.0-rc.24`. Importez `layerS3` depuis `@krak-stack/registry/file-storage/s3`. Fournissez à `layerS3({ bucket: "reports" })` les identifiants du SDK et le client HTTP Effect. Le compartiment par défaut vient de `S3_BUCKET`. Configurez le point de terminaison du SDK pour les fournisseurs compatibles.
- **Assets :** importez `Assets` et `AssetStorage` depuis `@krak-stack/registry/assets/bound`. Fournissez `FileStorage` et le client SQL d’Assets à `AssetStorage.layerFromStorage({ bucketId: "uploads", transferPath: "/files" })`. Pour les requêtes PUT en flux natif, utilisez `makeR2Binding` du même module.

## Liens temporaires

Ajoutez `FileTransfers` pour les accès HTTP. Utilisez un pilote SQL Effect pour `database` et la couche de stockage choisie pour `storage`. Attribuez un `bucketId` distinct à chaque répertoire ou compartiment.

```ts
import { FileTransfers } from "@krak-stack/registry/file-transfers";
import { Layer } from "effect";

const transfers = FileTransfers.layer({
  bucketId: "reports",
  table: "report_transfers",
  transferPath: "/reports/files",
}).pipe(Layer.provide(storage), Layer.provide(database));

const handle = (request: Request) =>
  FileTransfers.use(files => files.handleTransfer(request));
```

Fournissez `transfers` au serveur qui exécute `handle` une fois par application ou contexte de liaison. La couche crée la table et le registre des migrations. Pour SQLite avec lots atomiques uniquement, indiquez `sqliteTransactions: "atomic-batch"`.

Vérifiez les droits avant d’appeler `files.url("PUT", { objectKey, mimeType, byteSize, checksum })` avec une nouvelle clé propre à l’organisation et une empreinte SHA-256 hexadécimale. Utilisez `"GET"` pour les téléchargements. Montez le gestionnaire sur le chemin configuré. Attribuez à chaque compartiment un `bucketId` stable et unique, une table et une route. Modifier l’identifiant ou le chemin invalide les liens existants.

Les liens expirent après 15 minutes. Masquez les jetons dans les journaux. Le type et la taille doivent correspondre aux valeurs annoncées. Exécutez le gestionnaire hors transaction SQL, sinon PUT renvoie 409. Une fois utilisé, le jeton PUT reste consommé même en cas d’échec. Les requêtes PUT génériques réservent la taille déclarée en mémoire pour la vérification. Tenez compte des requêtes simultanées.
