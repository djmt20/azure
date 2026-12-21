/** Builds the parts of a page that search engines, AI tools and link previews read. */
export interface PageHead {
  language: 'en' | 'fr';
  title: string;
  description: string;
  /** Full addresses of this page in each language, when it should be found. */
  addresses?: { en: string; fr: string };
  image?: string;
  type?: 'website' | 'product';
  /** schema.org descriptions of what is on the page. */
  structuredData?: object[];
}

// The head can already hold something: the empty page asks not to be indexed.
const HEAD = /<!--page-head-->[\s\S]*?<!--\/page-head-->/;
const BODY = /<!--page-body-->/;

/** Sellers write much of this text, so everything goes through here before it reaches a page. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

/** JSON that cannot close the script element it sits in. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function shorten(text: string, length: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= length) return clean;
  const cut = clean.slice(0, length - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), length / 2))}…`;
}

export function renderHead({ language, title, description, addresses, image, type = 'website', structuredData = [] }: PageHead): string {
  const meta = (key: 'name' | 'property', name: string, content: string) => `<meta ${key}="${name}" content="${escapeHtml(content)}" />`;
  const link = (attributes: string, href: string) => `<link ${attributes} href="${escapeHtml(href)}" />`;
  const tags = [`<title>${escapeHtml(title)}</title>`, meta('name', 'description', description)];
  if (!addresses) return [...tags, meta('name', 'robots', 'noindex')].join('\n    ');
  return [
    ...tags,
    meta('name', 'robots', 'index, follow, max-image-preview:large'),
    link('rel="canonical"', addresses[language]),
    link('rel="alternate" hreflang="en"', addresses.en),
    link('rel="alternate" hreflang="fr"', addresses.fr),
    link('rel="alternate" hreflang="x-default"', addresses.en),
    meta('property', 'og:site_name', 'Hearth & Hand'),
    meta('property', 'og:type', type),
    meta('property', 'og:title', title),
    meta('property', 'og:description', description),
    meta('property', 'og:url', addresses[language]),
    meta('property', 'og:locale', language === 'fr' ? 'fr_CA' : 'en_CA'),
    ...(image ? [meta('property', 'og:image', image)] : []),
    meta('name', 'twitter:card', image ? 'summary_large_image' : 'summary'),
    ...structuredData.map((data) => `<script type="application/ld+json">${scriptJson(data)}</script>`),
  ].join('\n    ');
}

/** Puts a page's head and readable content into the built website's empty page. React replaces the content. */
export function fillPage(template: string, language: 'en' | 'fr', head: string, body: string): string {
  // Replacer functions, because text such as "$&" would otherwise be treated as a pattern.
  return template
    .replace(/<html lang="[^"]*">/, () => `<html lang="${language}">`)
    .replace(HEAD, () => head)
    .replace(BODY, () => body);
}
