# CuisineEnLigne

La version en ligne de CuisineLocal : 48 recettes rapides par cuisine, tes recettes avec photo, un planning midi/soir et la liste de courses automatique, accessibles de partout (PC, téléphone) et partagés par **salle**.

- **Salles** : une salle = des recettes perso, des photos, un planning et une liste de courses communs à ses membres. On peut en avoir plusieurs (maison, coloc, vacances…). Le propriétaire invite avec un **code** (ou un lien), peut changer le code et retirer des membres.
- **Sécurisé** : compte e-mail + mot de passe (8 caractères minimum, e-mail confirmé). Dans la base, chaque ligne appartient à une salle et n'est lisible que par ses membres (Row Level Security), photos comprises (stockage privé, liens temporaires). Aucune écriture directe : tout passe par des fonctions qui vérifient l'appartenance à la salle. HTTPS partout, politique de sécurité du contenu (CSP) sur le site.
- **Gratuit** : site sur GitHub Pages, base + comptes + photos sur Supabase (offre gratuite, sans carte bancaire).
- **Installable** : depuis Chrome sur Android (*Ajouter à l'écran d'accueil*) ou sur PC (icône d'installation dans la barre d'adresse).

## Limites de l'offre gratuite Supabase

- 500 Mo de base, 1 Go de photos, 5 Go de trafic par mois, 2 projets gratuits. Une photo réduite par l'appli pèse 150 à 300 Ko.
- **Le projet est mis en pause après 7 jours sans utilisation.** Il suffit de le réactiver depuis le tableau de bord Supabase (*Restore project*) ; les données sont conservées 90 jours.
- E-mails de confirmation : le service d'e-mail intégré de Supabase est limité à quelques e-mails par heure (suffisant pour une famille).

## Mise en place

1. **Supabase** : créer un projet (région Europe), puis *SQL Editor › New query*, coller tout `supabase/schema.sql`, *Run*.
2. *Authentication › URL Configuration* : **Site URL** = l'adresse GitHub Pages (ex. `https://hugomagrit.github.io/cuisine-en-ligne/`), et l'ajouter aussi dans *Redirect URLs*.
3. *Project Settings › API* : copier l'**URL du projet** et la **clé publique** (anon / publishable) dans `site/js/config.js`. La clé secrète (service_role) ne doit **jamais** aller dans le site.
4. **GitHub** : dépôt public `cuisine-en-ligne` ; l'action `.github/workflows/pages.yml` publie le dossier `site/` à chaque envoi (*Settings › Pages › Source : GitHub Actions*).

## Pour modifier le code

```
site/                    le site (HTML, CSS, JavaScript ; Preact + htm, sans compilation)
  js/config.js           adresse + clé publique Supabase
  js/cloud.js            connexion, salles, synchro, photos (Supabase)
  js/app-state.js        session, salle ouverte, sauvegarde locale
  js/catalog.js          les 48 recettes intégrées
  js/model.js            portions, planning, liste de courses
  js/ui/                 écrans : connexion, salles, recettes, éditeur, planning, courses, réglages
  sw.js, manifest.webmanifest   appli installable
supabase/schema.sql      base de données, fonctions et règles de sécurité
tests/                   faux Supabase (vraie base SQL dans PGlite) + test de bout en bout
```

Tests : `node tests/mock-server.mjs` puis `python tests/e2e.py` (Playwright).

Polices et icônes : Mona Sans (SIL OFL), icônes Lucide (ISC), Preact, htm et supabase-js (MIT).
