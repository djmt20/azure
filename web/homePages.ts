import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { escapeHtml, fillPage, renderHead } from '../shared/seo.ts';
import { en } from './src/i18n/en.ts';
import { fr } from './src/i18n/fr.ts';

const messages = { en, fr };

export function homePage(template: string, site: string, language: 'en' | 'fr'): string {
  const t = messages[language];
  const addresses = { en: `${site}/`, fr: `${site}/fr` };
  const organization = { '@type': 'Organization', '@id': `${site}/#organization`, name: 'Hearth & Hand', url: addresses.en, description: en.siteDescription };
  const head = renderHead({
    language,
    title: t.siteTitle,
    description: t.siteDescription,
    addresses,
    structuredData: [{
      '@context': 'https://schema.org',
      '@graph': [
        organization,
        { '@type': 'WebSite', name: 'Hearth & Hand', url: addresses.en, inLanguage: ['en', 'fr'], publisher: { '@id': organization['@id'] } },
      ],
    }],
  });
  const products = language === 'fr' ? '/fr/products' : '/products';
  const other = language === 'fr' ? '<a href="/" hreflang="en" lang="en">English</a>' : '<a href="/fr" hreflang="fr" lang="fr">Français</a>';
  return fillPage(template, language, head, [
    '<main class="page-shell">',
    `<h1>${escapeHtml(t.discover.heroTitle)}</h1>`,
    `<p>${escapeHtml(t.discover.heroText)}</p>`,
    `<p>${escapeHtml(t.siteDescription)}</p>`,
    `<p><a href="${products}">${escapeHtml(t.discover.heroButton)}</a> · ${other}</p>`,
    '</main>',
  ].join(''));
}

/** For the cart and other pages that are only useful to the person using them. */
export function emptyPage(template: string): string {
  // The API fills in this same page for each product, so the markers stay.
  const head = renderHead({ language: 'en', title: en.siteTitle, description: en.siteDescription });
  return template.replace('<!--page-head-->', () => `<!--page-head-->\n    ${head}\n    `);
}

export const robotsText = (site: string) => `# Search engines and AI tools are welcome to read this site.\nUser-agent: *\nAllow: /\n\nSitemap: ${site}/sitemap.xml\n`;

/** Writes the pages that crawlers can read without running JavaScript. */
export function homePages(site: string): Plugin {
  let folder = '';
  return {
    name: 'home-pages',
    apply: 'build',
    configResolved: (config) => { folder = join(config.root, config.build.outDir); },
    closeBundle: () => {
      const template = readFileSync(join(folder, 'index.html'), 'utf8');
      const write = (name: string, text: string) => writeFileSync(join(folder, name), text);
      write('app.html', emptyPage(template));
      write('index.html', homePage(template, site, 'en'));
      write('fr.html', homePage(template, site, 'fr'));
      write('robots.txt', robotsText(site));
    },
  };
}
