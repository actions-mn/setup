import {describe, it, expect, vi, beforeEach} from 'vitest';
import {exec} from '@actions/exec';
import {IdempotencyManager, InstallationState} from '../src/idempotency';
import {IMetanormaSettings} from '../src/metanorma-settings';
import {Platform, InstallationMethod} from '../src/platform-detector';

// Mock @actions/core
vi.mock('@actions/core', () => ({
  info: vi.fn(),
  warning: vi.fn(),
  debug: vi.fn(),
  setOutput: vi.fn(),
  getInput: vi.fn(),
  saveState: vi.fn(),
  getState: vi.fn()
}));

// Mock @actions/exec
vi.mock('@actions/exec', () => ({
  exec: vi.fn().mockResolvedValue(0)
}));

// Mock @actions/io (command lookup via which)
vi.mock('@actions/io', () => ({
  which: vi.fn().mockResolvedValue('/usr/bin/metanorma')
}));

import {which} from '@actions/io';

// Mock fs module
vi.mock('fs', () => ({
  existsSync: vi.fn().mockReturnValue(false),
  promises: {
    readFile: vi.fn().mockResolvedValue('{}'),
    writeFile: vi.fn().mockResolvedValue(undefined),
    unlink: vi.fn().mockResolvedValue(undefined),
    access: vi.fn().mockResolvedValue(undefined)
  }
}));

describe('IdempotencyManager', () => {
  beforeEach(() => {
    vi.mocked(which).mockResolvedValue('/usr/bin/metanorma');
  });

  describe('constructor', () => {
    it('should create instance with default config', () => {
      vi.stubEnv('GITHUB_WORKSPACE', '/tmp/workspace');
      vi.stubEnv('RUNNER_TEMP', '/tmp/runner-temp');
      const manager = new IdempotencyManager();
      expect(manager).toBeDefined();
      expect(manager.getStateFilePath()).toContain(
        '.metanorma-setup-state.json'
      );
    });

    it('should create instance with custom config', () => {
      vi.stubEnv('GITHUB_WORKSPACE', '/tmp/workspace');
      vi.stubEnv('RUNNER_TEMP', '/tmp/runner-temp');
      const manager = new IdempotencyManager({
        stateFileName: 'custom-state.json',
        enabled: false
      });
      expect(manager.getStateFilePath()).toContain('custom-state.json');
    });
  });

  describe('getStateFilePath', () => {
    it('should return path containing state file name', () => {
      vi.stubEnv('GITHUB_WORKSPACE', '/tmp/workspace');
      vi.stubEnv('RUNNER_TEMP', '/tmp/runner-temp');
      const manager = new IdempotencyManager({
        stateFileName: 'test-state.json'
      });
      expect(manager.getStateFilePath()).toContain('test-state.json');
    });

    it('should keep state out of the workspace (RUNNER_TEMP)', () => {
      vi.stubEnv('GITHUB_WORKSPACE', '/tmp/workspace');
      vi.stubEnv('RUNNER_TEMP', '/tmp/runner-temp');
      const manager = new IdempotencyManager();
      expect(manager.getStateFilePath()).toContain('/tmp/runner-temp');
      expect(manager.getStateFilePath()).not.toContain('/tmp/workspace');
    });

    it('should fall back to the OS temp directory when RUNNER_TEMP is unset', () => {
      vi.stubEnv('GITHUB_WORKSPACE', '/tmp/workspace');
      vi.stubEnv('RUNNER_TEMP', '');
      const manager = new IdempotencyManager();
      expect(manager.getStateFilePath()).not.toContain('/tmp/workspace');
      expect(manager.getStateFilePath()).toContain(
        '.metanorma-setup-state.json'
      );
    });
  });

  describe('checkAndSkipIfAlreadyInstalled', () => {
    it('should not skip when idempotency is disabled', async () => {
      vi.stubEnv('GITHUB_WORKSPACE', '/tmp/workspace');
      const manager = new IdempotencyManager({enabled: false});

      const settings: IMetanormaSettings = {
        platform: Platform.Linux,
        installationMethod: InstallationMethod.Native,
        version: '1.14.3',
        snapChannel: 'stable',
        chocoPrerelease: false,
        installPath: '/tmp/workspace',
        bundlerVersion: '2.6.5',
        fontistUpdate: true,
        bundleUpdate: false,
        usePrebuiltLocks: true
      };

      const result = await manager.checkAndSkipIfAlreadyInstalled(settings);
      expect(result.shouldSkip).toBe(false);
      expect(result.reason).toBe('not_installed');
    });

    it('should skip when requested version is already installed without state', async () => {
      vi.stubEnv('GITHUB_WORKSPACE', '/tmp/workspace');
      vi.mocked(exec).mockImplementation(async (command, args, options) => {
        if (command === 'metanorma' && args?.[0] === '--version') {
          options?.listeners?.stdout?.(
            Buffer.from('Metanorma 2.2.9\nMetanorma::Cli 1.14.3\n')
          );
        }
        return 0;
      });

      const manager = new IdempotencyManager();
      const settings: IMetanormaSettings = {
        platform: Platform.Linux,
        installationMethod: InstallationMethod.Native,
        version: '1.14.3',
        snapChannel: 'stable',
        chocoPrerelease: false,
        installPath: '/tmp/workspace',
        bundlerVersion: '2.6.5',
        fontistUpdate: true,
        bundleUpdate: false,
        usePrebuiltLocks: true
      };

      const result = await manager.checkAndSkipIfAlreadyInstalled(settings);
      expect(result.shouldSkip).toBe(true);
      expect(result.reason).toBe('already_installed');
      expect(result.installedVersion).toBe('1.14.3');

      vi.mocked(exec).mockResolvedValue(0);
    });

    it('should not skip when installed version differs from requested', async () => {
      vi.stubEnv('GITHUB_WORKSPACE', '/tmp/workspace');
      vi.mocked(exec).mockImplementation(async (command, args, options) => {
        if (command === 'metanorma' && args?.[0] === '--version') {
          options?.listeners?.stdout?.(
            Buffer.from('Metanorma 2.2.9\nMetanorma::Cli 1.13.0\n')
          );
        }
        return 0;
      });

      const manager = new IdempotencyManager();
      const settings: IMetanormaSettings = {
        platform: Platform.Linux,
        installationMethod: InstallationMethod.Native,
        version: '1.14.3',
        snapChannel: 'stable',
        chocoPrerelease: false,
        installPath: '/tmp/workspace',
        bundlerVersion: '2.6.5',
        fontistUpdate: true,
        bundleUpdate: false,
        usePrebuiltLocks: true
      };

      const result = await manager.checkAndSkipIfAlreadyInstalled(settings);
      expect(result.shouldSkip).toBe(false);
      expect(result.reason).toBe('not_installed');

      vi.mocked(exec).mockResolvedValue(0);
    });

    it('should not skip when no version is requested without state', async () => {
      vi.stubEnv('GITHUB_WORKSPACE', '/tmp/workspace');
      const manager = new IdempotencyManager();
      const settings: IMetanormaSettings = {
        platform: Platform.Linux,
        installationMethod: InstallationMethod.Native,
        version: null,
        snapChannel: 'stable',
        chocoPrerelease: false,
        installPath: '/tmp/workspace',
        bundlerVersion: '2.6.5',
        fontistUpdate: true,
        bundleUpdate: false,
        usePrebuiltLocks: true
      };

      const result = await manager.checkAndSkipIfAlreadyInstalled(settings);
      expect(result.shouldSkip).toBe(false);
      expect(result.reason).toBe('not_installed');
    });
  });

  describe('InstallationState', () => {
    it('should have correct structure', () => {
      const state: InstallationState = {
        platform: 'linux',
        installationMethod: 'native',
        version: '1.14.3',
        installPath: '/tmp/workspace',
        installedAt: new Date().toISOString(),
        metanormaVersion: '1.14.3',
        checksum: 'abc123'
      };

      expect(state.platform).toBe('linux');
      expect(state.installationMethod).toBe('native');
      expect(state.version).toBe('1.14.3');
      expect(state.checksum).toBe('abc123');
    });
  });
});
