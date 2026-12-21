import { app } from '@azure/functions';
import { getLogger } from '../logger.js';
import { getServices } from '../services/registry.js';
import { translateMissingDescriptions } from '../services/translation.js';

app.timer('translateDescriptions', {
  // Every hour, at 20 minutes past.
  schedule: '0 20 * * * *',
  handler: async () => {
    const translated = await translateMissingDescriptions(getServices().database);
    getLogger('translation').info({ translated }, 'Checked for descriptions without French');
  },
});
