# Plafond de l’offre sur la fiche véhicule

- **Fiche → Véhicule et vitrage → Offre commerciale** : sélectionner le modèle du barème renseigne marque et modèle dans le brouillon. Une correspondance exacte des champs existants est également reconnue. Pas d’appariement approximatif (C3 et C3 Aircross restent distincts).
- Sans facture Onify rattachée à l’affaire, le repère historique est indicatif, jamais présenté comme encaissé sur ce dossier. Dès qu’une facture active existe, on n’utilise plus le repère d’encaissement à sa place. Plusieurs factures, un dépassement du TTC, un paiement partiel ou une synchronisation incomplète ne donnent pas de plafond définitif.
- Pour une facture soldée, le palier dépend du TTC **encaissé selon Onify**. La marge de sécurité utilise l’encaissement ramené en HT au taux de la facture, moins l’achat HT et le reste minimum. Le montant est arrondi vers le bas sans passer sous l’offre minimale : si la marge est sous la cible, appliquer le minimum et afficher une alerte non bloquante. Ce calcul n’est ni une attestation bancaire ni une marge après pose, publicité et charges.
- Le coût de référence reste indicatif. Un coût d’achat exact peut être renseigné pour la simulation sans modifier la facture, le devis, le texte de l’offre ou le statut du dossier. Les options de la page publique sont affichées à titre de rappel, sans éligibilité automatique ni contact client.
- **Réglages → Offres commerciales** : seul le compte administrateur de l’espace peut écrire. Il peut modifier les seuils, plafonds, offre minimale, reste minimum et pas, ainsi que l’encaissement de référence, l’achat et un plafond plus bas par modèle. Pas de modification de l’offre déjà saisie. Les règles sont rechargées après modification.

## Import et activation

Appliquer la migration `20261216105000_bareme_offres_encaissees.sql`, puis charger séparément le catalogue dans l’espace voulu. Garder les montants privés hors du dépôt. Le format d’import utilise les colonnes de `modeles_offres` sans `workspace_id`, ajouté explicitement côté opérateur. Ne pas recopier le catalogue réel dans la Zone de test : utiliser des fiches et montants fictifs. L’activation consiste à créer une ligne dans `baremes_offres` pour l’espace. Ne pas réinitialiser une configuration déjà modifiée lors d’un réimport.

Pour une famille de véhicules, préparer le catalogue en prenant le plus bas des encaissements soldés vérifiés comme source de référence, et le plus haut des coûts d’achat observés comme repère prudent. Ne pas substituer des paiements partiels ou des prix non documentés. L’absence de prix ou d’encaissement est enregistrée en NULL. Un repère de famille n’est pas un prix garanti pour chaque génération ou option. Le catalogue est un instantané importé : modifier ses valeurs dans les réglages, pas dans le fichier d’origine.

Validation avant déploiement : test de rôles et d’isolation, sélection sur la fiche téléphone et ordinateur, changement de palier et de plafond par véhicule, règlement partiel et prix manquant. Ne pas déclencher le déploiement IONOS en fusionnant sans accord de validation.

## Recherche et création depuis la fiche

Saisir les premières lettres ou chiffres pour filtrer les propositions, puis choisir une ligne (clic, ou flèches et Entrée). La recherche ne modifie pas le véhicule tant qu'aucune ligne n'est choisie. Une saisie libre reste possible pour la fiche seule, sans créer une offre pour l'équipe.

Un administrateur peut ajouter un modèle et son offre depuis les suggestions. La création insère une ligne dans le barème de l'espace sans remplacer d'offre existante. Le montant saisi est le plafond du modèle et un repère indicatif en l'absence de facture active, distinct des encaissements constatés. Un règlement partiel ou incohérent ne donne toujours pas de plafond définitif. Le formulaire ne change pas les montants encaissés, ne promet rien au client et ne sauvegarde pas la fiche à sa place. L'ajout nécessite la colonne `offre_indicative` de la migration `20261216114500_offre_indicative_modele.sql`.

## Générations et variantes de pare-brise

Appliquer `20261217074000_variantes_offres_vehicules.sql` avant de publier l’interface. Les variantes partent d’une liste vide : aucun montant ni aucune offre existante n’est remplacé. L’administrateur associe une génération/période, les options exactes, le montant et éventuellement un coût d’achat HT à un modèle de son espace. Une variante peut être désactivée sans modifier les dossiers qui s’y réfèrent.

Sur la fiche, choisir explicitement une variante puis enregistrer le brouillon. Une variante non choisie, inactive, inconnue ou d’un autre modèle ne change pas l’offre générale de la famille. Aucun choix n’est inféré des libellés Onify. Avant règlement le montant propre à la variante reste indicatif ; après règlement, il plafonne le résultat, qui reste borné par les encaissements vérifiés, le coût d’achat et le barème général (dont le minimum). Le choix et le barème ne modifient jamais l’offre déjà annoncée.

Les variantes historiques non tarifées peuvent être insérées inactives avec un montant NULL après `20261217080000_variantes_offres_a_definir.sql`. Elles s’affichent « À définir » côté admin et restent invisibles côté dossier tant qu’aucun montant n’est saisi et que l’activation n’est pas enregistrée.
