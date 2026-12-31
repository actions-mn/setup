import {describe, it, expect, vi, beforeEach} from 'vitest';
import {which} from '@actions/io';
import {commandExists} from '../src/command-exists';

vi.mock('@actions/io', () => ({
  which: vi.fn()
}));

describe('commandExists', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns true when which resolves a Unix path', async () => {
    vi.mocked(which).mockResolvedValue('/usr/bin/metanorma');

    await expect(commandExists('metanorma')).resolves.toBe(true);
    expect(which).toHaveBeenCalledWith('metanorma', false);
  });

  it('returns true when which resolves a Windows executable', async () => {
    vi.mocked(which).mockResolvedValue(
      'C:\\ProgramData\\chocolatey\\bin\\metanorma.exe'
    );

    await expect(commandExists('metanorma')).resolves.toBe(true);
  });

  it('returns false when which finds nothing on PATH', async () => {
    vi.mocked(which).mockResolvedValue('');

    await expect(commandExists('metanorma')).resolves.toBe(false);
  });

  it('returns false when which throws', async () => {
    vi.mocked(which).mockRejectedValue(new Error('lookup failed'));

    await expect(commandExists('metanorma')).resolves.toBe(false);
  });
});
