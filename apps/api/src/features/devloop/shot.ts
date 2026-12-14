import { q } from './domain.js';

/**
 * A look at the preview for the agent (D-038): the dev server's page opened in the server's own
 * browser (Chromium through Playwright, on the Pono server template), as a JPEG the chat can show,
 * with the page's answer and the errors its console printed. Nothing leaves the server but that.
 */

export type Device = 'desktop' | 'mobile';

const VIEWPORTS: Record<Device, { width: number; height: number }> = {
  desktop: { width: 1280, height: 800 },
  mobile: { width: 390, height: 844 },
};

/** A path of the site: `/`, `/blog/a?x=1`; nothing that leaves it. */
export const PREVIEW_PATH = /^\/[\w\-./~%?=&+#]*$/;

const SCRIPT = `
import base64, json, sys
cfg = json.loads(sys.argv[1])
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    print("<<<shot>>>no_browser")
    sys.exit(0)
errors = []
status = None
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": cfg["width"], "height": cfg["height"]})
    page.on("console", lambda m: errors.append(m.text[:300]) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)[:300]))
    try:
        answer = page.goto(cfg["url"], wait_until="networkidle", timeout=20000)
        status = answer.status if answer else None
    except Exception as e:
        errors.append(("navigation: " + str(e))[:300])
    page.wait_for_timeout(300)
    facts = None
    try:
        facts = page.evaluate("""() => {
          const fam = (el) => (el ? getComputedStyle(el).fontFamily : null);
          const loaded = [];
          document.fonts.forEach((f) => { if (f.status === "loaded") loaded.push(f.family.replace(/["']/g, "")); });
          const imgs = Array.from(document.images);
          return {
            title: document.title || "",
            description: (document.querySelector("meta[name=description]") || {}).content || "",
            lang: document.documentElement.lang || "",
            h1Font: fam(document.querySelector("h1")),
            bodyFont: fam(document.body),
            fontsLoaded: Array.from(new Set(loaded)).slice(0, 10),
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            imagesWithoutAlt: imgs.filter((i) => !i.hasAttribute("alt")).length,
            h1Count: document.querySelectorAll("h1").length,
            text: (document.body.innerText || "").slice(0, 20000),
            heroImage: (() => {
              const W = window.innerWidth, H = window.innerHeight;
              let best = 0;
              for (const el of document.querySelectorAll("img, picture, video, svg, canvas, [style*='background-image'], section, header, div")) {
                const cs = getComputedStyle(el);
                const media = ["IMG", "PICTURE", "VIDEO", "CANVAS"].includes(el.tagName) || (el.tagName === "svg" && el.getBoundingClientRect().width > 200) || (cs.backgroundImage && cs.backgroundImage.startsWith("url("));
                if (!media || cs.visibility === "hidden" || cs.display === "none") continue;
                const b = el.getBoundingClientRect();
                const w = Math.max(0, Math.min(b.right, W) - Math.max(b.left, 0));
                const h = Math.max(0, Math.min(b.bottom, H) - Math.max(b.top, 0));
                best = Math.max(best, (w * h) / (W * H));
              }
              return Math.round(best * 1000) / 1000;
            })(),
            contentWidth: (() => {
              const W = window.innerWidth;
              let left = W, right = 0;
              for (const el of document.querySelectorAll("h1, h2, h3, p, li, img, form, table, figure, picture, video")) {
                if (el.closest("header, nav, footer")) continue;
                let b = el.getBoundingClientRect();
                if (["H1", "H2", "H3", "P", "LI"].includes(el.tagName)) { const r = document.createRange(); r.selectNodeContents(el); b = r.getBoundingClientRect(); }
                if (b.width < 2 || b.height < 2 || b.top > window.innerHeight * 3) continue;
                left = Math.min(left, Math.max(0, b.left));
                right = Math.max(right, Math.min(W, b.right));
              }
              return right > left ? Math.round(((right - left) / W) * 1000) / 1000 : 0;
            })(),
          };
        }""")
    except Exception as e:
        errors.append(("facts: " + str(e))[:300])
    data = page.screenshot(type="jpeg", quality=62)
    browser.close()
print("<<<meta>>>" + json.dumps({"status": status, "errors": errors[:10], "facts": facts}))
print("<<<shot>>>" + base64.b64encode(data).decode())
`;

/**
 * Installs the capture's browser for the system Python, once (038, 039): Playwright in the user's
 * site packages, Chromium, then its system libraries. Quiet, idempotent, bounded by the caller's
 * timeout.
 */
export function browserInstallCommand(): string {
  return [
    '/usr/bin/python3 -c "import playwright" 2>/dev/null',
    '|| { /usr/bin/python3 -m pip install --user --quiet --break-system-packages playwright 2>/dev/null || /usr/bin/python3 -m pip install --user --quiet playwright; }',
    '&& /usr/bin/python3 -m playwright install chromium >/dev/null 2>&1',
    // Chromium also needs system libraries (libnspr4…): installed with the sandbox's own sudo when
    // it allows it without a password, as Playwright lists them; otherwise skipped.
    '&& { sudo -n true 2>/dev/null && sudo -n -E HOME="$HOME" /usr/bin/python3 -m playwright install-deps chromium >/dev/null 2>&1 || true; }',
    // 136: without sudo (the real test's sandbox), the same libraries are fetched as packages by apt
    // into the user's own folders and unpacked under ~/.pono-libs, which the capture adds to its path.
    '&& { sudo -n true 2>/dev/null || { command -v apt-get >/dev/null && command -v dpkg >/dev/null && {',
    'A="-o Dir::State::Lists=$HOME/.pono-apt/lists -o Dir::Cache=$HOME/.pono-apt/cache -o Debug::NoLocking=1";',
    'mkdir -p $HOME/.pono-apt/lists/partial $HOME/.pono-apt/cache/archives/partial $HOME/.pono-apt/debs $HOME/.pono-libs;',
    'apt-get $A update >/dev/null 2>&1;',
    `(cd $HOME/.pono-apt/debs && apt-get $A download ${CHROMIUM_LIBS} >/dev/null 2>&1);`,
    'for f in $HOME/.pono-apt/debs/*.deb; do dpkg -x "$f" $HOME/.pono-libs; done; }; } || true; }',
  ].join(' ');
}

/** The Debian packages Chromium needs and a bare sandbox lacks (seen in the real test, 136). */
const CHROMIUM_LIBS = [
  'libnspr4',
  'libnss3',
  'libatk1.0-0',
  'libatk-bridge2.0-0',
  'libdbus-1-3',
  'libxcomposite1',
  'libxdamage1',
  'libxfixes3',
  'libxrandr2',
  'libgbm1',
  'libxkbcommon0',
  'libasound2',
  'libatspi2.0-0',
  'libwayland-server0',
  'libdrm2',
  'libxi6',
  'libxext6',
  'libxrender1',
  'libx11-6',
  'libxcb1',
  'libxau6',
  'libxdmcp6',
  'libbsd0',
  'libmd0',
  'libexpat1',
].join(' ');

/** The user-space libraries (136), first in the capture's library path when they exist. */
const LIBS_PATH =
  'LD_LIBRARY_PATH="$HOME/.pono-libs/usr/lib/x86_64-linux-gnu:$HOME/.pono-libs/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"';

export function shotCommand(input: {
  port?: number;
  path: string;
  device: Device;
  /** 104: an address online (the production), for the « before » of a task. */
  base?: string;
}): string {
  const cfg = JSON.stringify({
    url: input.base
      ? `${input.base.replace(/\/$/, '')}${input.path}`
      : `http://127.0.0.1:${input.port}${input.path}`,
    ...VIEWPORTS[input.device],
  });
  // The system Python: the server's own venv (~/.venv) comes first in PATH and hides Playwright.
  return `${LIBS_PATH} /usr/bin/python3 -c ${q(SCRIPT)} ${q(cfg)}`;
}

/** What the page shows a person, read in the browser with the capture (035). */
export interface PageFacts {
  title: string;
  description: string;
  lang: string;
  h1Font: string | null;
  bodyFont: string | null;
  fontsLoaded: string[];
  overflow: boolean;
  imagesWithoutAlt: number;
  h1Count: number;
  text: string;
  /** 144: the largest image's share of the first screen (0 to 1); absent from older captures. */
  heroImage?: number;
  /** 144: the share of the width the content spans over the first three screens (0 to 1). */
  contentWidth?: number;
}

export type ShotReading =
  | { ok: true; image: string; status: number | null; errors: string[]; facts: PageFacts | null }
  | { ok: false; reason: 'no_browser' | 'no_answer' };

export interface DesignFinding {
  code: string;
  device?: Device;
  what: string;
}

/**
 * What a person would notice first (035), from the page itself: the browser's default fonts, a page
 * wider than the phone, images without a text, a missing title or description, the template's
 * demonstration still there. Each finding says what to fix; the screenshots show the rest.
 */
export function designFindings(
  pages: { device: Device; facts: PageFacts | null }[],
  demoMarkers: string[] = [],
): DesignFinding[] {
  const out: DesignFinding[] = [];
  const first = pages.find((p) => p.facts)?.facts;
  if (!first) return [{ code: 'design.unreadable', what: 'The page could not be read.' }];
  if (first.fontsLoaded.length === 0)
    out.push({
      code: 'design.system_fonts',
      what: `No web font is loaded: the page shows the browser defaults (${first.h1Font ?? '?'} / ${first.bodyFont ?? '?'}). Choose and load a display and a body face that suit the subject.`,
    });
  for (const p of pages)
    if (p.facts?.overflow)
      out.push({
        code: 'design.overflow',
        device: p.device,
        what: 'The page is wider than the screen: something pushes the layout sideways.',
      });
  if (first.imagesWithoutAlt > 0)
    out.push({
      code: 'design.image_alt',
      what: `${first.imagesWithoutAlt} image(s) have no alt text.`,
    });
  if (!first.title.trim()) out.push({ code: 'design.no_title', what: 'The page has no title.' });
  if (!first.description.trim())
    out.push({
      code: 'design.no_description',
      what: 'The page has no meta description (search engines show it).',
    });
  if (!first.lang) out.push({ code: 'design.no_lang', what: 'The html element has no lang.' });
  if (first.h1Count !== 1)
    out.push({
      code: 'design.h1',
      what: `The page has ${first.h1Count} main headings (h1): it should have exactly one.`,
    });
  const left = demoMarkers.filter((m) => first.text.includes(m) || first.title.includes(m));
  if (left.length)
    out.push({
      code: 'design.demo_left',
      what: `The template's demonstration is still on the page: ${left.join(', ')}. Replace it with the brief; never invent figures.`,
    });
  return out;
}

export function readShot(stdout: string): ShotReading {
  const shot = stdout.split('<<<shot>>>')[1]?.trim();
  if (shot === 'no_browser') return { ok: false, reason: 'no_browser' };
  if (!shot || !/^[A-Za-z0-9+/=]+$/.test(shot)) return { ok: false, reason: 'no_answer' };
  const metaLine = stdout.split('<<<meta>>>')[1]?.split('\n')[0] ?? '{}';
  let meta: { status?: number | null; errors?: string[]; facts?: PageFacts | null } = {};
  try {
    meta = JSON.parse(metaLine) as typeof meta;
  } catch {
    meta = {};
  }
  return {
    ok: true,
    image: shot,
    status: meta.status ?? null,
    errors: meta.errors ?? [],
    facts: meta.facts ?? null,
  };
}
