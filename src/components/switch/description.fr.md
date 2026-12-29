# Interrupteur

Ajoutez `animated` pour faire glisser le curseur et estomper le texte et la couleur de fond. Par défaut, le changement est instantané. Il le reste au clavier ou si la réduction des animations est activée.

Par défaut, le curseur est rectangulaire et affiche OUI ou NON. Utilisez `variant="rounded"` pour un curseur circulaire ou `showText={false}` pour masquer le texte dans les deux formes. Associez toujours un libellé stable à l’interrupteur.

Utilisez `defaultChecked` pour définir l’état initial et `name` pour envoyer la valeur dans un formulaire. Pour contrôler l’interrupteur, passez `checked` et mettez sa valeur à jour avec `onCheckedChange` dans React ou à la réception de l’événement `CheckedChanged` dans Effect UI HTML (`onEmit`).

Réglez la langue avec `KrakstackProvider` ou `locale`, ou précisez les textes `on` et `off` dans `labels`. Utilisez `className` pour compléter les styles de la piste ou `classes` pour remplacer les styles de `root`, `thumb` ou `text`.
