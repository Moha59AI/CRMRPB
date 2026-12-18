# Pilote devis CRM

Fiche dossier → **Facturation → Devis**. Le pilote permet à un administrateur
en Zone de test de préparer plusieurs devis pour un même dossier, de reprendre
les lignes usuelles, de sélectionner les options nécessaires et de vérifier
les montants HT, TVA et TTC. Le prix du vitrage et le temps de pose sont à
renseigner : aucun tarif d'achat n'est repris comme prix de vente. L'historique
Onify étiqueté « tous ses dossiers » appartient au contact, pas au seul rendez-vous.

## Activer un essai isolé

1. Installer la migration et l'Edge Function **sur un environnement de test**.
2. Ouvrir la **Zone de test** depuis le menu avec un administrateur autorisé.
   Le même site héberge les deux espaces, mais le module n’est ni visible ni
   utilisable dans le principal.
3. Ne pas renseigner les paramètres Onify du pilote : les brouillons restent
   locaux, même après réinitialisation de la Zone de test.
4. Le test d'écriture réel exige un tenant Onify séparé : renseigner son ID
   dans `ONIFY_QUOTES_EXPECTED_TEST_COMPANY_ID` et figer l’UUID du workspace via
   `ONIFY_QUOTES_PILOT_WORKSPACE`, mettre sa clé dans le coffre de
   cette zone (ne jamais copier la clé principale), vérifier la réponse de
   `/api/v1/tokens/test`, puis activer `ONIFY_QUOTES_PILOT_ALLOW_PUSH=true`.
   Contrôler qu'un double clic ne crée qu'un devis et relire le brouillon dans
   Onify. Le mode refuse explicitement le tenant principal connu.
5. Pour couper l’écriture distante, retirer les paramètres d’activation. Ne pas supprimer
   les devis distants ni les tentatives bloquées sans contrôle manuel.

L'API privée vérifie profil, workspace, Zone de test et identité effective.
Les lignes du devis sont validées des deux côtés. L'état/version sont mis à
jour de façon atomique avant création. Une erreur ambiguë ne peut pas déclencher
un nouvel essai. La prévisualisation peut différer d'un centime du calcul
Onify ; lorsqu'il est vérifié, le montant Onify est la référence.

## Non couvert par le pilote

Pas de création automatique de client, de modification Onify après
transfert, de finalisation, de signature, d'envoi au client, de conversion
en facture ou de rattachement Glass non documenté. Le brouillon CRM reste
attaché au dossier choisi ; côté Onify le contrat testé le lie au contact.
La facturation existante reste inchangée. Aucun déploiement principal inclus.
