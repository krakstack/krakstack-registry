# Kubectl

Utilisez `@krak-stack/registry/providers/kubectl` pour exécuter des commandes
kubectl typées dans une pile Alchemy. Le SDK découvre les 110 commandes et
sous-commandes documentées dans la
[référence de kubectl v1.35](https://v1-35.docs.kubernetes.io/docs/reference/kubectl/generated/).
Installez `kubectl` sur la machine qui exécute Alchemy. Les exemples utilisent
Alchemy 2.0.0-beta.88 et un shell POSIX.

L’exemple ouvre un tunnel accessible uniquement en boucle locale vers le
Service `web` dans `default`. Avec `alchemy dev`, Alchemy attend l’ouverture du
port local avant de résoudre `url` et ferme le tunnel à la fin de la session.

<!-- service-setup -->

## Commandes

`PortForward` et `Proxy` s’exécutent en tant que ressources `Command.Dev`,
accessibles uniquement en boucle locale. Choisissez un port local fixe
compris entre 1 et 65535.

Les autres commandes s’exécutent avec `Command.Exec` et un délai maximal de
cinq minutes par défaut. Elles sont relancées lorsque leurs paramètres
changent. Définissez `memo: false` pour les relancer à chaque réconciliation,
ou utilisez `memo: { include: ["manifests/**"] }` pour suivre les fichiers
locaux lus par la commande.

Alchemy journalise le résultat des commandes. `CreateToken` exige un
`outputFile` et y écrit le jeton avec des permissions réservées au propriétaire,
sans le journaliser. Le répertoire parent doit exister. En cas d’échec, le
fichier précédent est conservé. Utilisez un terminal interactif pour les
commandes qui nécessitent un TTY.

Placez chaque argument positionnel dans une entrée distincte de `args`.
Dans `flags`, utilisez les noms longs des options sans le préfixe `--`.
Pour les commandes qui acceptent une deuxième commande après `--`, comme
`Exec` et `Run`, placez ses arguments dans `commandArgs`. Utilisez `after`
pour attendre une sortie Alchemy en amont.

Les options de connexion comme `context`, `namespace` et `kubeconfig` sont
disponibles lorsque kubectl les prend en charge. Utilisez kubeconfig pour
l’authentification. Les extensions kubectl installées ne font pas partie
de cette référence.

Utilisez le [fournisseur Kubernetes](/fr/docs/provider-kubernetes) pour déclarer
des manifestes.
