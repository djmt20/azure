import { app } from '@azure/functions';
import { getLogger } from '../logger.js';
import { getStripeClient } from '../services/payments.js';
import { getServices } from '../services/registry.js';
import { checkStuckPayouts } from '../services/stuckPayouts.js';

app.timer('checkSellerPayouts', {
  // Every day at 13:00 UTC, which is morning in Canada and the US.
  schedule: '0 0 13 * * *',
  handler: async () => {
    const stuck = await checkStuckPayouts(getServices().database, getStripeClient());
    getLogger('payouts').info({ stuck }, 'Checked for unpaid sellers');
  },
});
