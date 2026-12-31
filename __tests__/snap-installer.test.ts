import {describe, it, expect, vi, beforeEach} from 'vitest';
import {exec} from '@actions/exec';
import {SnapInstaller} from '../src/installers/snap-installer';
import {getVersionStore} from '../src/version';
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
vi.mock('../src/version', () => ({
  getVersionStore: vi.fn()
}));

const settings = (overrides: Partial<IMetanormaSettings> = {}) =>
  ({
    version: null,
    snapChannel: 'stable',
    chocoPrerelease: false,
    platform: Platform.Linux,
    installPath: '/workspace',
    installationMethod: InstallationMethod.Native,
    ...overrides
  }) as IMetanormaSettings;

function mockExec(installedVersion?: string): void {
  vi.mocked(exec).mockImplementation(async (command, args = [], opts) => {
    if (command === 'metanorma' && args[0] === '--version') {
      if (installedVersion) {
        opts?.listeners?.stdout?.(
          Buffer.from(`Metanorma::Cli ${installedVersion}\n`)
        );
      }
      return 0;
    }
    return 0;
  });
}

describe('SnapInstaller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getVersionStore).mockResolvedValue(null);
    mockExec();
  });

  it('forwards snap-channel when no version is supplied', async () => {
    await new SnapInstaller().install(settings({snapChannel: 'edge'}));

    expect(exec).toHaveBeenCalledWith(
      'sudo',
      ['snap', 'install', 'metanorma', '--channel=edge', '--classic'],
      expect.anything()
    );
  });

  it('forwards snap-channel as stable default when no version is supplied', async () => {
    await new SnapInstaller().install(settings());

    expect(exec).toHaveBeenCalledWith(
      'sudo',
      ['snap', 'install', 'metanorma', '--channel=stable', '--classic'],
      expect.anything()
    );
  });

  it('forwards snap-channel in channel-based fallback when a version is requested', async () => {
    await new SnapInstaller().install(
      settings({version: '1.99.0', snapChannel: 'beta'})
    );

    expect(exec).toHaveBeenCalledWith(
      'sudo',
      ['snap', 'install', 'metanorma', '--channel=beta', '--classic'],
      expect.anything()
    );
  });

  it('installs a specific revision when version data is available', async () => {
    vi.mocked(getVersionStore).mockResolvedValue({
      getSnapProvider: async () => ({
        isAvailable: () => true,
        getRevision: () => 276,
        getChannel: () => 'stable'
      })
    } as never);

    await new SnapInstaller().install(settings({version: '1.13.9'}));

    expect(exec).toHaveBeenCalledWith(
      'sudo',
      ['snap', 'install', 'metanorma', '--revision=276', '--classic'],
      expect.anything()
    );
    expect(exec).toHaveBeenCalledWith(
      'snap',
      ['refresh', 'metanorma', '--hold'],
      expect.anything()
    );
  });

  it('skips installation when the requested version is already installed', async () => {
    mockExec('1.13.9');

    await new SnapInstaller().install(settings({version: '1.13.9'}));

    expect(exec).not.toHaveBeenCalledWith(
      'sudo',
      expect.anything(),
      expect.anything()
    );
  });
});
