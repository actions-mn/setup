import {describe, it, expect, vi, beforeEach} from 'vitest';

const {fetchPlatformMock} = vi.hoisted(() => ({
  fetchPlatformMock: vi.fn()
}));

vi.mock('../src/version/client/mnenv-yaml-fetcher.js', () => ({
  MnenvYamlFetcher: class {
    fetchPlatform = fetchPlatformMock;
  }
}));

vi.mock('@actions/core', () => ({
  info: vi.fn(),
  warning: vi.fn(),
  debug: vi.fn()
}));

import {VersionDataStore} from '../src/version/store/version-data-store';

describe('VersionDataStore lazy loading', () => {
  beforeEach(() => {
    fetchPlatformMock.mockReset();
  });

  it('does not fetch version data until a provider is requested', async () => {
    const store = await VersionDataStore.getInstance();
    expect(store).not.toBeNull();
    expect(fetchPlatformMock).not.toHaveBeenCalled();
  });

  it('fetches only the requested platform and caches it', async () => {
    fetchPlatformMock.mockResolvedValue({
      count: 1,
      latest: '1.14.4',
      versions: [
        {
          version: '1.14.4',
          tag_name: 'v1.14.4',
          html_url: 'https://example.com/v1.14.4',
          published_at: null,
          parsed_at: null,
          display_name: '1.14.4',
          platforms: [
            {
              name: 'darwin',
              arch: 'arm64',
              format: 'tgz',
              filename: 'metanorma-darwin-arm64.tgz',
              url: 'https://example.com/metanorma-darwin-arm64.tgz',
              size: 1
            }
          ]
        }
      ]
    });

    const store = (await VersionDataStore.getInstance())!;
    const provider = await store.getBinaryProvider();

    expect(provider.getLatest()).toBe('1.14.4');
    expect(fetchPlatformMock).toHaveBeenCalledTimes(1);
    expect(fetchPlatformMock).toHaveBeenCalledWith('binary');

    await store.getBinaryProvider();
    expect(fetchPlatformMock).toHaveBeenCalledTimes(1);
  });

  it('throws a descriptive error when the platform fetch fails', async () => {
    fetchPlatformMock.mockResolvedValue(null);

    const store = (await VersionDataStore.getInstance())!;
    await expect(store.getSnapProvider()).rejects.toThrow(
      'Failed to fetch version data for snap'
    );
  });
});
