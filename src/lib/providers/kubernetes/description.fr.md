# Kubernetes

Utilisez `@krak-stack/registry/providers/kubernetes` pour déclarer les ressources
intégrées de Kubernetes dans une pile Alchemy. Les constructeurs, les types
d’entrée et les schémas Effect sont générés à partir de la spécification OpenAPI
de Kubernetes v1.35.0.

L’exemple se connecte au contexte kubeconfig actif. Il crée un espace de noms
et déclare un Service qui cible le port `http` des Pods portant le libellé
`app: web`. Déployez ces Pods séparément.

<!-- service-setup -->

## Ressources prises en charge

Le SDK fournit 62 constructeurs, dont `Pod`, `StatefulSet`, `DaemonSet`,
`Ingress`, `PersistentVolumeClaim`, `Role` et `CustomResourceDefinition`.
Consultez la [liste des ressources générée (en anglais)](https://github.com/krakcons/krakstack/blob/main/src/lib/providers/kubernetes/reference.generated.md)
pour connaître la version d’API et la portée de chaque constructeur.

Utilisez les ressources Alchemy `Deployment` et `Job` pour les Deployments,
Jobs et CronJobs. Le SDK choisit une seule version d’API par type de ressource,
en privilégiant les versions stables. Les API en préversion dépendent des
fonctionnalités activées dans votre cluster. Utilisez `Kubernetes.Manifest`
pour appliquer des instances de ressources personnalisées installées dans
votre cluster ou pour choisir une autre version d’API.

Renseignez `metadata.name` pour chaque ressource. Renseignez
`metadata.namespace` uniquement pour les ressources propres à un espace de
noms. Les constructeurs renseignent `apiVersion` et `kind` et acceptent les
sorties Alchemy dans les champs imbriqués, comme `namespace.name` dans l’exemple.

## Valider les entrées concrètes

Chaque ressource exporte un type d’entrée et le schéma correspondant, par
exemple `ServiceInput` et `ServiceInputSchema`. Utilisez le schéma avec
`Schema.decodeUnknownEffect` pour valider les champs concrets avant de les passer
au constructeur. Passez `{ onExcessProperty: "error" }` pour rejeter les champs
supplémentaires comme `status`. Les schémas utilisent des valeurs résolues.
Kubernetes valide aussi le manifeste lors de son application.

## Migrer depuis `Kubernetes.Manifest`

Conservez l’identifiant de la ressource Alchemy, le cluster, les métadonnées et
les champs souhaités. Déplacez les champs modifiables de `manifest` vers les
paramètres du constructeur. Le constructeur utilise la même ressource
`Kubernetes.Manifest`. Exécutez `alchemy plan --detailed` pour le même
environnement afin de vérifier la migration avant de l’appliquer.
