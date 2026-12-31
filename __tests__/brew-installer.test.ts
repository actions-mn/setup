import {describe, it, expect, vi, beforeEach} from 'vitest';
import {exec} from '@actions/exec';
import {which} from '@actions/io';
import {existsSync} from 'fs';
import {BrewInstaller} from '../src/installers/brew-installer';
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
vi.mock('@actions/io', () => ({
  which: vi.fn()
}));
vi.mock('fs', () => ({
  existsSync: vi.fn()
}));

const settings = (overrides: Partial<IMetanormaSettings> = {}) =>
  ({
    version: '1.14.3',
    snapChannel: 'stable',
    chocoPrerelease: false,
    platform: Platform.MacOS,
    installPath: '/workspace',
    installationMethod: InstallationMethod.Native,
    ...overrides
  }) as IMetanormaSettings;

function mockCommands(options: {
  installedVersion?: string;
  brewPrefix?: string;
  taps?: string;
}): void {
  vi.mocked(exec).mockImplementation(async (command, args = [], opts) => {
    const emit = (text: string): void => {
      opts?.listeners?.stdout?.(Buffer.from(text));
    };
    if (command === 'metanorma' && args[0] === '--version') {
      if (options.installedVersion) {
        emit(`Metanorma::Cli ${options.installedVersion}\n`);
      }
      return 0;
    }
    if (command === 'brew' && args[0] === '--prefix') {
      emit(`${options.brewPrefix || '/opt/homebrew'}\n`);
      return 0;
    }
    if (command === 'brew' && args[0] === 'tap' && args.length === 1) {
      emit(options.taps || '');
      return 0;
    }
    return 0;
  });
}

describe('BrewInstaller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(existsSync).mockReturnValue(true);
    vi.mocked(which).mockResolvedValue('/usr/local/bin/brew');
  });

  it('uses the Intel macOS Homebrew prefix when resolving the tap checkout', async () => {
    mockCommands({installedVersion: '1.14.2', brewPrefix: '/usr/local'});

    await new BrewInstaller().install(settings());

    expect(exec).toHaveBeenCalledWith(
      'git',
      ['checkout', 'v1.14.3'],
      expect.objectContaining({
        cwd: '/usr/local/Library/Taps/metanorma/homebrew-metanorma'
      })
    );
    expect(exec).toHaveBeenCalledWith(
      'brew',
      ['install', 'metanorma/metanorma/metanorma'],
      expect.anything()
    );
  });

  it('uses the Apple Silicon Homebrew prefix by default', async () => {
    mockCommands({installedVersion: '1.14.2', brewPrefix: '/opt/homebrew'});

    await new BrewInstaller().install(settings());

    expect(exec).toHaveBeenCalledWith(
      'git',
      ['checkout', 'v1.14.3'],
      expect.objectContaining({
        cwd: '/opt/homebrew/Library/Taps/metanorma/homebrew-metanorma'
      })
    );
  });

  it('skips the tap checkout when the tap directory is missing', async () => {
    mockCommands({installedVersion: '1.14.2', brewPrefix: '/usr/local'});
    vi.mocked(existsSync).mockReturnValue(false);

    await new BrewInstaller().install(settings());

    expect(exec).not.toHaveBeenCalledWith(
      'git',
      expect.anything(),
      expect.anything()
    );
    expect(exec).toHaveBeenCalledWith(
      'brew',
      ['install', 'metanorma/metanorma/metanorma'],
      expect.anything()
    );
  });

  it('skips installation when the requested version is already installed', async () => {
    mockCommands({installedVersion: '1.14.3'});

    await new BrewInstaller().install(settings());

    expect(exec).not.toHaveBeenCalledWith(
      'brew',
      expect.arrayContaining(['install']),
      expect.anything()
    );
  });

  it('does not untap repositories that were never tapped', async () => {
    mockCommands({taps: 'metanorma/metanorma\n'});

    await new BrewInstaller().cleanup();

    expect(exec).not.toHaveBeenCalledWith(
      'brew',
      ['untap', 'actions-mn/setup'],
      expect.anything()
    );
  });

  it('untaps the local tap when it exists', async () => {
    mockCommands({taps: 'actions-mn/setup\n'});

    await new BrewInstaller().cleanup();

    expect(exec).toHaveBeenCalledWith(
      'brew',
      ['untap', 'actions-mn/setup'],
      expect.anything()
    );
  });
});
