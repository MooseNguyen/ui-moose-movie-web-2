import { expect, test, type APIRequestContext } from '@playwright/test';
import sharp from 'sharp';

// Share images: the site card (src/lib/og.tsx) and the TMDB images of Detail
// pages. HTTP only: the mobile project would repeat the same requests.
test.skip(({ isMobile }) => isMobile, 'same requests as desktop');

function metaContent(html: string, key: string): string | null {
  const match = html.match(
    new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`)
  );
  return match ? match[1].replaceAll('&amp;', '&') : null;
}

// Some apps (e.g. WhatsApp) drop previews larger than ~300 KB.
const MAX_CARD_BYTES = 300 * 1024;

async function expectCard(request: APIRequestContext, url: string) {
  // Absolute (metadataBase = SITE_URL, which may differ from the test
  // server): request the same path on the server under test.
  const { pathname, search } = new URL(url);
  const response = await request.get(pathname + search);

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/jpeg');
  // Rendered on demand: the CDN caches it.
  expect(response.headers()['cache-control']).toContain('s-maxage=86400');
  const body = await response.body();
  expect(body.length).toBeLessThan(MAX_CARD_BYTES);
  const { format, width, height } = await sharp(body).metadata();
  expect({ format, width, height }).toEqual({
    format: 'jpeg',
    width: 1200,
    height: 630,
  });
}

for (const [path, imagePath] of [
  ['/vi', '/vi/opengraph-image'],
  // Nested pages name the site card explicitly (buildMetadata).
  ['/vi/movie', '/vi/opengraph-image'],
  ['/en/discover', '/en/opengraph-image'],
] as const) {
  test(`${path} shares a 1200×630 card`, async ({ request }) => {
    const html = await (await request.get(path)).text();
    const ogImage = metaContent(html, 'og:image');
    const twitterImage = metaContent(html, 'twitter:image');

    expect(ogImage).toMatch(/^https?:\/\//);
    expect(new URL(ogImage!).pathname).toBe(imagePath);
    expect(twitterImage).toMatch(/^https?:\/\//);
    expect(metaContent(html, 'twitter:card')).toBe('summary_large_image');
    await expectCard(request, ogImage!);
    await expectCard(request, twitterImage!);
  });
}

for (const path of ['/vi/movie/550', '/en/tv/1399']) {
  test(`${path} shares a TMDB backdrop instead of rendering a card`, async ({
    request,
  }) => {
    const html = await (await request.get(path)).text();
    const ogImage = metaContent(html, 'og:image');

    // Served by TMDB: a share card costs this server nothing (issue #142).
    expect(ogImage).toMatch(/^https:\/\/image\.tmdb\.org\/t\/p\/w1280\//);
    expect(metaContent(html, 'og:image:width')).toBe('1280');
    expect(metaContent(html, 'og:image:height')).toBe('720');
    expect(metaContent(html, 'twitter:image')).toBe(ogImage);
    expect(metaContent(html, 'twitter:card')).toBe('summary_large_image');
    expect((await request.get(`${path}/opengraph-image`)).status()).toBe(404);
  });
}
