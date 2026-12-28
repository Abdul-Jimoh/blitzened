/** What this device wants: the menu's switches. The device's own setting for movement counts until somebody chooses here. */
export type Switch = 'music' | 'narrator' | 'festive' | 'picture'

const calm = matchMedia('(prefers-reduced-motion: reduce)')
const read = (key: string) => { try { return localStorage.getItem(key) } catch { return null } }

export function wants(key: Switch): boolean {
  const kept = read(key)
  if (kept === 'on' || kept === 'moving') return true
  if (kept === 'off' || kept === 'still') return false
  return key === 'music' || key === 'narrator' || !calm.matches
}
/** The coloured lights don't have to move, so they are only off when somebody turned them off. */
export const lightsOn = (): boolean => read('festive') !== 'off'
export function choose(key: Switch, on: boolean): void { try { localStorage.setItem(key, on ? 'on' : 'off') } catch { /* a private window keeps nothing */ } }

/** Whether sound was turned on during this visit. It is never on by itself. */
export const heard = {
  get on(): boolean { try { return sessionStorage.getItem('sound') === 'on' } catch { return false } },
  set on(value: boolean) { try { sessionStorage.setItem('sound', value ? 'on' : 'off') } catch { /* the same */ } },
}
