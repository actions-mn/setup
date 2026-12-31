import {describe, it, expect, vi} from 'vitest';
import {exec} from '@actions/exec';
import {
  parseMetanormaVersion,
  getInstalledMetanormaVersion
} from '../src/metanorma-version';

vi.mock('@actions/exec', () => ({
  exec: vi.fn()
}));

describe('parseMetanormaVersion', () => {
  it('parses Metanorma::Cli output', () => {
    expect(
      parseMetanormaVersion('Metanorma 2.2.9\nMetanorma::Cli 1.14.3\n')
    ).toBe('1.14.3');
  });

  it('parses Metanorma core output', () => {
    expect(parseMetanormaVersion('Metanorma 2.2.9\n')).toBe('2.2.9');
  });

  it('parses legacy metanorma version output', () => {
    expect(parseMetanormaVersion('metanorma version v1.14.3')).toBe('1.14.3');
  });

  it('returns null for unrecognized output', () => {
    expect(parseMetanormaVersion('something else')).toBeNull();
  });
});

describe('getInstalledMetanormaVersion', () => {
  it('returns the parsed version from metanorma --version', async () => {
    vi.mocked(exec).mockImplementation(async (cmd, args, options) => {
      if (cmd === 'metanorma' && args?.[0] === '--version') {
        options?.listeners?.stdout?.(
          Buffer.from('Metanorma 2.2.9\nMetanorma::Cli 1.14.3\n')
        );
      }
      return 0;
    });

    await expect(getInstalledMetanormaVersion()).resolves.toBe('1.14.3');
  });

  it('returns null when metanorma is unavailable', async () => {
    vi.mocked(exec).mockRejectedValue(new Error('not found'));

    await expect(getInstalledMetanormaVersion()).resolves.toBeNull();
  });
});
