/**
 * Injects a stylesheet link into a ShadowRoot by reading the URL from a data attribute
 * on a script tag in the main document.
 *
 * @param shadow The ShadowRoot to inject the styles into.
 * @param scriptSelector The selector to find the script tag containing the styles URL.
 */
export function injectStylesToShadowRoot(
  shadow: ShadowRoot,
  scriptSelector = 'script[data-styles-url]'
) {
  const script = document.querySelector(scriptSelector);
  const stylesUrl = script?.getAttribute('data-styles-url');

  if (stylesUrl) {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = stylesUrl;
    shadow.appendChild(link);
  }
}
