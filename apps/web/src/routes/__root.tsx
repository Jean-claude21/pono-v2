import { useEffect, type ReactNode } from 'react';
import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router';
import * as m from '@/paraglide/messages.js';
import { getLocale } from '@/paraglide/runtime.js';
import { initBrowserMonitoring } from '@/lib/monitor';
import appCss from '@/styles/app.css?url';

/** The monogram as the tab icon (046): inline, so no static file can go missing. */
const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="5" fill="#15171a"/><path d="M9.5 17.5v-11h4a3.25 3.25 0 0 1 0 6.5h-4" fill="none" stroke="#f8f6f2" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
)}`;
/**
 * Pono's own visits, counted by Umami when its site is configured at build time (D-017). Nothing is
 * sent from the operator's pages, and no personal data: Umami keeps no cookie.
 */
const UMAMI_SITE = import.meta.env.VITE_UMAMI_WEBSITE_ID as string | undefined;
const UMAMI_SCRIPT =
  (import.meta.env.VITE_UMAMI_SCRIPT_URL as string | undefined) ??
  'https://cloud.umami.is/script.js';
/** Before the first paint, the theme the person chose (D-022); otherwise the computer decides. */
const THEME =
  'try{var t=localStorage.getItem("pono-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}';
const BEFORE_SEND =
  'window.ponoBeforeSend=function(t,p){return location.pathname.indexOf("/admin")===0?null:p}';

export const Route = createRootRoute({
  head: () => ({
    scripts: [
      { children: THEME },
      ...(UMAMI_SITE
        ? [
            { children: BEFORE_SEND },
            {
              src: UMAMI_SCRIPT,
              defer: true,
              'data-website-id': UMAMI_SITE,
              'data-before-send': 'ponoBeforeSend',
            },
          ]
        : []),
    ],
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: m.meta_title() },
      { name: 'description', content: m.meta_description() },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', type: 'image/svg+xml', href: FAVICON },
    ],
  }),
  component: () => (
    <Document>
      <Outlet />
    </Document>
  ),
});

function Document({ children }: Readonly<{ children: ReactNode }>) {
  // Browser errors go to the tracker once the page is interactive, when a DSN was built in (D-046).
  useEffect(() => {
    void initBrowserMonitoring();
  }, []);
  // Light or dark, set before paint by the theme script (D-022).
  return (
    <html lang={getLocale()} suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
