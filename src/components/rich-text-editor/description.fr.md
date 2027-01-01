# Éditeur de texte enrichi

Écrivez directement dans le document. Sélectionnez des mots pour les mettre en forme, ajouter un lien ou insérer une variable. Paragraphes, titres et listes natives, y compris imbriquées, partagent la même surface Tiptap.

Le composant utilise Tiptap et son StarterKit standard, sous licence MIT, avec les styles KrakStack. `value` et `onChange` utilisent le **`JSONContent` natif de Tiptap**, exactement comme `editor.getJSON()`. Aucun format KrakStack avec `version`, `blocks` ou grammaire de blocs personnalisée. Aucune extension payante ni service hébergé n’est nécessaire.

Les utilitaires de modèle et de schéma sont disponibles dans `@krak-stack/registry/rich-text/model` et `@krak-stack/registry/rich-text/schema`.

## Interface

Avec Effect UI HTML, traitez `onEmit.Changed` et transmettez la nouvelle `value` à l’éditeur. `contentStyle`, `onReady` et l’utilitaire de rendu statique `RichTextContent` restent propres à React.

Les deux versions acceptent les fonctions `toolbar` et `extensions`. Passez-les comme propriétés dans React ou au même niveau que `props` dans Effect UI HTML. Conservez les mêmes fonctions entre les rendus. Ajoutez `{ id, label, icon, command }` à la barre d’outils par défaut pour exécuter une commande native Tiptap. Un séparateur distingue chaque groupe d’actions personnalisées des commandes intégrées qui le précèdent.

| Propriété            | Rôle                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------ |
| `value`, `onChange`  | `JSONContent` natif Tiptap contrôlé ; mise à jour immédiate                                            |
| `label`              | Nom accessible de la surface d’édition                                                                 |
| `variables`          | Clés autorisées, libellés traduits, types et valeurs d’exemple                                         |
| `compact`            | Affiche les outils près du texte sélectionné ou d’un paragraphe vide                                   |
| `disabled`           | Lecture seule et barre d’outils désactivée                                                             |
| `locale`, `messages` | Langue du fournisseur, valeurs anglais/français et remplacements                                       |
| `className`          | Style du conteneur                                                                                     |
| `classes`            | Remplace les classes communes du conteneur, de la zone de saisie, de la barre ou du formulaire de lien |
| `contentStyle`       | Style du contenu, séparé du thème de la barre d’outils                                                 |
| `maxLength`          | Longueur maximale du texte sérialisé, variables comprises                                              |
| `extensions`         | Personnaliser les extensions Tiptap par défaut ou fournir un tableau de remplacement                   |
| `toolbar`            | Combiner les groupes par défaut et les actions personnalisées                                          |
| `onReady`            | Reçoit l’instance de l’éditeur Tiptap                                                                  |

`RichTextDocument` dans `schema.ts` valide le JSON Tiptap sans le convertir. `richTextFromString` et `emptyRichText` créent des documents natifs. `richTextPlainText(value, values)` utilise le sérialiseur Tiptap et résout les variables ou affiche `{{key}}`. `RichTextContent` utilise le moteur de rendu React statique de Tiptap.

## Compatibilité

L’ancien format `{ version: 1, blocks: [...] }` n’est plus accepté par ce composant. Convertissez les contenus enregistrés avant d’adopter cette API ; aucune réécriture silencieuse n’est effectuée. Aucun système de migrations automatiques n’est ajouté. La compatibilité figée avec l’ancien format est réservée à l’éditeur visuel de courriels obsolète. Enregistrez directement le JSON natif Tiptap pour les nouvelles intégrations.

## Comportement d’édition

Les variables utilisent l’extension officielle Mention de Tiptap : `{ type: "mention", attrs: { id: "firstName", label: "Prénom" } }`. Elles sont atomiques et non modifiables. Le gras, l’italique et le soulignement s’appliquent à la sélection ou à la saisie suivante. Les liens acceptent HTTP, HTTPS, mailto, les chemins comme `/docs` et les fragments comme `#details`.

La barre d’outils regroupe l’historique, la mise en forme du texte, la mise en forme des blocs et l’indentation des listes. Les blocs comprennent les titres de niveaux 1 à 3, les listes à puces, numérotées et de tâches, les citations, les blocs de code et les séparateurs. En mode compact, ces outils s’affichent dans un menu flottant.

Au début d’un paragraphe, tapez `-` puis Espace pour créer une liste à puces, `1.` puis Espace pour une liste numérotée, ou `- []` puis Espace pour une liste de tâches. Dans une liste, `-` ou `1.` suivi d’Espace au début d’un élément ne change que cet élément. Après un numéro affiché par l’éditeur, tapez `[]` puis Espace pour transformer cet élément en tâche.

Collez du Markdown dans l’éditeur par défaut pour insérer des titres, du texte mis en forme, des listes et des blocs de code. `- [ ] Tâche` et `[ ] Tâche` deviennent des cases à cocher modifiables. Utilisez `[x]` pour les tâches terminées. Pour conserver la syntaxe Markdown, utilisez le raccourci de collage en texte brut de votre navigateur.

Annuler/rétablir utilise l’historique local Tiptap avec une profondeur de 100 événements de saisie regroupés. Utilisez la barre d’outils ou Ctrl/Cmd+Z et Ctrl/Cmd+Maj+Z. Les retours de valeur contrôlée préservent l’historique ; un remplacement externe le réinitialise. L’application gère l’enregistrement, les modifications non enregistrées, la collaboration et les conflits.

Tiptap gère le collage, la sélection, la composition, les listes, les raccourcis clavier et l’historique. Le contenu enrichi accepté dépend des extensions installées. Aucune couche personnalisée de saisie DOM ou de conversion JSON ne sépare l’éditeur de l’application.

## Accessibilité et sécurité

La surface est une zone de texte multiligne nommée. Les boutons ont des noms accessibles traduits et ne soumettent jamais les formulaires. Le composant n’exécute aucune expression et ne conserve pas les attributs DOM arbitraires. Aucun `execCommand`. L’initialisation est différée jusqu’au montage côté client pour permettre le rendu serveur.

[Email Composer](/fr/docs/email-composer) réutilise cette surface avec les extensions React Email et l’exportation HTML/texte brut. L’ancien [éditeur visuel de courriels](/fr/docs/email-editor) est obsolète.
