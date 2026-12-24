import { formatMoney, type Currency } from '../../../shared/currency.js';
import type { Language, ShippingAddress } from '../../../shared/types/entities.js';

interface EmailText {
  subject: string;
  text: string;
}

interface OrderSummary {
  id: string;
  /** Such as "Bowl × 2, Mug × 1". */
  items: string;
  total: number;
  /** What the buyer paid in, which the total and refund are in. */
  currency: Currency;
  /** Where the reader can see their orders. */
  link: string;
}

interface StuckPayout {
  orderId: string;
  /** YYYY-MM-DD. */
  placed: string;
  seller: string;
  owed?: number;
  currency: Currency;
  reason: string;
}

/** What a buyer paid for in one checkout, which may be one order from each of several sellers. */
interface OrderConfirmation {
  orders: Array<{
    id: string;
    seller: string;
    lines: Array<{ productName: string; variantLabel?: string | null; unitPrice: number; quantity: number }>;
  }>;
  currency: Currency;
  subtotal: number;
  /** As Stripe charged them. Missing only if Stripe left them out. */
  shipping?: number;
  tax?: number;
  total?: number;
  address: ShippingAddress;
  /** Where the buyer can see their orders. */
  link: string;
}

const COUNTRIES: Record<string, { en: string; fr: string }> = {
  CA: { en: 'Canada', fr: 'Canada' },
  US: { en: 'United States', fr: 'États-Unis' },
};

/** The lines of a confirmation, in either language. */
function confirmationText(confirmation: OrderConfirmation, language: Language, words: {
  intro: string; from: (seller: string, reference: string) => string; subtotal: string; shipping: string; tax: string;
  total: string; shipTo: string; see: string; colon: string;
}): string {
  const money = (amount: number) => formatMoney(amount, confirmation.currency, language);
  const { address } = confirmation;
  const orders = confirmation.orders.map(({ id, seller, lines }) => [
    words.from(seller, id.slice(0, 8)),
    ...lines.map(({ productName, variantLabel, unitPrice, quantity }) =>
      `  ${productName}${variantLabel ? ` (${variantLabel})` : ''} × ${quantity}${words.colon} ${money(Number(unitPrice) * quantity)}`),
  ].join('\n'));
  const totals = [
    `${words.subtotal}${words.colon} ${money(confirmation.subtotal)}`,
    ...(confirmation.shipping === undefined ? [] : [`${words.shipping}${words.colon} ${money(confirmation.shipping)}`]),
    ...(confirmation.tax === undefined ? [] : [`${words.tax}${words.colon} ${money(confirmation.tax)}`]),
    ...(confirmation.total === undefined ? [] : [`${words.total}${words.colon} ${money(confirmation.total)}`]),
  ];
  const place = [
    address.name,
    address.line1,
    ...(address.line2 ? [address.line2] : []),
    `${address.city}, ${address.region} ${address.postalCode}`,
    COUNTRIES[address.country]?.[language] ?? address.country,
  ];
  return `${words.intro}\n\n${orders.join('\n\n')}\n\n${totals.join('\n')}\n\n${words.shipTo}${words.colon}\n${place.join('\n')}\n\n${words.see}${words.colon}\n${confirmation.link}\n`;
}

export interface EmailWording {
  orderConfirmed(confirmation: OrderConfirmation): EmailText;
  refundRequested(order: OrderSummary, seller?: string): EmailText;
  refundApproved(order: OrderSummary, refund: { amount: number; payoutTakenBack: boolean; cancelled: boolean }): EmailText;
  refundDeclined(order: OrderSummary): EmailText;
  stuckPayouts(payouts: StuckPayout[], link: string): EmailText;
  passwordReset(link: string, minutes: number): EmailText;
  /** The 6-digit code that confirms an email address, typed in while setting up a store. */
  emailCode(code: string, minutes: number): EmailText;
}

const reference = ({ id }: OrderSummary) => id.slice(0, 8);

const enMoney = (amount: number, currency: Currency) => formatMoney(amount, currency, 'en');
const enOrder = (order: OrderSummary) => [
  `Order: ${order.id}`,
  `Items: ${order.items}`,
  `Price: ${enMoney(order.total, order.currency)} before shipping and tax`,
].join('\n');

const en: EmailWording = {
  orderConfirmed: (confirmation) => ({
    subject: 'Your Hearth & Hand order is confirmed',
    text: confirmationText(confirmation, 'en', {
      intro: 'Thank you for your order. Your payment went through, and each maker will send you their part.',
      from: (seller, reference) => `From ${seller} (order ${reference})`,
      subtotal: 'Items', shipping: 'Shipping', tax: 'Tax', total: 'Total paid', shipTo: 'Shipping to', see: 'See your orders', colon: ':',
    }),
  }),
  passwordReset: (link, minutes) => ({
    subject: 'Reset your Hearth & Hand password',
    text: `Someone asked to reset the password for your Hearth & Hand account. To choose a new one, open this link within ${minutes} minutes:\n\n${link}\n\nThe link works once. If you didn’t ask, you can ignore this email: your password stays the same.\n`,
  }),
  emailCode: (code, minutes) => ({
    subject: `Your Hearth & Hand code: ${code}`,
    text: `To confirm this email address for your Hearth & Hand store, enter this code within ${minutes} minutes:\n\n${code}\n\nIf you didn’t ask for it, you can ignore this email.\n`,
  }),
  refundRequested: (order, seller = 'A seller') => ({
    subject: `Refund request for order ${reference(order)}`,
    text: `${seller} has asked to refund an order. Nothing is refunded until you approve it.\n\n${enOrder(order)}\n\nSign in as an admin to approve or decline it:\n${order.link}\n`,
  }),
  refundApproved: (order, { amount, payoutTakenBack, cancelled }) => ({
    subject: `Order ${reference(order)} was refunded`,
    text: `The marketplace refunded the buyer ${enMoney(amount, order.currency)}, including shipping and tax.${payoutTakenBack ? ' Your payout for this order was taken back from your Stripe balance.' : ''}${cancelled ? ' The order is cancelled, so please do not ship it. Its items are back in stock.' : ''}\n\n${enOrder(order)}\n\nSee your orders:\n${order.link}\n`,
  }),
  refundDeclined: (order) => ({
    subject: `Refund request for order ${reference(order)} was declined`,
    text: `The marketplace declined your request to refund this order. No money has moved, and your payout is unchanged.\n\n${enOrder(order)}\n\nSee your orders:\n${order.link}\n`,
  }),
  stuckPayouts: (payouts, link) => {
    const one = payouts.length === 1;
    const details = payouts.map(({ orderId, placed, seller, owed, currency, reason }) => [
      `Seller: ${seller}`,
      `Order: ${orderId}, placed ${placed}`,
      ...(owed === undefined ? [] : [`Owed: ${enMoney(owed, currency)}`]),
      `Reason: ${reason}`,
    ].join('\n'));
    return {
      subject: one ? '1 seller payout is stuck' : `${payouts.length} seller payouts are stuck`,
      text: `The buyer has paid for ${one ? 'this order' : 'these orders'}, but the seller could not be paid. The marketplace just tried again, and will keep trying once a day.\n\n${details.join('\n\n')}\n\nOften the seller needs to finish or fix their Stripe setup, from their seller dashboard. If they cannot, you can refund the order instead:\n${link}\n`,
    };
  },
};

// Canadian French, with the same words as the website (web/src/i18n/fr.ts) and a non-breaking
// space (\u00a0) before colons and inside prices.
const frMoney = (amount: number, currency: Currency) => formatMoney(amount, currency, 'fr');
const frOrder = (order: OrderSummary) => [
  `Commande\u00a0: ${order.id}`,
  `Articles\u00a0: ${order.items}`,
  `Prix\u00a0: ${frMoney(order.total, order.currency)} avant livraison et taxes`,
].join('\n');

/** French for the usual reasons this app gives. Anything else, such as Stripe's own words, stays in English. */
export const frenchPayoutReasons: Record<string, string> = {
  'The checkout has no Stripe session': 'Le paiement n’a pas de session Stripe',
  'Paid through an older checkout, so it has to be paid out from Stripe by hand': 'Commande payée avec une ancienne version du paiement\u00a0: le versement doit être fait à la main dans Stripe',
  'The buyer has disputed this payment with their bank, so the payout is on hold': 'Le client a contesté ce paiement auprès de sa banque, alors le versement est suspendu',
  'Seller has no Stripe account': 'Le vendeur n’a pas de compte Stripe',
};

const fr: EmailWording = {
  orderConfirmed: (confirmation) => ({
    subject: 'Votre commande Hearth & Hand est confirmée',
    text: confirmationText(confirmation, 'fr', {
      intro: 'Merci pour votre commande. Votre paiement est accepté, et chaque artisan vous enverra ses articles.',
      from: (seller, reference) => `De ${seller} (commande ${reference})`,
      subtotal: 'Articles', shipping: 'Livraison', tax: 'Taxes', total: 'Total payé', shipTo: 'Livraison à', see: 'Voir vos achats', colon: '\u00a0:',
    }),
  }),
  passwordReset: (link, minutes) => ({
    subject: 'Réinitialiser votre mot de passe Hearth & Hand',
    text: `Quelqu’un a demandé à réinitialiser le mot de passe de votre compte Hearth & Hand. Pour en choisir un nouveau, ouvrez ce lien d’ici ${minutes}\u00a0minutes\u00a0:\n\n${link}\n\nLe lien ne fonctionne qu’une fois. Si vous n’avez rien demandé, ignorez ce courriel\u00a0: votre mot de passe reste le même.\n`,
  }),
  emailCode: (code, minutes) => ({
    subject: `Votre code Hearth & Hand\u00a0: ${code}`,
    text: `Pour confirmer cette adresse courriel pour votre boutique Hearth & Hand, entrez ce code d’ici ${minutes}\u00a0minutes\u00a0:\n\n${code}\n\nSi vous n’avez rien demandé, ignorez ce courriel.\n`,
  }),
  refundRequested: (order, seller = 'Un vendeur') => ({
    subject: `Demande de remboursement pour la commande ${reference(order)}`,
    text: `${seller} demande le remboursement d’une commande. Rien n’est remboursé tant que vous ne l’avez pas approuvé.\n\n${frOrder(order)}\n\nConnectez-vous comme administrateur pour approuver ou refuser la demande\u00a0:\n${order.link}\n`,
  }),
  refundApproved: (order, { amount, payoutTakenBack, cancelled }) => ({
    subject: `La commande ${reference(order)} a été remboursée`,
    text: `La boutique a remboursé ${frMoney(amount, order.currency)} au client, livraison et taxes comprises.${payoutTakenBack ? ' Votre versement pour cette commande a été repris de votre solde Stripe.' : ''}${cancelled ? ' La commande est annulée, alors ne l’expédiez pas. Ses articles sont de nouveau en stock.' : ''}\n\n${frOrder(order)}\n\nVoir vos commandes\u00a0:\n${order.link}\n`,
  }),
  refundDeclined: (order) => ({
    subject: `Demande de remboursement refusée pour la commande ${reference(order)}`,
    text: `La boutique a refusé votre demande de remboursement pour cette commande. Aucun argent n’a été déplacé, et votre versement reste le même.\n\n${frOrder(order)}\n\nVoir vos commandes\u00a0:\n${order.link}\n`,
  }),
  stuckPayouts: (payouts, link) => {
    const one = payouts.length === 1;
    const details = payouts.map(({ orderId, placed, seller, owed, currency, reason }) => [
      `Vendeur\u00a0: ${seller}`,
      `Commande\u00a0: ${orderId}, passée le ${placed}`,
      ...(owed === undefined ? [] : [`Montant dû\u00a0: ${frMoney(owed, currency)}`]),
      `Raison\u00a0: ${frenchPayoutReasons[reason] ?? reason}`,
    ].join('\n'));
    return {
      subject: one ? '1 versement à un vendeur est bloqué' : `${payouts.length} versements à des vendeurs sont bloqués`,
      text: `Le client a payé ${one ? 'cette commande' : 'ces commandes'}, mais le vendeur n’a pas pu être payé. La boutique vient de réessayer et réessaiera une fois par jour.\n\n${details.join('\n\n')}\n\nSouvent, le vendeur doit terminer ou corriger son inscription à Stripe dans son espace vendeur. S’il ne peut pas le faire, vous pouvez plutôt rembourser la commande\u00a0:\n${link}\n`,
    };
  },
};

export const emailWording: Record<Language, EmailWording> = { en, fr };
export type { EmailText, OrderConfirmation, OrderSummary };
