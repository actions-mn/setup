import {describe, it, expect, vi, beforeEach} from 'vitest';
import * as core from '@actions/core';
import {exec} from '@actions/exec';
import {existsSync} from 'fs';
import {join} from 'path';
import {ChocoInstaller} from '../src/installers/choco-installer';
import type {IMetanormaSettings} from '../src/metanorma-settings';
import {Platform, InstallationMethod} from '../src/platform-detector';

vi.mock('@actions/core', () => ({
  info: vi.fn(),
  debug: vi.fn(),
  warning: vi.fn(),
  startGroup: vi.fn(),
  endGroup: vi.fn(),
  addPath: vi.fn()
}));
vi.mock('@actions/exec', () => ({
  exec: vi.fn()
}));
vi.mock('fs', () => ({
  existsSync: vi.fn()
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
    vi.mocked(existsSync).mockReturnValue(false);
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

  it('reruns the bootstrap seed and exports the MSI bin and shims directories', async () => {
    const installDir = join('C:\\Program Files', 'metanorma');
    const seed = join(installDir, 'bootstrap-seed.cmd');
    const binDir = join(installDir, 'bin');
    const shimsDir = join(installDir, 'home', 'shims');
    const shim = join(shimsDir, 'metanorma.exe');

    vi.mocked(existsSync).mockImplementation(
      path =>
        path === seed || path === binDir || path === shimsDir || path === shim
    );
    vi.mocked(exec).mockImplementation(async (command, args = [], opts) => {
      if (command === 'powershell') {
        opts?.listeners?.stdout?.(Buffer.from(`${installDir}\r\n`));
      }
      if (command === 'cmd' && args[0] === '/c' && args[1] === seed) {
        opts?.listeners?.stdout?.(Buffer.from('bootstrap seed complete\n'));
      }
      return 0;
    });

    await new ChocoInstaller().install(settings());

    expect(exec).toHaveBeenCalledWith(
      'cmd',
      ['/c', seed],
      expect.objectContaining({silent: true, ignoreReturnCode: true})
    );
    expect(core.info).toHaveBeenCalledWith(
      expect.stringContaining('bootstrap seed complete')
    );
    expect(core.addPath).toHaveBeenCalledWith(binDir);
    expect(core.addPath).toHaveBeenCalledWith(shimsDir);
    expect(core.warning).not.toHaveBeenCalled();
  });

  it('warns and exports nothing when the MSI install directory cannot be located', async () => {
    vi.mocked(exec).mockResolvedValue(0);

    await new ChocoInstaller().install(settings());

    expect(core.addPath).not.toHaveBeenCalled();
    expect(core.warning).toHaveBeenCalledWith(
      expect.stringContaining(
        'Could not locate the Metanorma install directory'
      )
    );
  });
});
