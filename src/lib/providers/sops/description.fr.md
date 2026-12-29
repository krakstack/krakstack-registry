Installez la commande `sops` sur la machine qui exécute Alchemy et donnez-lui accès à la clé de déchiffrement. Conservez la clé hors du dépôt. Chiffrez un fichier dotenv avec SOPS en conservant l’extension `.env`, par exemple `secrets/production.enc.env`.

Ajoutez `Sops.DotEnv("secrets/production.enc.env")` à la liste `secrets` de la pile ou choisissez le fichier selon l’environnement de déploiement. Les chemins sont relatifs au répertoire de travail. Alchemy charge le fichier lors de la planification et du déploiement, même si des variables du shell remplacent certaines valeurs.

Lisez les valeurs sensibles avec `Config.Redacted`. Les derniers fournisseurs de la liste ont priorité. Par défaut, Alchemy applique les variables d’environnement du processus en dernier. Le fournisseur déchiffre les données en mémoire sans modifier l’environnement ni écrire de fichier en clair.

En cas d’échec, vérifiez le chemin, la présence de `sops` dans le `PATH` et les droits de déchiffrement du compte de déploiement. Le fournisseur masque les diagnostics de la commande, car ils peuvent contenir des secrets.
