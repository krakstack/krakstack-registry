# Sélecteur de thème

Utilisez `ThemeSwitcher` avec `value` et `onChange`. Dans une application TanStack Router, placez `ThemeProvider` autour de l’application et reliez le sélecteur au fournisseur avec `useTheme`. Le fournisseur conserve la préférence dans `localStorage`, applique le thème au document et utilise `ScriptOnce` pour éviter un changement de thème visible au démarrage.

Avec Effect UI HTML, traitez `ThemeChanged` dans l’application. Le sélecteur HTML ne modifie ni le stockage ni le thème du document : ces effets relèvent de l’application.

Lorsque la sélection change le thème effectif (clair ou sombre), le nouveau thème se déploie à partir du bouton. Appliquez le thème lors du traitement de `onChange` ou de `ThemeChanged` pour que le navigateur puisse le capturer. Pour un changement immédiat, utilisez `animate={false}` en React ou `animate: false` dans les propriétés Effect UI HTML. Le changement est aussi immédiat si la réduction des animations est activée ou si le navigateur ne prend pas en charge l’animation.

La démonstration change le thème de ce site et enregistre votre préférence. Utilisez `className` pour personnaliser le bouton et `contentClassName` pour le menu rendu dans un portail. Les libellés suivent `KrakstackProvider`, sauf si vous les surchargez.
