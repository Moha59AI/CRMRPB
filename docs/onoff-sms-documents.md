# Envoi individuel d’un lien de dépôt depuis le CRM

Le bouton Documents ouvre un aperçu. Une personne habilitée doit cliquer sur **Envoyer avec Onoff** pour chaque destinataire. Une seule ligne professionnelle par espace est configurée pour ce parcours. Les appels, les SMS libres et les autres automatismes du CRM conservent leurs réglages.

## Avant activation

- Faire valider le traitement du numéro du client et du SMS contenant son lien privé par Make. Utiliser une organisation européenne et une ligne Onoff autorisée pour ces envois. Vérifier la disponibilité de la ligne dans le module et les conditions du forfait.
- Vérifier que le webhook SMS d’Onoff est authentifié et qu’il couvre la ligne choisie. Garder les URL et secrets existants du CRM. Le webhook actuel transmet les événements à la fonction onoff-webhook.
- Pour cette version, configurer uniquement une ligne déjà vérifiée dans onoff_contact_targets, active, affectée à la même installation dans onoff_call_lines. L’expéditeur peut être le titulaire de cette ligne ou le propriétaire administrateur de l’installation. Le numéro contrôlé dans l’aperçu est celui de la ligne, même lorsque le propriétaire déclenche l’envoi.

## Scénario Make

1. Créer un scénario à déclenchement immédiat avec **Webhooks → Custom webhook**. Configurer une clé dédiée aléatoire de 32 caractères ou plus, transmise dans x-make-apikey. Utiliser les paramètres de confidentialité disponibles pour limiter les traces et les accès. Le lien du portail est confidentiel.
2. Définir trois champs texte obligatoires, from, to et message. Les deux numéros sont au format international avec le signe +. Ajouter un filtre sur la valeur exacte de from correspondant à la ligne autorisée. Écarter les destinataires autres que les mobiles français et les textes dépourvus du lien de dépôt attendu.
3. Ajouter **Onoff Business → Send SMS** et établir la connexion depuis l’interface officielle. Sélectionner la même ligne d’envoi fixe. Utiliser to pour le destinataire et message pour le texte. Ne jamais tester le module connecté avec les données d’un client. Garder les relances automatiques et la relecture des exécutions en erreur désactivées.
4. Activer le scénario après vérification. La réponse HTTP de Make vaut uniquement acceptation de la requête. Seul un événement SMS sortant authentifié par Onoff avec le bon lien, le bon destinataire et la bonne ligne fait foi. Aucune preuve de livraison au terminal n’est fournie.

## Côté serveur

- Appliquer les migrations de réservation et de confirmation, dans cet ordre. Déployer les fonctions onoff-documents, onoff-webhook et onoff-admin avec leurs dépendances partagées avant le client web. Vérifier les réglages JWT dans supabase/config.toml.
- Dans Supabase Vault, créer exclusivement côté serveur le secret onoff_make_docs_<workspace_id>. Le contenu est un objet JSON avec les propriétés targetId (UUID de la ligne déjà vérifiée dans onoff_contact_targets), hook (URL HTTPS du webhook Make européen) et key (clé de ce webhook). Ne pas mettre ces valeurs dans le navigateur des commerciaux, le dépôt, une URL publique ou les journaux. Ne pas remplacer les clés Onoff existantes.
- Sans ce secret, le parcours reste manuel. Pour interrompre la transmission, désactiver le scénario et retirer la configuration de ce relais. Vérifier les demandes en attente avant tout nouvel envoi.
- L’automatisation ne traite que les mobiles français. Une nouvelle demande peut remplacer un ancien lien, même si le transport est interrompu. Les pièces déjà reçues restent disponibles. Une demande ambiguë reste bloquée pour ce dossier pendant 30 minutes. Vérifier la conversation dans Onoff avant de renouveler un lien. L’envoi d’un même lien est réservé une seule fois.
- Valider les tests locaux avec node --test. Pour une recette de bout en bout, utiliser un dossier de démonstration et un mobile interne explicitement autorisé. Vérifier les refus de double clic et de numéro modifié et la présence d’une seule confirmation dans le CRM avec le lien masqué.

[Module Onoff Business](https://apps.make.com/onoff-business) · [Webhooks Make](https://apps.make.com/gateway) · [Événements Onoff](https://docs.onoffbusiness.com/webhook/introduction)
