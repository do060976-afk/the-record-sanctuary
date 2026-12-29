# The Record Sanctuary

Application de gestion d'une collection de disques vinyles.

## Stack

- React + TypeScript + Vite
- Firebase Authentication (mot de passe secret présenté dans l'interface comme un code)
- Cloud Firestore
- GitHub Pages prévu pour l'hébergement

## Démarrage local

```bash
npm install
cp .env.example .env
npm run dev
```

Renseigner les variables Firebase dans `.env` à partir de la configuration de l'application Web créée dans la console Firebase.

## Configuration de l'accès administrateur

L'interface ne demande qu'un code secret. En coulisses, Firebase Authentication utilise un compte administrateur dédié :

1. Dans Firebase Console, activer **Authentication > Sign-in method > Email/Password**.
2. Créer manuellement un seul utilisateur administrateur.
3. Définir son adresse comme `VITE_ADMIN_EMAIL` dans `.env` (cette adresse n'est pas un secret).
4. Le mot de passe de ce compte est le code secret saisi dans l'interface.
5. Récupérer l'UID de cet utilisateur dans Firebase Authentication.
6. Remplacer `ADMIN_UID` dans `firestore.rules` par cet UID, puis publier les règles.

Ne jamais placer le mot de passe administrateur dans le code, dans `.env`, ni dans le dépôt GitHub.

## Sécurité

- Les visiteurs peuvent lire les fiches publiques.
- Seul l'UID administrateur autorisé peut créer, modifier ou supprimer les fiches.
- L'interface seule ne constitue pas une protection : les règles Firestore sont la véritable barrière de sécurité.
- Ne pas activer les écritures publiques.
- Ajouter des règles dédiées pour chaque nouvelle collection avant de l'utiliser.

## Étape actuelle

Cette première base met en place l'identité visuelle, les deux modes d'accès et le formulaire de code secret. Les fonctionnalités de gestion des vinyles, le scanner de codes-barres, les photographies et les synchronisations hors ligne restent à développer.
