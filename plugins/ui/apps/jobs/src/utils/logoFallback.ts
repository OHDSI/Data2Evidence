// Prefect's LogoImage (prefect-ui-library) renders `<div class="logo-image"><img :src="logoUrl"></div>`
// with no error handling. Prefect < 3.9 stores block logo URLs on cdn.sanity.io, which now return 404,
// so the Blocks pages show broken images (#3757). When such an image fails to load, mark its box so
// CSS can show a fallback icon instead (see logoFallback.css). Clear the mark again when an image
// in that box loads, so a reused box with a working URL shows the real logo.

import './logoFallback.css'

export const LOGO_FALLBACK_CLASS = 'logo-image--fallback'

export function installLogoFallback(root: HTMLElement): () => void {
  const onLoadOrError = (event: Event): void => {
    const target = event.target
    if (!(target instanceof HTMLImageElement)) {
      return
    }
    target.closest('.logo-image')?.classList.toggle(LOGO_FALLBACK_CLASS, event.type === 'error')
  }

  // `load` and `error` from <img> do not bubble, so listen in the capture phase.
  root.addEventListener('error', onLoadOrError, true)
  root.addEventListener('load', onLoadOrError, true)

  return () => {
    root.removeEventListener('error', onLoadOrError, true)
    root.removeEventListener('load', onLoadOrError, true)
  }
}
