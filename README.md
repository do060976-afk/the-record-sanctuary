# The Record Sanctuary

Application de gestion partagée d'une collection de disques vinyles.

## Stack

- React + TypeScript + Vite
- Firebase Authentication et Cloud Firestore
- IndexedDB via le cache local persistant Firestore
- GitHub Pages pour l'hébergement

## Démarrage local

```bash
npm install
cp .env.example .env
npm run dev
```

Renseigner les variables Firebase dans `.env`.

## Photographies : stockage Firestore + cache local

Le stockage photo reprend le principe éprouvé dans La Geekothèque : aucune plateforme d'hébergement photo externe et aucun Firebase Storage.

- Les photos sont redimensionnées à 1280 pixels maximum et converties en JPEG.
- La compression vise une taille maximale d'environ 700 Ko par photo.
- Chaque photo est enregistrée dans son propre document de la collection Firestore `recordPhotos`, séparément des fiches album, pressage et exemplaire.
- Les documents Firestore sont conservés dans le cache local persistant du SDK Firebase (IndexedDB). Une photo déjà synchronisée et mise en cache reste consultable hors ligne sur cet appareil.
- Les photos sont publiques en lecture, comme les fiches de la collection ; seul l'administrateur peut les ajouter, remplacer ou supprimer.
- L'export JSON complet inclut les photos. La restauration les réimporte dans les documents photo séparés.

La limite Firestore est de 1 Mio par document ; la cible de 700 Ko laisse une marge pour les champs et métadonnées. Le forfait sans frais Firestore Standard comprend notamment 1 Gio de stockage, 50 000 lectures et 20 000 écritures/suppressions par jour, et 10 Gio de transfert sortant par mois. Ces quotas sont partagés avec toutes les données de l'application et peuvent être consommés plus vite si beaucoup de visiteurs consultent les photos. Au-delà des quotas gratuits, il faut examiner la consommation avant toute activation de facturation.

### Publier les règles Firestore

Dans Firebase Console, ouvrir **Firestore Database > Rules**, remplacer le contenu par celui du fichier `firestore.rules`, puis cliquer sur **Publier**. Cette étape est manuelle : le workflow GitHub Pages ne déploie pas les règles Firestore.

Les règles :
- autorisent la lecture publique des fiches et des photos ;
- réservent les écritures à l'UID administrateur déjà utilisé par l'application ;
- refusent les documents photo dont la chaîne image dépasse 700 000 caractères.

Sans la publication de ces règles, l'application ne pourra pas lire ni écrire la nouvelle collection `recordPhotos`.

## Configuration de l'accès administrateur

L'interface ne demande qu'un code secret. En coulisses, Firebase Authentication utilise un compte administrateur dédié :

1. Dans Firebase Console, activer **Authentication > Sign-in method > Email/Password**.
2. Créer manuellement un seul utilisateur administrateur.
3. Définir son adresse comme `VITE_ADMIN_EMAIL` dans `.env` (cette adresse n'est pas un secret).
4. Le mot de passe de ce compte est le code secret saisi dans l'interface.
5. Les règles Firestore doivent contenir l'UID exact de cet utilisateur.

Ne jamais placer le mot de passe administrateur dans le code, dans `.env`, ni dans le dépôt GitHub.

## Photographies prises en charge

Chaque exemplaire physique peut contenir :
- une pochette avant (utilisée comme couverture par défaut) ;
- une pochette arrière ;
- une photo du disque ;
- plusieurs photos d'étiquettes ;
- des photos complémentaires ;
- une couverture sélectionnable parmi les photos existantes.

Les photos sont synchronisées avec l'exemplaire et consultables publiquement. Leur retrait de la fiche supprime aussi les documents photo correspondants dans Firestore.

## Sauvegarde et fonctionnement hors ligne

- Le cache Firestore persistant utilise IndexedDB pour conserver localement les documents consultés.
- Les écritures effectuées hors ligne sont mises en attente par le SDK et synchronisées au retour de la connexion.
- Pour une consultation hors ligne, les photos doivent avoir été chargées au moins une fois sur l'appareil.
- L'export JSON contient les informations et les photographies. Conserver régulièrement une sauvegarde hors de l'appareil.

## Sécurité et données

Tout ce qui est synchronisé dans Firestore est publiquement lisible, y compris les notes et les photos. Ne synchronise pas d'informations privées. Les règles Firestore constituent la véritable protection des écritures ; masquer les boutons dans l'interface ne suffit pas.
