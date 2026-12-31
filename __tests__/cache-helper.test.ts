import {describe, it, expect, vi, beforeEach} from 'vitest';
import * as cache from '@actions/cache';
import {existsSync} from 'fs';
import {restoreCache, saveCache} from '../src/cache-helper';

vi.mock('@actions/core', () => ({
  info: vi.fn(),
  warning: vi.fn()
}));
vi.mock('@actions/cache', () => ({
  restoreCache: vi.fn(),
  saveCache: vi.fn()
}));
vi.mock('fs', () => ({
  existsSync: vi.fn()
}));

describe('cache-helper', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('restoreCache', () => {
    it('returns the matched key', async () => {
      vi.mocked(cache.restoreCache).mockResolvedValue('key-1');

      await expect(restoreCache(['/tmp/a'], 'key-1', ['key-'])).resolves.toBe(
        'key-1'
      );
      expect(cache.restoreCache).toHaveBeenCalledWith(['/tmp/a'], 'key-1', [
        'key-'
      ]);
    });

    it('returns undefined on a miss', async () => {
      vi.mocked(cache.restoreCache).mockResolvedValue(undefined);

      await expect(restoreCache(['/tmp/a'], 'key-1')).resolves.toBeUndefined();
    });

    it('does not call the cache service for empty paths', async () => {
      await expect(restoreCache([], 'key-1')).resolves.toBeUndefined();
      expect(cache.restoreCache).not.toHaveBeenCalled();
    });

    it('returns undefined when the cache service throws', async () => {
      vi.mocked(cache.restoreCache).mockRejectedValue(new Error('boom'));

      await expect(restoreCache(['/tmp/a'], 'key-1')).resolves.toBeUndefined();
    });
  });

  describe('saveCache', () => {
    it('saves only existing paths', async () => {
      vi.mocked(existsSync).mockImplementation(
        p => p === '/tmp/a' // only first exists
      );
      vi.mocked(cache.saveCache).mockResolvedValue(1);

      await expect(saveCache(['/tmp/a', '/tmp/b'], 'key-1')).resolves.toBe(
        true
      );
      expect(cache.saveCache).toHaveBeenCalledWith(['/tmp/a'], 'key-1');
    });

    it('skips saving when no path exists', async () => {
      vi.mocked(existsSync).mockReturnValue(false);

      await expect(saveCache(['/tmp/a'], 'key-1')).resolves.toBe(false);
      expect(cache.saveCache).not.toHaveBeenCalled();
    });

    it('returns false when the cache service throws', async () => {
      vi.mocked(existsSync).mockReturnValue(true);
      vi.mocked(cache.saveCache).mockRejectedValue(new Error('boom'));

      await expect(saveCache(['/tmp/a'], 'key-1')).resolves.toBe(false);
    });
  });
});
