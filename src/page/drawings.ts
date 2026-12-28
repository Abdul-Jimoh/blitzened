/** Small drawings that are part of the page's own HTML, so that they come with the words. */
import { Html, html } from './html'

type Sign = 'paper' | 'reindeer' | 'magnifier'
const SIGNS: Record<Sign, string> = {
  // A sheet that has come off its clip.
  paper: '<g transform="rotate(-9 100 128)"><rect x="72" y="98" width="56" height="70" rx="2" fill="#fffdf6"/><path d="M80 114h40M80 124h34M80 134h38M80 144h22" stroke="#9aa7bf" stroke-width="3.4" stroke-linecap="round"/><path d="M79 132h41v7H79z" fill="#ffd666" opacity=".8"/></g><path d="M100 74v18" stroke="#c0282d" stroke-width="3.5" stroke-linecap="round"/><path d="M93 90l-6 13M107 90l6 13" stroke="#e8b64c" stroke-width="5" stroke-linecap="round"/><circle cx="100" cy="89" r="5" fill="#e8b64c"/>',
  reindeer: '<g fill="none" stroke="#f4e3c3" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M84 108c-4-12-16-14-20-30M68 90l-13-3M64 78l3-12M116 108c4-12 16-14 20-30M132 90l13-3M136 78l-3-12"/></g><path d="M74 118c-12-6-20-2-22 4 8 6 16 6 22 2zM126 118c12-6 20-2 22 4-8 6-16 6-22 2z" fill="#c98f58"/><path d="M100 104c18 0 28 12 27 26-1 18-14 38-27 38s-26-20-27-38c-1-14 9-26 27-26z" fill="#d9a066"/><ellipse cx="100" cy="153" rx="17" ry="14" fill="#f0cda0"/><circle cx="88" cy="130" r="4" fill="#23180f"/><circle cx="112" cy="130" r="4" fill="#23180f"/><circle cx="100" cy="148" r="9" fill="#e2382f"/><circle cx="97" cy="145" r="2.6" fill="#fff" opacity=".8"/>',
  magnifier: '<path d="M118 146l22 24" stroke="#e8b64c" stroke-width="10" stroke-linecap="round"/><circle cx="96" cy="122" r="33" fill="#eaf4ff"/><path d="M80 112h32M80 122h12M80 132h28" stroke="#8fa0bd" stroke-width="4" stroke-linecap="round"/><path d="M97 122h15" stroke="#e2382f" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 7"/><circle cx="96" cy="122" r="33" fill="none" stroke="#e8b64c" stroke-width="7"/>',
}

/** A front door in the snow with something hanging on it. It opens a little when somebody comes near. */
export const door = (sign: Sign, colour: string, dark: string): Html => new Html(`<svg class="door" viewBox="0 0 200 258" aria-hidden="true" focusable="false">
<path d="M22 246V98a78 78 0 0 1 156 0v148z" fill="#5b3a26"/><path d="M33 246V99a67 67 0 0 1 134 0v147z" fill="#ffd27a"/><path d="M33 246V99a67 67 0 0 1 134 0v147z" fill="url(#warm)"/>
<g class="leaf"><path d="M33 246V99a67 67 0 0 1 134 0v147z" fill="${colour}"/><path d="M66 246V42M100 246V32M134 246V42" stroke="${dark}" stroke-width="3" opacity=".55"/><path d="M33 196h134" stroke="${dark}" stroke-width="9" opacity=".45"/>${SIGNS[sign]}<circle cx="153" cy="176" r="6" fill="#f2c55c"/></g>
<path d="M12 104a88 88 0 0 1 176 0c0 9-13 11-15 1-1-7-8-8-10-1-2 9-12 8-13 0-3-14-6-24-14-34-6-6-12 2-17-3-9-9-30-9-38 0-5 5-12-2-17 3-8 10-12 20-14 34-1 8-11 9-13 0-2-7-9-6-10 1-2 10-15 8-15-1z" fill="#fff"/><path d="M12 104a88 88 0 0 1 176 0" fill="none" stroke="#cfe0f5" stroke-width="2"/>
<path d="M0 258c6-15 26-20 45-15 20-7 38-4 54-1 20-6 44-4 58 2 18-5 38 0 43 14z" fill="#fff"/><path d="M0 258c6-15 26-20 45-15 20-7 38-4 54-1 20-6 44-4 58 2 18-5 38 0 43 14" fill="none" stroke="#cfe0f5" stroke-width="2.5"/></svg>`)

export const warm = new Html('<svg class="hush" aria-hidden="true" focusable="false"><defs><radialGradient id="warm" cx=".5" cy=".6" r=".7"><stop offset="0" stop-color="#fff3cf"/><stop offset="1" stop-color="#ff9e3d"/></radialGradient></defs></svg>')

export const speaker = new Html('<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path d="M4 9.2v5.6h3.6L12.4 19V5L7.600 9.200z" fill="currentColor"/><path class="waves" d="M15.500 8.800a4.500 4.500 0 0 1 0 6.400M18 6.200a8.200 8.200 0 0 1 0 11.600" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="mute" d="M16 9.500l5 5m0-5l-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>')

/** A bulb with a cap, hanging from the wire. The number stands on it, so its colour is never the only sign. */
export const bulb = new Html('<svg viewBox="0 0 30 44" aria-hidden="true" focusable="false"><path d="M11 1h8v9h-8z" class="cap"/><path d="M15 9c8 5 11 11 11 18a11 11 0 0 1-22 0c0-7 3-13 11-18z" class="glass"/><path d="M9.500 22c.6-3 1.800-5.200 3.600-7" class="shine"/></svg>')

/** One row of strung lights for the pages that tell no story. */
export const garland = (count: number): Html => html`<div class="lights-row" aria-hidden="true">${Array.from({ length: count }, () => html`<i>${bulb}</i>`)}</div>`
