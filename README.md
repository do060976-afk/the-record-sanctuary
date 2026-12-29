# The Record Sanctuary

Application de gestion partagée d'une collection de disques vinyles.

## Stack

- React + TypeScript + Vite
- Firebase Authentication et Cloud Firestore
- Cloudinary pour les photographies partagées
- GitHub Pages pour l'hébergement

## Démarrage local

```bash
npm install
cp .env.example .env
npm run dev
```

Renseigner les variables Firebase et Cloudinary dans `.env`.

## Configuration des photographies (Cloudinary)

Les images ne sont pas stockées dans Firestore : l'application envoie les fichiers vers Cloudinary et conserve leurs URL dans la fiche de l'exemplaire. Les photos deviennent ainsi visibles sur les autres appareils et pour les visiteurs.

1. Créer un compte Cloudinary sur https://cloudinary.com/ (l'offre gratuite suffit pour commencer, dans les limites du compte).
2. Dans le tableau de bord Cloudinary, relever le **Cloud name**.
3. Ouvrir **Settings > Upload > Upload presets** et créer un preset dédié à The Record Sanctuary.
4. Régler **Signing Mode** sur **Unsigned**. Limiter les formats aux images utiles (JPG, PNG, WEBP) et fixer une taille maximale raisonnable (10 Mo côté application).
5. Relever le nom exact du preset.

Pour un lancement local, compléter dans `.env` :
- `VITE_CLOUDINARY_CLOUD_NAME`
- `VITE_CLOUDINARY_UPLOAD_PRESET`

Pour GitHub Pages :
1. Ouvrir le dépôt GitHub puis **Settings > Secrets and variables > Actions > Variables**.
2. Ajouter `VITE_CLOUDINARY_CLOUD_NAME` et `VITE_CLOUDINARY_UPLOAD_PRESET` comme **variables** (pas comme secrets : ce sont des paramètres publics utilisés par le navigateur).
3. Relancer le workflow **Deploy to GitHub Pages**.

**Sécurité :** un preset unsigned est public par nature. Utiliser un preset dédié, limité aux images et à une taille réduite ; ne jamais y placer une clé API secrète. Surveiller le quota du compte Cloudinary. Le retrait d'une photo dans l'application la retire de la fiche, mais ne supprime pas automatiquement le fichier distant Cloudinary (cette suppression nécessite un service serveur signé).

## Configuration de l'accès administrateur

L'interface ne demande qu'un code secret. En coulisses, Firebase Authentication utilise un compte administrateur dédié :

1. Dans Firebase Console, activer **Authentication > Sign-in method > Email/Password**.
2. Créer manuellement un seul utilisateur administrateur.
3. Définir son adresse comme `VITE_ADMIN_EMAIL` dans `.env` (cette adresse n'est pas un secret).
4. Le mot de passe de ce compte est le code secret saisi dans l'interface.
5. Récupérer l'UID de cet utilisateur dans Firebase Authentication.
6. Remplacer `ADMIN_UID` dans `firestore.rules` par cet UID, puis publier les règles.

Ne jamais placer le mot de passe administrateur dans le code, dans `.env`, ni dans le dépôt GitHub.

## Photographies prises en charge

Chaque exemplaire physique peut contenir :
- une pochette avant (utilisée comme couverture par défaut) ;
- une pochette arrière ;
- une photo du disque ;
- plusieurs photos d'étiquettes ;
- autant de photos complémentaires que nécessaire ;
- une couverture sélectionnable parmi les photos existantes.

Les URL des photos sont incluses dans l'export JSON et restaurées avec les fiches.

## Sécurité et données

- Les visiteurs peuvent lire les fiches publiques.
- Seul l'UID administrateur autorisé peut créer, modifier ou supprimer les fiches.
- L'interface seule ne constitue pas une protection : les règles Firestore sont la véritable barrière de sécurité.
- Ne pas activer les écritures publiques.
- Les URL Cloudinary sont publiques afin que les photographies de la collection soient consultables.

