# Déclarations circonstanciées

Dans Documents sur un dossier, un administrateur saisit les circonstances et éventuellement l’immatriculation SIV d’un deuxième dossier unique du même client. Le partage d’un seul lien privé n’envoie ni SMS ni e-mail. Pour chaque véhicule, le destinataire complète le lieu, la date et l’heure, valide les faits et trace sa signature. Les deux déclarations sont enregistrées ensemble et le PDF individuel est disponible depuis chaque dossier. Le lien expiré n’empêche pas l’administrateur de récupérer un document déjà signé.

Le module ne remplace ni la vérification d’identité du déclarant ni la procédure demandée par l’assureur. Il n’envoie rien à Onify ni à l’assurance. Un lien non signé peut être révoqué ; le destinataire doit éviter de le transférer à un tiers. Une signature enregistrée ne peut pas être écrasée via ce parcours. L’expiration coupe l’accès par le lien mais ne supprime pas l’archive du dossier.

## Mise en service

1. Sur un environnement de test, appliquer la migration, déployer `claim-declarations` et construire le CRM. La vérification JWT est désactivée au niveau passerelle parce que les trois opérations client sont autorisées par le jeton du lien ; toutes les opérations de gestion vérifient explicitement le JWT et le rôle administrateur.
2. Sur deux dossiers fictifs du même contact, ouvrir Documents, créer le lien, l’ouvrir dans une session anonyme et renseigner deux lieux et signatures fictifs différents. Vérifier les deux PDF, l’affichage dans les deux dossiers, le refus d'une deuxième signature, l’expiration, la révocation et l’isolement des espaces.
3. Ne déployer le front sur le CRM principal qu’après contrôle de la migration et de la fonction et validation de la publication. Le workflow IONOS construit le front au merge ; il ne publie pas la migration ni la fonction.
