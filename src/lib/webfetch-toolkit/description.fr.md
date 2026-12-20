# Boîte à outils de lecture Web

Lisez une URL HTTPS publique connue avec le client HTTP Effect. La boîte à outils privilégie le Markdown si le site le propose et renvoie le Markdown, le texte brut, le HTML, le XHTML, le JSON, le XML et le SVG sous forme de texte source UTF-8. Elle joint les fichiers PDF, PNG, JPEG, GIF et WebP sans les modifier s’ils respectent la limite de taille. Le modèle et son adaptateur doivent prendre en charge le type de fichier dans les résultats d’outils. Les autres formats binaires ne sont pas pris en charge.

Fournissez le client HTTP Effect avant de composer cette boîte à outils avec celle de votre application.

Si l’adaptateur du modèle n’accepte que des résultats textuels, définissez `allowAttachments` à `false`. L’agent KrakStack transmet les pièces jointes au modèle pendant le tour en cours. L’historique côté client conserve uniquement leur résumé textuel.

<!-- service-setup -->
