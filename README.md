# Sillon

Studio musical dans le navigateur (PWA) : enregistrer, composer, mixer, même hors ligne.
Cibles : Chrome sur Android, Windows, Linux et ChromeOS.

## Mettre en ligne

```bash
# dans le dossier décompressé, après avoir créé un dépôt vide sur GitHub
git init -b main
git add .
git commit -m "Sillon : première version"
git remote add origin https://github.com/TON-PSEUDO/sillon.git
git push -u origin main
```

Puis sur vercel.com : **Add New → Project**, importer le dépôt, **Deploy** (aucun réglage à changer).
Sur le téléphone ou l'ordinateur, ouvrir l'adresse dans Chrome puis « Installer l'application ».

## Travailler en local

Node.js 22 ou plus récent.

```bash
npm install
npm run dev      # http://localhost:5173
npm test
npm run build
```

Le micro, le MIDI et l'installation demandent HTTPS (ou `localhost`).

## Fonctions (étapes 1 à 4)

- Pistes voix/audio, instrument et batterie ; volume, panoramique, muet, solo
- Effets : autotune, anti-bruit, filtre, égaliseur 3 bandes, compresseur, delay, réverbe, préréglages voix
  (non destructifs : la prise d’origine reste intacte)
- Guitare / basse : amplis (clair, crunch, saturé, basse), saturation, chorus / flanger, phaser, trémolo,
  préréglages, écoute en direct et accordeur
- Enregistrement micro / carte son et MIDI, décompte, métronome, réglage de calage
- Clips : déplacer, rogner, couper, dupliquer, fondus, annuler / rétablir
- Piano roll, grille de batterie, clavier à l'écran, clavier d'ordinateur, clavier MIDI USB
- Import audio et MIDI (bouton ou glisser-déposer)
- Export mixage WAV, pistes séparées, MIDI, fichier projet `.sillon`
- Boucles originales (batterie, basse, accords, mélodie), transposables et modifiables
- Automation du volume, repères, paroles / notes, tap tempo, effets sur le mixage général
- Clips audio : normaliser, inverser, changer la hauteur ou la vitesse, caler sur le tempo
- Sampler, gel d'une piste en audio
- Sauvegarde automatique sur l'appareil, fonctionnement hors ligne

## Commandes

| Action | Commande |
|---|---|
| Lecture / pause | Espace |
| Annuler / rétablir | Ctrl+Z / Ctrl+Maj+Z |
| Dupliquer / supprimer le clip | Ctrl+D / Suppr |
| Jouer des notes | rangées du milieu et du haut ; octave avec les deux premières touches de la rangée du bas |
| Définir la boucle | glisser sur la règle |
| Créer un clip MIDI | double-clic sur la piste, ou « + Clip vide » |

## Limites connues

- La synchronisation des prises dépend de l'appareil : régler « Calage des prises ».
- Changer le tempo n'étire pas les clips audio.
- Les projets vivent dans le navigateur : effacer les données du site les supprime. Exporter des `.sillon`.
- Les sons sont synthétisés.
- L’autotune traite une voix seule (pas des accords) et ajoute environ 33 ms de retard, compensé à la lecture
  et à l’export, mais audible si l’on s’écoute en direct.

## Feuille de route

1. ~~Base, MIDI, batterie~~
2. ~~Voix : compresseur, réverbe, delay, correction de justesse~~
3. ~~Guitare et basse : amplis, pédales~~
4. ~~Boucles, automation, traitement des clips, sampler~~

Absents : collaboration en ligne, outils automatiques (séparation de pistes, mastering, idées),
banques de sons enregistrés, looper en direct, vidéo.

## Ajouter un effet ou un outil automatique

Créer un module qui respecte `EffectPlugin` ou `ToolPlugin` (`src/extensions/registry.ts`),
puis l'enregistrer dans `src/extensions/index.ts`. Les effets apparaissent seuls dans le mixeur
et sont inclus à l'export (modèle : `eq3.ts`). Pour les outils, l'interface de lancement
(menu, progression, annulation) reste à écrire avec le premier outil.

## Licence

MIT
