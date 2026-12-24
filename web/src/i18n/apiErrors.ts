/**
 * French for the messages the API sends in English. Anything not listed falls back to the page's own
 * wording for the failed action, so shoppers never see an untranslated message.
 * tests/i18n.test.ts checks that each of these is still in the API's code.
 */
export const frenchApiErrors: Record<string, string> = {
  'Invalid email or password': 'Courriel ou mot de passe incorrect.',
  'This reset link has expired or was already used. Ask for a new one.': 'Ce lien de réinitialisation a expiré ou a déjà servi. Demandez-en un nouveau.',
  'An account with this email already exists': 'Un compte existe déjà avec ce courriel.',
  'Authentication required': 'Connectez-vous pour continuer.',
  'Invalid access token': 'Votre session n’est plus valide. Reconnectez-vous.',
  'Invalid or expired access token': 'Votre session a expiré. Reconnectez-vous.',
  'Admin accounts cannot buy. Sign in with a customer account to shop.': 'Les comptes administrateur ne peuvent pas acheter. Connectez-vous avec un compte client pour faire vos achats.',
  'That code is wrong or has expired. Check the latest email, or ask for a new code.': 'Ce code est erroné ou a expiré. Vérifiez le dernier courriel ou demandez un nouveau code.',
  'Too many wrong codes. Ask for a new one.': 'Trop de codes erronés. Demandez-en un nouveau.',
  'Too many codes were sent. Try again in an hour.': 'Trop de codes ont été envoyés. Réessayez dans une heure.',
  'Confirm your email address before you set up your store.': 'Confirmez votre adresse courriel avant de créer votre boutique.',
  'Admin accounts cannot set up a store': 'Un compte administrateur ne peut pas créer de boutique.',
  'Insufficient permissions': 'Vous n’avez pas l’autorisation de faire cela.',
  'Request validation failed': 'Certains renseignements sont incorrects. Vérifiez-les et réessayez.',
  'An internal error occurred': 'Une erreur est survenue de notre côté. Réessayez dans un instant.',
  'We could not calculate tax for this delivery address. Please check it and try again.': 'Impossible de calculer les taxes pour cette adresse. Vérifiez-la et réessayez.',
  'Tax calculation is not configured: activate Stripe Tax for the platform account': 'Le calcul des taxes n’est pas configuré\u00a0: activez Stripe Tax pour le compte de la boutique.',
  'Stripe payout setup is not available yet': 'L’inscription aux paiements Stripe n’est pas encore offerte.',
  'Stripe did not return a hosted checkout URL': 'Stripe n’a pas ouvert la page de paiement. Réessayez.',
  'A seller profile is required': 'Un profil de vendeur est nécessaire.',
  'That storefront slug is already in use': 'Cette adresse web de boutique est déjà prise.',
  'That product slug is already in use': 'Cette adresse web de produit est déjà prise.',
  'Complete Stripe onboarding before creating a product': 'Terminez l’inscription à Stripe avant d’ajouter un produit.',
  'Admins cannot create a product without selecting a seller': 'Un administrateur ne peut pas ajouter de produit sans choisir un vendeur.',
  'Admin accounts cannot create seller Stripe accounts': 'Un compte administrateur ne peut pas créer de compte Stripe de vendeur.',
  'Your cart has items in more than one currency. Choose which to pay for first.': 'Votre panier contient des articles en plus d’une devise. Choisissez lesquels payer en premier.',
  'Your cart has nothing priced in that currency': 'Votre panier ne contient rien dans cette devise.',
  'Choose a variant of this product first': 'Choisissez d’abord une variante de ce produit.',
  'This product has no variants to choose from': 'Ce produit n’a aucune variante à choisir.',
  'This product belongs to another seller': 'Ce produit appartient à un autre vendeur.',
  'Choose the country where your business is based.': 'Choisissez le pays où votre entreprise est établie.',
  'This order has been refunded, so its status can no longer change': 'Cette commande a été remboursée\u00a0: son état ne peut plus changer.',
  'This order can no longer be refunded, or its refund is already under way': 'Cette commande ne peut plus être remboursée, ou son remboursement est déjà en cours.',
  'This order has no Stripe payment to refund': 'Cette commande n’a aucun paiement Stripe à rembourser.',
  'This order has no refund request waiting': 'Aucune demande de remboursement n’est en attente pour cette commande.',
  'This order has no rejected refund to settle': 'Cette commande n’a aucun remboursement refusé à régler.',
  'Only an admin can mark a rejected refund as repaid': 'Seul un administrateur peut marquer un remboursement refusé comme payé.',
  'Only paid orders can be refunded': 'Seules les commandes payées peuvent être remboursées.',
  'There is nothing to refund on this order': 'Il n’y a rien à rembourser sur cette commande.',
  'This order was paid through a different Stripe account, such as an earlier test one, so it cannot be refunded here': 'Cette commande a été payée avec un autre compte Stripe, par exemple un ancien compte d’essai. Elle ne peut pas être remboursée ici.',
  'The buyer has disputed this payment with their bank. Respond to the dispute in Stripe instead.': 'Le client a contesté ce paiement auprès de sa banque. Répondez plutôt à la contestation dans Stripe.',
  'The seller’s Stripe balance does not cover this refund yet, so the buyer has not been refunded. Try again once the balance is higher.': 'Le solde Stripe du vendeur ne couvre pas encore ce remboursement, alors le client n’a pas été remboursé. Réessayez quand le solde sera plus élevé.',
  'The buyer’s bank rejected this refund, and Stripe cannot send it to the same card again. The money is back in the marketplace’s Stripe balance, so the marketplace needs to pay the buyer another way.': 'La banque du client a refusé ce remboursement, et Stripe ne peut pas le renvoyer sur la même carte. L’argent est revenu dans le solde Stripe de la boutique, qui doit rembourser le client d’une autre façon.',
};

/** Messages that name a product, a seller or a number. */
export const frenchApiPatterns: Array<{ pattern: RegExp; fixedText: string; french: (...parts: string[]) => string }> = [
  {
    pattern: /^(.+) has only (\d+) units available$/s,
    fixedText: 'units available`',
    french: (product, count) => `Il ne reste que ${count} unité${Number(count) < 2 ? '' : 's'} de ${product}.`,
  },
  {
    // The seller changed or removed this choice after it was put in the cart.
    pattern: /^Product variant '[^']+' was not found$/,
    fixedText: "'Product variant'",
    french: () => 'Ce choix n’est plus offert. Choisissez-en un autre.',
  },
  {
    pattern: /^Only (\d+) units are available\.$/,
    fixedText: 'units are available.`',
    french: (count) => `Seulement ${count} unité${Number(count) < 2 ? ' est disponible' : 's sont disponibles'}.`,
  },
  {
    pattern: /^(.+) has not completed Stripe payment setup\. Remove their items to continue\.$/s,
    fixedText: 'has not completed Stripe payment setup. Remove their items to continue.`',
    french: (seller) => `${seller} n’a pas terminé son inscription aux paiements. Retirez ses articles pour continuer.`,
  },
  {
    pattern: /^(.+) is not yet ready to receive payments\. Remove their items to continue\.$/s,
    fixedText: 'is not yet ready to receive payments. Remove their items to continue.`',
    french: (seller) => `${seller} ne peut pas encore recevoir de paiements. Retirez ses articles pour continuer.`,
  },
  {
    pattern: /^This order was paid with an older checkout\. Refund it in the Stripe Dashboard instead\.$/,
    fixedText: 'This order was paid with an older checkout.',
    french: () => 'Cette commande a été payée avec une ancienne version du paiement. Remboursez-la dans le tableau de bord Stripe.',
  },
  {
    pattern: /^This payment has already been partly refunded in Stripe\. Refund it in the Stripe Dashboard instead\.$/,
    fixedText: 'This payment has already been partly refunded in Stripe.',
    french: () => 'Ce paiement a déjà été remboursé en partie dans Stripe. Terminez-le dans le tableau de bord Stripe.',
  },
];

/** The French for an API message, or undefined when it has none. */
export function frenchApiError(message: string): string | undefined {
  if (Object.hasOwn(frenchApiErrors, message)) return frenchApiErrors[message];
  for (const { pattern, french } of frenchApiPatterns) {
    const match = pattern.exec(message);
    if (match) return french(...match.slice(1));
  }
  return undefined;
}
