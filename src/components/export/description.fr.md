`ExportButton` reçoit des données JSON et les télécharge au format CSV, JSON, PDF ou XLSX. Utilisez `formats` pour limiter les choix et `fileName` pour nommer le fichier.

Les formats CSV, PDF et XLSX utilisent les clés des objets comme colonnes, laissent les valeurs manquantes ou nulles vides et écrivent les objets ou tableaux imbriqués en JSON dans les cellules. Les valeurs simples utilisent une colonne `value`. Le CSV ajoute une apostrophe devant les textes qui ressemblent à des formules. Le XLSX les conserve comme texte et préserve les types numériques et booléens. Le PDF crée des pages imprimables sous forme d’images : le texte ne peut pas être sélectionné. Le JSON conserve la structure et les valeurs d’origine.

Activez `iconOnly` pour masquer le libellé visible en permanence, ou `hideLabelOnMobile` pour le masquer sur les petits écrans. Le nom accessible est conservé.

En React, passez un bouton avec un nom accessible à `trigger`, par exemple `trigger={<Button>Télécharger les données</Button>}`. En Effect UI HTML, activez `props.customTrigger` et utilisez `slots: { trigger: h.span("Télécharger les données") }` pour remplacer le contenu du bouton. Utilisez `label` pour son nom accessible et `triggerClassName` pour son style.

## Exportations manuelles

Laissez `data` de côté pour gérer l’exportation dans votre application, par exemple pour télécharger tous les résultats d’une liste paginée. La requête contient `format` et `fileName` (par défaut : `"export"`). Pour l’envoyer à un point de terminaison Effect HttpApi, utilisez `ExportSchema` depuis `@krak-stack/registry/export/schema` comme schéma `payload`. Pour une installation depuis les sources, importez-le depuis `@/components/export/schema`.

En React, utilisez `onRequest` à la place de `data`. Renvoyez une promesse pour désactiver le menu pendant la requête de téléchargement. Si elle est rejetée, le bouton affiche une erreur et peut être réutilisé.

```tsx
<ExportButton
  formats={["csv", "xlsx"]}
  fileName="report"
  onRequest={(request) => downloadReport(request)}
/>
```

En Effect UI HTML, omettez `data` et gérez `onEmit.Requested`. Le bouton émet seulement la requête : le parent doit gérer le téléchargement et transmettre au bouton l’état de la requête.

```ts
ExportButton(h, {
  props: {
    formats: ["csv", "xlsx"],
    fileName: "report",
    pending,
  },
  onEmit: {
    Requested: ({ format, fileName }) => Msg.ExportReport({ format, fileName }),
  },
});
```

Pour une exportation côté serveur, l’application appelle le point de terminaison et télécharge la réponse. Transmettez les filtres du rapport séparément et vérifiez les autorisations dans le point de terminaison.
