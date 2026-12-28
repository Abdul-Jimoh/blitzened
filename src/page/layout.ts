import { garland, speaker } from './drawings'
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

const NAV: [string, string][] = [['/', 'The drill'], ['/report', 'The report'], ['/take-a-page-out', 'Take a page out'], ['/run-me-over', 'Run me over'], ['/can-you-trust-it', 'Can you trust it?'], ['/how-it-works', 'How it works']]

/** What anybody can turn off. Each device remembers its own. */
const SWITCHES: [string, string][] = [['music', 'Music'], ['narrator', 'Narrator'], ['festive', 'Snow and lights'], ['picture', 'Moving house']]

export function layout({ title, description, path, kind, body, head, assets, origin, nav = NAV }: Page): string {
  return html`<!DOCTYPE html>
<html lang="en-GB" class="${kind}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="theme-color" content="#0a1230">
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
<a class="skip" href="${kind === 'home' && nav.length > 0 ? '/report' : '#main'}">${kind === 'home' && nav.length > 0 ? 'Skip to the report' : 'Skip to the page'}</a>
<header class="bar">
<a class="name" href="/"${path === '/' && new Html(' aria-current="page"')}>Blitzened</a>
<div class="tools"><button type="button" class="sound" data-sound aria-pressed="false" aria-label="Sound" title="Sound" hidden>${speaker}</button>
<details class="menu">
<summary>Menu</summary>
<nav aria-label="Pages"><ul>${nav.map(([href, name]) => html`<li><a href="${href}"${path === href && new Html(' aria-current="page"')}>${name}</a></li>`)}</ul>
<ul class="switches" hidden>${SWITCHES.map(([key, name]) => html`<li><button type="button" role="switch" aria-checked="true" data-switch="${key}">${name}</button></li>`)}</ul></nav>
</details></div>
</header>
${kind === 'paper' && garland(16)}
<main id="main"${kind === 'paper' && html` class="field"`}>
${body}
</main>
</body>
</html>`.text
}
