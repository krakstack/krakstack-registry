## Vue d’ensemble

`agents` installe trois guides réutilisables. `AGENTS.md` couvre la traduction, l’architecture, les services Effect, les schémas, les API et les tests. `AGENTS.react.md` et `AGENTS.effect-ui.md` décrivent les pratiques et les tests propres à chaque moteur de rendu.

## Utilisation

Installez ces guides à la racine du projet pour que les agents puissent lire `AGENTS.md` automatiquement :

```bash
npx shadcn@latest add https://krakstack.net/r/agents.json
```

Placez les chemins, les conventions et les commandes de validation propres au projet dans `PROJECT_AGENTS.md` à la racine. `AGENTS.md` demande aux agents de lire ce fichier s’il existe. Vous pouvez ainsi mettre à jour les trois guides ensemble sans écraser les règles locales.
