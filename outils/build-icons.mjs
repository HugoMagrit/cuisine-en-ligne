// Génère site/js/icons.js à partir des icônes Lucide (licence ISC) utilisées par l'appli.
// Usage : npm install puis node outils/build-icons.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const NAMES = `house chevron-left chevron-right chevron-down chevron-up x check plus minus search sliders-horizontal trash-2 pencil
settings refresh-cw smartphone monitor wifi wifi-off triangle-alert circle-check circle-alert info sun moon sun-moon download upload
folder-open calendar calendar-days eye copy undo-2 clock archive radar sparkles square-pen file-down inbox circle-plus star heart
ellipsis link external-link image image-plus camera chef-hat utensils utensils-crossed soup salad pizza beef fish drumstick croissant
cake-slice cookie egg egg-fried wheat flame leaf cooking-pot sandwich citrus carrot apple ham shrimp bean milk shopping-cart
shopping-basket list-checks square square-check snowflake timer users hourglass arrow-up arrow-down list-plus notebook-pen book-open
shapes rotate-ccw calendar-plus calendar-check sprout dumbbell door-open user-plus share-2 crown user log-out eye-off cloud cloud-off key-round mail`.split(/\s+/);

const out = {};
for (const n of [...new Set(NAMES)]) {
  const svg = readFileSync(new URL(`../node_modules/lucide-static/icons/${n}.svg`, import.meta.url), 'utf8');
  out[n] = svg.replace(/<!--[\s\S]*?-->/g, '').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
    .replace(/\s*\n\s*/g, '').replace(/\s+\/>/g, '/>').trim();
}
const js = `// Généré par outils/build-icons.mjs — icônes Lucide (https://lucide.dev, licence ISC). Ne pas modifier à la main.
export const ICONS = ${JSON.stringify(out, null, 0).replace(/","/g, '",\n"')};
`;
writeFileSync(new URL('../site/js/icons.js', import.meta.url), js);
console.log(`${Object.keys(out).length} icônes écrites dans site/js/icons.js (${js.length} octets)`);
