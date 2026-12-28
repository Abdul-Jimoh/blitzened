import { Html, html } from './html'

export interface Assets { css: string; js: string }

interface Page {
  title: string
  description: string
  path: string
  kind: 'home' | 'paper'
  body: Html
  head?: Html
  assets: Assets
  origin: string
  /** The menu's links. The owner's own page has none. */
  nav?: [string, string][]
}

const NAV: [string, string][] = [['/', 'The drill'], ['/report', 'The report'], ['/take-a-page-out', 'Take a page out'], ['/run-me-over', 'Run me over'], ['/the-test-of-the-test', 'The test of the test'], ['/how-it-works', 'How it works']]

export function layout({ title, description, path, kind, body, head, assets, origin, nav = NAV }: Page): string {
  return html`<!DOCTYPE html>
<html lang="en-GB" class="${kind}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="theme-color" content="#101714">
<link rel="canonical" href="${origin}${path}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:url" content="${origin}${path}">
<meta property="og:image" content="${origin}/pictures/share.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/besley.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/atkinson.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assets.css}">
${head}
<script>document.documentElement.classList.add('js')</script>
<script type="module" src="${assets.js}"></script>
</head>
<body>
<a class="skip" href="${kind === 'home' ? '/report' : '#main'}">${kind === 'home' ? 'Skip to the report' : 'Skip to the page'}</a>
<header class="bar">
<a class="name" href="/"${path === '/' && new Html(' aria-current="page"')}>Blitzened</a>
<details class="menu">
<summary>Menu</summary>
<nav aria-label="Pages"><ul>${nav.map(([href, name]) => html`<li><a href="${href}"${path === href && new Html(' aria-current="page"')}>${name}</a></li>`)}</ul>
<p class="picture-choice" hidden><button type="button" data-picture>Picture: moving</button></p></nav>
</details>
</header>
<main id="main">
${body}
</main>
</body>
</html>`.text
}
