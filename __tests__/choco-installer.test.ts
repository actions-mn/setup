import {describe, it, expect, vi, beforeEach} from 'vitest';
import {exec} from '@actions/exec';
import {ChocoInstaller} from '../src/installers/choco-installer';
import type {IMetanormaSettings} from '../src/metanorma-settings';
import {Platform, InstallationMethod} from '../src/platform-detector';

vi.mock('@actions/core', () => ({
  info: vi.fn(),
  debug: vi.fn(),
  warning: vi.fn(),
  startGroup: vi.fn(),
  endGroup: vi.fn()
}));
vi.mock('@actions/exec', () => ({
  exec: vi.fn()
}));

const settings = (overrides: Partial<IMetanormaSettings> = {}) =>
  ({
    version: '1.14.3',
    snapChannel: 'stable',
    chocoPrerelease: false,
    platform: Platform.Windows,
    installPath: '/workspace',
    installationMethod: InstallationMethod.Native,
    ...overrides
  }) as IMetanormaSettings;

describe('ChocoInstaller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('skips installation when the requested version is already installed', async () => {
    vi.mocked(exec).mockImplementation(async (command, args = [], opts) => {
      if (command === 'metanorma' && args[0] === '--version') {
        opts?.listeners?.stdout?.(Buffer.from('Metanorma::Cli 1.14.3\n'));
      }
      return 0;
    });

    await new ChocoInstaller().install(settings());

    expect(exec).not.toHaveBeenCalledWith(
      'choco',
      expect.anything(),
      expect.anything()
    );
  });

  it('installs the requested pre-release version', async () => {
    vi.mocked(exec).mockResolvedValue(0);

    await new ChocoInstaller().install(settings({chocoPrerelease: true}));

    expect(exec).toHaveBeenCalledWith(
      'choco',
      [
        'install',
        'metanorma',
        '--yes',
        '--no-progress',
        '--pre',
        '--version',
        '1.14.3-pre'
      ],
      expect.anything()
    );
  });
});
