`Filter` permet de filtrer une liste, une galerie ou un tableau. Donnez un libellé et un type à chaque champ : `text`, `number`, `date`, `boolean` ou `values`. Pour `values`, fournissez les identifiants et les libellés sélectionnables dans `options`.

L’application conserve les filtres appliqués et décide de leur effet sur les résultats. Un filtre `null` efface le filtre du champ. **Tout effacer** supprime tous les filtres appliqués. `FilterSchema` décrit le terme de recherche facultatif et les filtres typés que `ListQuery` accepte.

Utilisez le bouton seul ou activez `inMenubar` dans une barre de menus existante. Choisissez le français ou l’anglais avec `locale` ou `KrakstackProvider` et personnalisez les libellés avec `labels`.

Un point sur le bouton indique que des filtres sont actifs. Activez `hideLabelOnMobile` pour afficher le libellé uniquement sur grand écran.

En React, passez un bouton avec un nom accessible à `trigger`, par exemple `trigger={<Button>Affiner les résultats</Button>}`. En Effect UI HTML, activez `props.customTrigger` et utilisez `slots: { trigger: h.span("Affiner les résultats") }` pour remplacer le contenu du bouton. Utilisez `labels.filters` pour son nom accessible et `triggerClassName` pour son style.

## Variantes

- `"button"` (par défaut) ouvre le menu de filtres depuis un bouton avec libellé.
- `"icon"` ouvre le même menu depuis un bouton avec une icône seule.
- `"bar"` affiche les filtres appliqués dans une barre. Sélectionnez une pastille pour modifier son filtre, utilisez **×** pour le supprimer ou **+** pour ajouter un champ.

Utilisez la barre seule ou à côté d’une instance avec un bouton ou une icône. Passez les mêmes `fields` et `filters` aux deux instances et appliquez leurs changements au même état : via `onChange` en React ou l’événement `Changed` dans Effect UI HTML.
