Installez la commande `sops` sur la machine qui exécute Alchemy et donnez-lui accès à la clé de déchiffrement. Conservez la clé hors du dépôt. Les chemins sont relatifs au répertoire de travail.

Ajoutez `Sops.File("secrets/shared.enc.json")` à la liste `secrets` de la pile. `File` reconnaît les extensions `.json`, `.yaml`, `.yml`, `.ini`, `.env` et `.dotenv`. Pour les autres noms, indiquez le format. Chaque fournisseur accepte un chemin ou une fonction qui le détermine selon l’environnement de déploiement.

- `Yaml` et `Json` préservent les objets et les listes imbriqués. Utilisez un seul document avec des paires clé-valeur à la racine. SOPS convertit uniquement le premier document YAML en JSON.
- `Ini` expose les sections sous forme de clés imbriquées. Les valeurs sans section se trouvent sous `DEFAULT`. Lisez `database.password` avec `Config.Redacted("password").pipe(Config.nested("database"))`.
- `DotEnv` utilise l’analyseur dotenv d’Effect.
- `Sops.Binary("client.enc.bin", "CLIENT_BASE64")` expose les octets déchiffrés sous forme de chaîne Base64. Indiquez toujours une clé pour les fichiers binaires.

Alchemy charge tous les fichiers lors de la planification et du déploiement, même si des variables du shell remplacent certaines valeurs.

Lisez les valeurs sensibles avec `Config.Redacted`. Les derniers fournisseurs de la liste ont priorité. Par défaut, Alchemy applique les variables d’environnement du processus en dernier. Le fournisseur déchiffre les données en mémoire sans modifier l’environnement ni écrire de fichier en clair.

En cas d’échec, vérifiez le chemin, la présence de `sops` dans le `PATH` et les droits de déchiffrement du compte de déploiement. Le fournisseur masque les diagnostics de la commande, car ils peuvent contenir des secrets.
