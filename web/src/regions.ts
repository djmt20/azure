import type { Language } from './i18n';

export type DeliveryCountry = 'CA' | 'US';

interface CountryDetails {
  name: Record<Language, string>;
  /** Two-letter codes, which Stripe Tax uses to find the right rate. */
  regions: Array<[code: string, english: string, french?: string]>;
}

export const deliveryCountries: Record<DeliveryCountry, CountryDetails> = {
  CA: {
    name: { en: 'Canada', fr: 'Canada' },
    regions: [
      ['AB', 'Alberta'], ['BC', 'British Columbia', 'Colombie-Britannique'], ['MB', 'Manitoba'], ['NB', 'New Brunswick', 'Nouveau-Brunswick'],
      ['NL', 'Newfoundland and Labrador', 'Terre-Neuve-et-Labrador'], ['NT', 'Northwest Territories', 'Territoires du Nord-Ouest'], ['NS', 'Nova Scotia', 'Nouvelle-Écosse'],
      ['NU', 'Nunavut'], ['ON', 'Ontario'], ['PE', 'Prince Edward Island', 'Île-du-Prince-Édouard'], ['QC', 'Quebec', 'Québec'],
      ['SK', 'Saskatchewan'], ['YT', 'Yukon'],
    ],
  },
  US: {
    name: { en: 'United States', fr: 'États-Unis' },
    regions: [
      ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California', 'Californie'],
      ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia', 'District de Columbia'],
      ['FL', 'Florida', 'Floride'], ['GA', 'Georgia', 'Géorgie'], ['HI', 'Hawaii', 'Hawaï'], ['ID', 'Idaho'], ['IL', 'Illinois'],
      ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana', 'Louisiane'],
      ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'],
      ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'],
      ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico', 'Nouveau-Mexique'], ['NY', 'New York'],
      ['NC', 'North Carolina', 'Caroline du Nord'], ['ND', 'North Dakota', 'Dakota du Nord'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'],
      ['PA', 'Pennsylvania', 'Pennsylvanie'], ['RI', 'Rhode Island'], ['SC', 'South Carolina', 'Caroline du Sud'], ['SD', 'South Dakota', 'Dakota du Sud'],
      ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia', 'Virginie'],
      ['WA', 'Washington'], ['WV', 'West Virginia', 'Virginie-Occidentale'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
    ],
  },
};

/** Codes and names for a list of regions, in the reader's alphabetical order. */
export function regionOptions(country: DeliveryCountry, language: Language): Array<[code: string, name: string]> {
  return deliveryCountries[country].regions
    .map(([code, english, french]): [string, string] => [code, language === 'fr' ? french ?? english : english])
    .sort(([, a], [, b]) => a.localeCompare(b, language));
}
