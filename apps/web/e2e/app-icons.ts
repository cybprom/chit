// Renders the app icons into public/icons: the word "Tally" in Bricolage 600 --ink on --page,
// no illustration (DESIGN §10.30), from the shipped woff2 and the theme's own values.
// Run: pnpm --filter chit-web icons
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

const root = new URL('../', import.meta.url)
const theme = readFileSync(new URL('src/styles/theme.css', root), 'utf8')
const token = (name: string): string => {
  const value = new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(theme)?.[1]
  if (value === undefined) throw new Error(`theme.css has no ${name}`)
  return value
}
const font = readFileSync(new URL('public/fonts/bricolage-grotesque/bricolage-grotesque-latin-opsz-wght.woff2', root)).toString('base64')

// `width`: the word's share of the icon. A maskable icon keeps it inside the central safe circle.
const icons = [
  { name: 'tally-180.png', size: 180, width: 0.72 },
  { name: 'tally-192.png', size: 192, width: 0.72 },
  { name: 'tally-512.png', size: 512, width: 0.72 },
  { name: 'tally-maskable-512.png', size: 512, width: 0.56 },
]

const html = (size: number, width: number) => `<!doctype html><style>
@font-face { font-family: B; font-weight: 400 600; src: url(data:font/woff2;base64,${font}) format("woff2"); }
html, body { margin: 0; }
body { width: ${size}px; height: ${size}px; display: grid; place-items: center; background: ${token('--color-page')}; }
span { font: 600 100px B; color: ${token('--ink')}; white-space: nowrap; }
</style><span>Tally</span><script>
document.fonts.ready.then(() => {
  const s = document.querySelector('span');
  s.style.fontSize = (100 * ${size * width} / s.getBoundingClientRect().width) + 'px';
  document.body.dataset.ready = '1';
});
</script>`

const out = new URL('public/icons/', root)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
for (const { name, size, width } of icons) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(html(size, width))
  await page.waitForSelector('body[data-ready]')
  if (!(await page.evaluate(() => document.fonts.check('600 16px B')))) throw new Error('Bricolage did not load')
  await page.screenshot({ path: new URL(name, out).pathname })
  await page.close()
}
await browser.close()
