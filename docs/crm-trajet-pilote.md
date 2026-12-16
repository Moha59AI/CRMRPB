# Pilote CRM : suivi des techniciens

- Téléphone du technicien : Planning → son rendez-vous à domicile → **Gérer mon trajet** → **En route sans GPS** (ETA manuelle facultative) ou, après le départ indiqué, **Partager ma position**. **Arrêter le partage** ou **Je suis arrivé** coupe la publication. Le partage n’est jamais automatique au changement de statut.
- Bureau : Planning → **Techniciens**. Les lignes du jour restent visibles sans GPS, avec les statuts du planning et, pour le trajet pilote, En route / Arrivé. Le repère n’est visible que pour un administrateur ou responsable du même espace. Pas d’accès conseiller dans ce pilote.
- Rien ne pousse vers Onify et la synchronisation du planning n’est pas changée. Pas d’envoi des coordonnées à un calculateur d’itinéraire : l’ETA est saisie par le technicien. Le fond de carte est celui déjà utilisé dans le CRM.
- Web mobile : la position n’est pas garantie téléphone verrouillé ou avec Waze au premier plan. La mise en arrière-plan coupe le partage. Le dernier point expire au bout de 45 s au maximum et est ensuite purgé par une tâche chaque minute. Aucun historique de points n’est constitué. Ne pas interagir en conduisant.

## Déploiement d’essai, pas en production par défaut

1. Vérifier en environnement de test, avec un rendez-vous fictif, les profils technicien, responsable, conseiller et espace distinct. Le script SQL dans ce dossier ne déclenche pas la collecte et ne contient aucune inscription au pilote.
2. Appliquer le SQL en environnement de test, vérifier la planification de la purge, puis déployer. La route et les droits en base refusent les espaces ordinaires ; seul l’espace de données fictives peut ouvrir ce pilote. L’admin autorisé peut, sur le seul rendez-vous fictif qui lui est assigné, essayer le bouton sans créer de compte technicien ni déplacer le compte de Saïd.
3. Inscrire un seul rendez-vous de test dans `crm_trip_pilots`, avec son espace, son technicien réel ou fictif et une fenêtre maximale de deux heures. Valider sur le téléphone à l’arrêt : refus de permission, démarrage volontaire, carte bureau, arrière-plan / verrouillage, retour écran, arrêt et arrivée. Tester l’expiration sans réseau. Aucun autre rendez-vous n’est autorisé par le pilote.
4. Si cet essai fonctionne, convenir de la mise en service réelle avec l’équipe informée. Valider les personnes qui peuvent consulter la carte et la durée de conservation avant toute activation réelle.

Tests de base de données : depuis un dossier temporaire où PGlite 0.3.14 est disponible, définir `PGLITE_MODULE` vers son point d’entrée et appeler `node tools/verify-crm-trip-rls.mjs docs/crm-trajet-pilote.sql`. Les données sont fictives. La fonction de planification de la purge est simulée dans ce banc ; exécuter donc le contrôle du cron sur le vrai environnement de test.
