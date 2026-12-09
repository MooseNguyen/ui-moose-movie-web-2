import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getTranslations } from 'next-intl/server';
import { ImageResponse } from 'next/og';
import sharp from 'sharp';
import type { AppLocale } from '@/i18n/routing';
import { SITE_NAME } from '@/lib/seo';

/** Open Graph card size recommended by Facebook, X and Zalo. */
export const OG_SIZE = { width: 1200, height: 630 };
/**
 * JPEG, not next/og's PNG: with a photographic poster the PNG weighs
 * 400–700 KB, over what some apps (e.g. WhatsApp, ~300 KB) still preview.
 */
export const OG_CONTENT_TYPE = 'image/jpeg';
const JPEG_QUALITY = 82;

/** Dark card colors. */
const BACKGROUND = '#0a0a0a';
const FOREGROUND = '#fafafa';
const MUTED = '#a3a3a3';
const ACCENT = '#f59e0b';

// The default font of next/og has no Vietnamese glyphs: titles would render
// as boxes. Be Vietnam Pro is the site font (src/app/[locale]/layout.tsx).
const FONT_DIR = join(process.cwd(), 'src', 'app', 'fonts');
let fonts: Promise<ConstructorParameters<typeof ImageResponse>[1]> | null =
  null;

function loadFonts() {
  fonts ??= Promise.all([
    readFile(join(FONT_DIR, 'BeVietnamPro-Regular.ttf')),
    readFile(join(FONT_DIR, 'BeVietnamPro-Bold.ttf')),
  ]).then(([regular, bold]) => ({
    ...OG_SIZE,
    fonts: [
      { name: 'Be Vietnam Pro', data: regular, weight: 400, style: 'normal' },
      { name: 'Be Vietnam Pro', data: bold, weight: 700, style: 'normal' },
    ],
  }));
  return fonts;
}

// The image route renders on demand, so the CDN does the caching.
const CACHE_CONTROL = 'public, s-maxage=86400, stale-while-revalidate=604800';

async function renderOgImage(element: React.ReactElement) {
  const png = await new ImageResponse(element, await loadFonts()).arrayBuffer();
  const jpeg = await sharp(Buffer.from(png))
    .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
    .toBuffer();
  return new Response(new Uint8Array(jpeg), {
    headers: {
      'Content-Type': OG_CONTENT_TYPE,
      'Cache-Control': CACHE_CONTROL,
    },
  });
}

/** The site card: brand, tagline and the home description. */
export async function renderDefaultCard(locale: AppLocale) {
  const [og, home] = await Promise.all([
    getTranslations({ locale, namespace: 'og' }),
    getTranslations({ locale, namespace: 'home' }),
  ]);
  return renderOgImage(
    <DefaultCard
      heading={og('tagline')}
      description={home('metaDescription')}
    />
  );
}

export function DefaultCard({
  heading,
  description,
}: {
  heading: string;
  description: string;
}) {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 28,
        padding: '0 96px',
        backgroundColor: BACKGROUND,
        backgroundImage: `linear-gradient(160deg, #3a2a00 0%, ${BACKGROUND} 70%)`,
        color: FOREGROUND,
        fontFamily: 'Be Vietnam Pro',
      }}
    >
      <div
        style={{
          display: 'flex',
          fontSize: 96,
          fontWeight: 700,
          color: ACCENT,
          letterSpacing: -2,
        }}
      >
        {SITE_NAME}
      </div>
      <div
        style={{
          display: 'flex',
          fontSize: 44,
          fontWeight: 700,
          lineHeight: 1.2,
        }}
      >
        {heading}
      </div>
      <div
        style={{ display: 'flex', fontSize: 30, color: MUTED, lineHeight: 1.4 }}
      >
        {description}
      </div>
    </div>
  );
}
