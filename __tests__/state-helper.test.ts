import {describe, it, expect, vi, beforeEach} from 'vitest';
import * as core from '@actions/core';
import {existsSync, rmSync} from 'fs';
import {cleanupSavedTempFiles} from '../src/state-helper';

vi.mock('@actions/core', () => ({
  getState: vi.fn(),
  saveState: vi.fn(),
  debug: vi.fn()
}));
vi.mock('fs', () => ({
  existsSync: vi.fn(),
  rmSync: vi.fn()
}));

describe('state-helper', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('removes saved temporary files and clears the state', () => {
    vi.mocked(core.getState).mockImplementation((name: string) =>
      name === 'tempFiles' ? '["/tmp/a","/tmp/missing"]' : ''
    );
    vi.mocked(existsSync).mockImplementation(path => path === '/tmp/a');

    cleanupSavedTempFiles();

    expect(rmSync).toHaveBeenCalledTimes(1);
    expect(rmSync).toHaveBeenCalledWith('/tmp/a', {
      recursive: true,
      force: true
    });
    expect(core.saveState).toHaveBeenCalledWith('tempFiles', '[]');
  });

  it('handles corrupt state without throwing', () => {
    vi.mocked(core.getState).mockImplementation((name: string) =>
      name === 'tempFiles' ? 'not-json' : ''
    );

    expect(() => cleanupSavedTempFiles()).not.toThrow();
    expect(core.saveState).toHaveBeenCalledWith('tempFiles', '[]');
  });
});
