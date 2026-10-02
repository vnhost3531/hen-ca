// Web-only shell tweaks: iOS home-screen installs ignore the HTML viewport
// unless it declares viewport-fit=cover, so insets are applied to the document
// instead of relying on the native safe-area module.

const META_TAGS: [string, Record<string, string>][] = [
  ['link', {rel: 'manifest', href: '/manifest.webmanifest'}],
  ['link', {rel: 'icon', type: 'image/png', sizes: '192x192', href: '/icon-192.png'}],
  ['link', {rel: 'apple-touch-icon', href: '/apple-touch-icon.png'}],
  ['link', {rel: 'preconnect', href: 'https://fonts.googleapis.com'}],
  ['meta', {name: 'mobile-web-app-capable', content: 'yes'}],
  ['meta', {name: 'apple-mobile-web-app-capable', content: 'yes'}],
  ['meta', {name: 'apple-mobile-web-app-status-bar-style', content: 'default'}],
  ['meta', {name: 'apple-mobile-web-app-title', content: 'Hẹn Ca'}],
  ['meta', {name: 'theme-color', content: '#5B5BD6'}],
  ['meta', {name: 'description', content: 'Tạo dự án, lên lịch hẹn và trò chuyện.'}],
];

const GLOBAL_FONT_STYLE_ID = 'hen-ca-global-font';

export function applyWebBackground(backgroundColor:string) {
  if(typeof document==='undefined')return;
  document.documentElement.style.backgroundColor=backgroundColor;
  document.body.style.backgroundColor=backgroundColor;
  const root=document.getElementById('root');
  if(root)root.style.backgroundColor=backgroundColor;
}

export function applyWebGlobalFont() {
  if (typeof document === 'undefined') return;
  const fontFamily = '\"BeVietnamPro_400Regular\", sans-serif';
  document.body.style.fontFamily = fontFamily;
  let style = document.getElementById(GLOBAL_FONT_STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = GLOBAL_FONT_STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = `body, button, input, textarea, select { font-family: ${fontFamily}; }`;
}

export function applyWebDocumentMetadata() {
  if (typeof document === 'undefined') return;

  document.documentElement.setAttribute('translate', 'no');
  document.documentElement.style.height = '100%';
  document.documentElement.style.overflow = 'hidden';
  document.body.style.margin = '0';
  document.body.style.position = 'fixed';
  document.body.style.inset = '0';
  document.body.style.width = '100%';
  document.body.style.overscrollBehaviorY = 'none';

  let viewport = document.querySelector('meta[name="viewport"]');
  if (!viewport) {
    viewport = document.createElement('meta');
    viewport.setAttribute('name', 'viewport');
    document.head.appendChild(viewport);
  }
  viewport.setAttribute(
    'content',
    'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover, interactive-widget=resizes-visual'
  );

  for (const [tag, attributes] of META_TAGS) {
    const selector = Object.entries(attributes)
      .map(([key, value]) => `${key}="${value}"`)
      .join('][');
    if (document.head.querySelector(`${tag}[${selector}]`)) continue;
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    document.head.appendChild(element);
  }
}

// Sizes the app shell to the visible browser area, which shrinks when the
// on-screen keyboard opens on browsers that expose the VisualViewport API.
export function applyWebViewportInsets() {
  if (typeof window === 'undefined') return () => {};

  const apply = () => {
    const layoutHeight=Math.round(Math.max(window.innerHeight,document.documentElement.clientHeight));
    const visualViewport=window.visualViewport;
    const viewportHeight=Math.round(visualViewport?.height||layoutHeight);
    const viewportTop=Math.round(visualViewport?.offsetTop||0);
    document.documentElement.style.setProperty('--hen-ca-viewport-height', `${viewportHeight}px`);
    document.documentElement.style.setProperty('--hen-ca-safe-top', 'env(safe-area-inset-top, 0px)');
    document.documentElement.style.setProperty('--hen-ca-safe-bottom', 'env(safe-area-inset-bottom, 0px)');
    const root=document.getElementById('root');
    if(root){
      root.style.display='flex';
      root.style.position='fixed';
      root.style.top=`${viewportTop}px`;
      root.style.right='0';
      root.style.bottom='auto';
      root.style.left='0';
      root.style.width='100%';
      root.style.height=`${viewportHeight}px`;
      root.style.minHeight=`${viewportHeight}px`;
      root.style.flex='0 0 auto';
      root.style.overflow='hidden';
    }
  };

  apply();
  window.addEventListener('resize', apply);
  window.visualViewport?.addEventListener('resize', apply);
  window.visualViewport?.addEventListener('scroll', apply);
  return () => {
    window.removeEventListener('resize', apply);
    window.visualViewport?.removeEventListener('resize', apply);
    window.visualViewport?.removeEventListener('scroll', apply);
  };
}
