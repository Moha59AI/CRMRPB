# Synchronisation des contacts Onoff — exploitation

Périmètre : contacts des demandes CRM nouvelles et import historique **sur ordre explicite**, pour les deux membres professionnels autorisés au maximum. Aucun SMS, appel, changement de numéro, licence ou écrasement de contact. L'API Max existante est utilisée côté serveur; sa clé ne quitte jamais Vault. Référence API officielle : https://docs.onoffbusiness.com/api.yaml.

## Déploiement sans activation

1. Vérifier la révision Git de production ; appliquer la migration uniquement après autorisation. Elle crée des tables RLS privées et un cron ciblé. Aucune destination ni file historique ne sont créées; `contact_sync_enabled` et `contact_worker_enabled` sont faux par défaut. L'installation est donc inerte.
2. Déployer l'Edge `onoff-contact-sync` (JWT gateway désactivé comme le worker Meta, authentification interne par clé d'automatisation existante) et mettre à jour uniquement `onoff-admin` pour l'aperçu. Ne modifier aucun secret, webhook, process d'appel/SMS ni autre Edge. Déployer le frontend approuvé.
3. Depuis Paramètres > Intégrations > Onoff > Carnet de contacts, saisir les emails professionnels **expressément autorisés**, puis « Vérifier le carnet Onoff ». Cet aperçu GET liste l'organisation, rapproche les emails exacts, vérifie les lignes réellement attribuées et renvoie seulement l'identité du membre, sa ligne et les compteurs du carnet. Un compte absent, sans ligne active, ambigu ou inventaire incomplet n'est jamais activé. Il n'y a pas de création de membre ni de licence; l'API ne permet pas de confirmer le forfait individuel autrement que la ligne active et l'accès au carnet.

## Activation explicite (administrateur de base seulement)

- Enregistrer dans `onoff_contact_targets` les seuls résultats complets `ready` des membres approuvés : installation, slot 1 ou 2, member_ref exact, expected_email normalisé, line vérifiée (chiffres seuls), enabled=true. Ne pas modifier le nom/ligne/le membre d'une destination existante : son identité est immuable.
- Préparer les IDs de contacts historiques revus et dédupliqués par E164, sans les exporter dans le dépôt. Appeler `onoff_enqueue_history(installation_id,target_id,contact_ids)` **sur ordre explicite** pour chaque destination autorisée, lots de 500 IDs maximum. Les IDs appartenant à un autre workspace, fictifs, sans identité ou invalides sont refusés; rejouer un lot ne réinsère pas de tâche. Aucun import automatique des anciennes fiches à la migration.
- Activer ensuite les deux indicateurs pour l'installation exacte: contact_sync_enabled (nouvelles demandes) et contact_worker_enabled (traitement file). Vérifier que les seules cibles actives sont les membres approuvés. Le worker vérifie identité, ligne et carnet, puis crée uniquement prénom/nom/téléphone. S'il n'y a qu'un membre actif, ne pas ajouter le second tant que sa ligne n'est pas vérifiée. Le membre manquant pourra être ajouté explicitement plus tard.
- Pour le rattrapage facultatif, borner la sélection aux nouvelles demandes créées strictement entre l'horodatage du snapshot historique et l'instant de l'activation, avec workspace exact, `onoff_contact_eligible(source,raw_payload,meta_lead_id)`, identité valide, non archivées, et cibles autorisées. Vérifier le nombre avant insertion manuelle des seuls IDs dans la file (`origin='future'`, lead_id et target_id); pas de scan automatique du passé. Éviter les sources de migration Onify/demo. Ne jamais élargir cette fenêtre sans instruction.

## Fiabilité et suivi

Le wake asynchrone post-transaction déclenche le traitement des nouveaux leads; le cron minute traite les reprises et l'historique, avec priorité aux nouvelles demandes. Un seul job a un bail actif; les réservations uniques installation/membre/E164 empêchent de rejouer un POST incertain. Pour l'historique l'inventaire exact complet est chargé en mémoire dans une invocation (jamais stocké ou retourné), puis enrichi avec les créations confirmées. La ligne est revérifiée avant création. Les inventaires tronqués et incohérents font échouer le job sans POST. Le travail est séquentiel, 550 ms minimum entre requêtes Onoff, 30 jobs maximum par invocation et budget de démarrage 65 s. La cadence réelle dépend de la taille des carnets et de la latence; pas de garantie de durée.

Vérifier uniquement des compteurs agrégés par destination et origine:
```sql
select t.slot,j.origin,j.state,j.resolution,j.last_error,count(*)
from public.onoff_contact_jobs j join public.onoff_contact_targets t on t.id=j.target_id
group by t.slot,j.origin,j.state,j.resolution,j.last_error order by t.slot,j.origin,j.state;
```
`created` = réponse 201 vérifiée, `existing` = numéro déjà trouvé (y compris confirmation après timeout), `pending` = reprise avec backoff, `review` = identité ou POST incertain à examiner. Aucun nouveau POST après timeout/5xx sans preuve de rejet; les erreurs ne changent pas le lead. N'envoyer aucun secret/identité client dans les logs.

## Arrêt / rollback

Désactiver `contact_sync_enabled` et `contact_worker_enabled` sur l'installation exacte; désactiver les destinations si nécessaire. L'enqueue et les nouvelles réservations s'arrêtent; éventuellement une requête POST déjà partie peut se terminer, donc attendre la fin du bail et vérifier les compteurs. Ne supprimer aucun contact Onoff ni job/réservation, et ne désactiver ni le webhook SMS/appels ni les autres crons. Aucun changement de code d'ingestion existant n'est nécessaire.
