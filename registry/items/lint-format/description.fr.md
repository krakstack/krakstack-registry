## Vue d’ensemble

`lint-format` installe la configuration du formateur Bun et d’Oxlint à la racine du projet.

## Fichiers inclus

- `bunfig.toml` — formatage sur 80 colonnes, tri des clés du manifeste de paquet et tri des classes Tailwind CSS
- `.oxlintrc.json` — configuration pour React, TypeScript, les navigateurs et Node.js

## Choix de configuration

- Exclut les outils installés pour les agents
- Configure le formateur intégré à Bun dans la section `[fmt]` de `bunfig.toml`, sans dépendance ni script supplémentaire
- Active `sortTailwindcss` pour les projets shadcn et Tailwind
- Désactive `eslint/require-yield`, car Effect utilise les générateurs comme langage de composition
- Active les variables globales de Vitest uniquement dans les fichiers de test

## Utilisation

Utilisez Bun 1.4.4 ou une version ultérieure. Installez l’élément du registre :

```bash
bunx shadcn@latest add @krak-stack/lint-format
```

Si vous avez déjà un fichier `bunfig.toml`, fusionnez sa configuration avec la section `[fmt]` fournie sans remplacer les autres réglages.

Formatez avec Bun :

```bash
bun fmt
```

Lancez les vérifications localement ou en intégration continue :

```bash
bun fmt --check
bunx oxlint
```
