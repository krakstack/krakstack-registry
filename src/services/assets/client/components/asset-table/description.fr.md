# Tableau de fichiers

`AssetTable` affiche le nom, le type MIME, la taille et les dates des fichiers. Pour utiliser l’API authentifiée, passez `runtime` et `access` en React, ou fournissez `assetLibraryLayer` et passez `access` en Effect UI HTML. Consultez la [documentation Assets](/fr/docs/assets) pour la configuration.

Avec l’autorisation `create`, déposez des fichiers n’importe où sur le tableau ou utilisez le bouton **Téléverser**. Dans les deux cas, vérifiez les fichiers et confirmez avant de les téléverser.

Pour utiliser le tableau sans HTTP, fournissez `assets` avec `id`, `name`, `mimeType`, `byteSize`, `createdAt` et `updatedAt`. Les dates sont des valeurs `Date`. Dans les deux modes, la recherche, le tri et la pagination s’appliquent aux lignes chargées.

Passez `status` pour signaler le chargement, une erreur ou une liste vide.

## Actions par fichier

Dans React et Effect UI HTML, les tableaux connectés affichent immédiatement les changements de nom et les suppressions. Si le changement de nom échoue, le nom précédent est rétabli et vous pouvez réessayer avec le texte saisi. Après une suppression groupée, les fichiers que le serveur n’a pas pu supprimer réapparaissent.

Dans un tableau connecté, les utilisateurs ayant l’autorisation `read` peuvent choisir **Voir le contenu** sur un paquet ZIP. À l’ouverture, le tableau demande les chemins relatifs à `GET /api/assets/:assetId/contents`. Le serveur vérifie l’archive et renvoie uniquement les noms de fichiers. Cette action est absente pour les ZIP ordinaires.

Renseignez `url` sur une ligne pour activer le téléchargement et la copie du lien. La colonne Nom affiche une vignette à côté du nom pour les images dont l’URL est valide. Pour les autres fichiers, ou si l’image ne se charge pas, l’icône de type du sélecteur de fichiers s’affiche à côté du nom. Sans URL, aucune action intégrée ne s’affiche.

Utilisez une URL HTTP(S) absolue ou un chemin relatif à la racine du site. La copie transforme un chemin relatif en lien absolu. Si l’accès au presse-papiers échoue, la boîte de dialogue affiche un lien sélectionnable.

En React, `onDownload` et `onCopyLink` remplacent les actions intégrées. Dans Effect UI HTML, listez une action dans `actions` pour la traiter via `ActionRequested`. Ces options permettent aussi d’activer une action sans URL ou de choisir un point d’accès distinct pour le téléchargement.

Dans un tableau connecté, accordez `rename` pour **Modifier** et `replace` pour remplacer un fichier. `update` autorise les deux opérations. Renommer un fichier préserve son contenu et son URL. Avec l’autorisation `create`, définissez `showUploadTrigger` à `false` pour conserver le glisser-déposer quand votre application fournit son propre bouton de téléversement.

Pour remplacer les actions ou les gérer avec vos propres lignes, utilisez `onEdit`, `onReplace`, `onDelete` et `onDeleteSelected` en React, ou `actions`, `bulkDelete` et les événements correspondants dans Effect UI HTML.

L’application gère les autorisations. Lorsque vous fournissez les lignes, ne transmettez que les métadonnées que l’utilisateur est autorisé à voir. `url` doit pointer vers un point d’accès stable qui vérifie les autorisations à chaque requête, et non vers un lien signé temporaire.
