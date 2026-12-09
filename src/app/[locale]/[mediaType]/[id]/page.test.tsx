import { screen, within } from '@testing-library/react';
import { notFound } from 'next/navigation';
import { getDetail } from '@/lib/tmdb/api';
import { TmdbError } from '@/lib/tmdb/errors';
import { movieDetail, tvDetail } from '../../../../../tests/fixtures/media';
import { TEST_SITE_URL } from '../../../../../tests/utils/mock-env';
import { renderServerTree } from '../../../../../tests/utils/render-server';
import { getPosterAmbient } from '@/lib/poster-color';
import DetailPage, {
  generateMetadata,
  generateStaticParams,
  generateViewport,
} from './page';

vi.mock('@/lib/tmdb/api', () => ({ getDetail: vi.fn() }));
vi.mock('@/lib/poster-color', () => ({ getPosterAmbient: vi.fn() }));
vi.mock('@/lib/actions/media', () => ({ getTrailer: vi.fn() }));
vi.mock('@/lib/env', () => import('../../../../../tests/utils/mock-env'));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock(
  '@/i18n/navigation',
  () => import('../../../../../tests/utils/mock-navigation')
);
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl');
  const messages = {
    en: (await import('@/messages/en.json')).default,
    vi: (await import('@/messages/vi.json')).default,
  };
  return {
    getTranslations: async ({
      locale,
      namespace,
    }: {
      locale: 'en' | 'vi';
      namespace: 'detail';
    }) => createTranslator({ locale, messages: messages[locale], namespace }),
  };
});

const mockedGetDetail = vi.mocked(getDetail);
const mockedAmbient = vi.mocked(getPosterAmbient);
const ambient = { hue: 29.2, chroma: 0.12, themeColor: '#3b1d18' };

const props = (locale: string, mediaType: string, id: string) =>
  ({
    params: Promise.resolve({ locale, mediaType, id }),
  }) as unknown as PageProps<'/[locale]/[mediaType]/[id]'>;

beforeAll(() => {
  // Embla needs these browser APIs, which jsdom does not implement.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));
  class Stub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Stub);
  vi.stubGlobal('IntersectionObserver', Stub);
});

beforeEach(() => {
  mockedGetDetail.mockReset();
  mockedGetDetail.mockResolvedValue(movieDetail);
  vi.mocked(notFound).mockClear();
});

describe('DetailPage', () => {
  it('renders the hero, cast, videos and related sections', async () => {
    await renderServerTree(await DetailPage(props('en', 'movie', '550')));

    expect(mockedGetDetail).toHaveBeenCalledWith('movie', 550, 'en');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Fight Club' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Cast' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Videos' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'More like this' })
    ).toBeInTheDocument();
    const related = screen.getByRole('region', { name: 'More like this' });
    expect(related.closest('section')).toHaveClass('row-reveal');
    expect(
      within(related).getByRole('link', { name: /Se7en/ })
    ).toHaveAttribute('href', '/en/movie/807');
    expect(
      within(related).getByRole('button', { name: /Se7en/ })
    ).toBeInTheDocument();
    expect(document.querySelector('main')).toBeNull();
  });

  it('renders Movie JSON-LD with the canonical URL', async () => {
    await renderServerTree(await DetailPage(props('en', 'movie', '550')));

    const script = document.querySelector('script[type="application/ld+json"]');
    expect(JSON.parse(script!.innerHTML)).toMatchObject({
      '@type': 'Movie',
      name: 'Fight Club',
      url: `${TEST_SITE_URL}/en/movie/550`,
    });
  });

  it('fetches tv details for the tv segment', async () => {
    mockedGetDetail.mockResolvedValue(tvDetail);
    await renderServerTree(await DetailPage(props('vi', 'tv', '1399')), 'vi');
    expect(mockedGetDetail).toHaveBeenCalledWith('tv', 1399, 'vi');
    expect(screen.getByText('8 mùa · 73 tập')).toBeInTheDocument();
  });

  it('hides the related section when there are no related titles', async () => {
    mockedGetDetail.mockResolvedValue({ ...movieDetail, related: [] });
    await renderServerTree(await DetailPage(props('en', 'movie', '550')));

    expect(
      screen.queryByRole('heading', { name: 'More like this' })
    ).not.toBeInTheDocument();
  });

  it('hides the cast and video sections when they are empty', async () => {
    mockedGetDetail.mockResolvedValue({ ...movieDetail, cast: [], videos: [] });
    await renderServerTree(await DetailPage(props('en', 'movie', '550')));

    expect(
      screen.queryByRole('heading', { name: 'Cast' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Videos' })
    ).not.toBeInTheDocument();
  });

  it.each([
    ['a non-numeric id', 'movie', 'abc'],
    ['a zero id', 'movie', '0'],
    ['a leading-zero id', 'movie', '0550'],
    ['an unknown media type', 'anime', '550'],
  ])('404s for %s before fetching', async (_label, mediaType, id) => {
    await expect(DetailPage(props('en', mediaType, id))).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
    expect(notFound).toHaveBeenCalled();
    expect(mockedGetDetail).not.toHaveBeenCalled();
  });

  it('404s for an unknown locale', async () => {
    await expect(DetailPage(props('fr', 'movie', '550'))).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
  });

  it('404s when TMDB does not know the id', async () => {
    mockedGetDetail.mockRejectedValue(
      new TmdbError('not_found', '/movie/999999999', 404)
    );
    await expect(DetailPage(props('en', 'movie', '999999999'))).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
    expect(notFound).toHaveBeenCalled();
  });

  it('re-throws other errors for the error boundary', async () => {
    const error = new TmdbError('server', '/movie/550', 503);
    mockedGetDetail.mockRejectedValue(error);

    await expect(DetailPage(props('en', 'movie', '550'))).rejects.toBe(error);
    expect(notFound).not.toHaveBeenCalled();
  });
});

describe('ambient tint', () => {
  beforeEach(() => mockedGetDetail.mockResolvedValue(movieDetail));

  it('tints the hero with the poster color', async () => {
    mockedAmbient.mockResolvedValue(ambient);

    const { container } = await renderServerTree(
      await DetailPage(props('en', 'movie', '550'))
    );

    expect(mockedAmbient).toHaveBeenCalledWith(movieDetail.posterPath);
    const tint = container.querySelector<HTMLElement>('.ambient-tint');
    expect(tint?.style.getPropertyValue('--ambient-h')).toBe('29.2');
    expect(tint?.style.getPropertyValue('--ambient-c')).toBe('0.12');
  });

  it('renders without a tint when the color is unavailable', async () => {
    mockedAmbient.mockResolvedValue(null);

    const { container } = await renderServerTree(
      await DetailPage(props('en', 'movie', '550'))
    );

    expect(container.querySelector('.ambient-tint')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('sets the theme color from the poster', async () => {
    mockedAmbient.mockResolvedValue(ambient);
    expect(await generateViewport(props('en', 'movie', '550'))).toEqual({
      themeColor: '#3b1d18',
    });

    mockedAmbient.mockResolvedValue(null);
    expect(await generateViewport(props('en', 'movie', '550'))).toEqual({});
  });
});

describe('generateStaticParams', () => {
  it('prerenders nothing at build time', async () => {
    expect(await generateStaticParams()).toEqual([]);
  });
});

describe('generateMetadata', () => {
  it('uses the title, the overview and the TMDB backdrop', async () => {
    const backdrop = {
      url: 'https://image.tmdb.org/t/p/w1280/backdrop550.jpg',
      width: 1280,
      height: 720,
    };
    expect(await generateMetadata(props('en', 'movie', '550'))).toEqual({
      title: 'Fight Club',
      description: movieDetail.overview,
      alternates: {
        canonical: `${TEST_SITE_URL}/en/movie/550`,
        languages: {
          vi: `${TEST_SITE_URL}/vi/movie/550`,
          en: `${TEST_SITE_URL}/en/movie/550`,
          'x-default': `${TEST_SITE_URL}/vi/movie/550`,
        },
      },
      openGraph: {
        type: 'video.movie',
        siteName: 'Moose Movie',
        locale: 'en_US',
        url: `${TEST_SITE_URL}/en/movie/550`,
        title: 'Fight Club',
        description: movieDetail.overview,
        images: [backdrop],
      },
      twitter: {
        card: 'summary_large_image',
        title: 'Fight Club',
        description: movieDetail.overview,
        images: [backdrop.url],
      },
    });
  });

  it('shares the poster without a backdrop, and the site card without either', async () => {
    mockedGetDetail.mockResolvedValue({ ...movieDetail, backdropPath: null });
    const poster = await generateMetadata(props('en', 'movie', '550'));
    expect(poster.openGraph?.images).toEqual([
      { url: 'https://image.tmdb.org/t/p/w780/poster550.jpg' },
    ]);

    mockedGetDetail.mockResolvedValue({
      ...movieDetail,
      backdropPath: null,
      posterPath: null,
    });
    const site = await generateMetadata(props('en', 'movie', '550'));
    expect(site.openGraph?.images).toEqual([
      { url: '/en/opengraph-image', width: 1200, height: 630 },
    ]);
    expect(site.twitter?.images).toEqual(['/en/opengraph-image']);
  });

  it('uses the tv path and Open Graph type for tv', async () => {
    mockedGetDetail.mockResolvedValue(tvDetail);
    const metadata = await generateMetadata(props('vi', 'tv', '1399'));

    expect(metadata.alternates?.canonical).toBe(`${TEST_SITE_URL}/vi/tv/1399`);
    expect(metadata.openGraph).toMatchObject({
      type: 'video.tv_show',
      locale: 'vi_VN',
    });
  });

  it('trims a long overview to about 160 characters', async () => {
    mockedGetDetail.mockResolvedValue({
      ...movieDetail,
      overview: 'word '.repeat(100),
    });
    const { description } = await generateMetadata(props('en', 'movie', '550'));

    expect(description!.length).toBeLessThanOrEqual(160);
    expect(description).toMatch(/…$/);
  });

  it('falls back to a generic description without an overview', async () => {
    mockedGetDetail.mockResolvedValue({ ...movieDetail, overview: '' });
    const metadata = await generateMetadata(props('en', 'movie', '550'));

    expect(metadata.description).toBe(
      'Details, cast and trailers for Fight Club.'
    );
  });

  it('404s for invalid params and unknown ids', async () => {
    await expect(generateMetadata(props('en', 'movie', 'abc'))).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
    mockedGetDetail.mockRejectedValue(new TmdbError('not_found', '/tv/1', 404));
    await expect(generateMetadata(props('en', 'tv', '1'))).rejects.toThrow(
      'NEXT_NOT_FOUND'
    );
  });
});
