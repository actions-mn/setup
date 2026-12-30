import {warning, info, debug} from '@actions/core';
import * as crypto from 'crypto';
import {existsSync, promises as fs} from 'fs';
import {join} from 'path';
import {exec} from '@actions/exec';
import type {
  InstallationState,
  IdempotencyResult,
  IIdempotencyConfig,
  ISettingsForChecksum,
  DEFAULT_IDEMPOTENCY_CONFIG
} from './types.js';
import type {IMetanormaSettings} from '../metanorma-settings.js';
import {DEFAULT_IDEMPOTENCY_CONFIG as defaultConfig} from './types.js';

/**
 * Manages idempotency for the setup-metanorma action.
 *
 * Responsibilities:
 * - Detect if Metanorma is already installed with matching configuration
 * - Compare current configuration with previous installation
 * - Determine whether to skip or reinstall
 * - Save/load installation state to/from filesystem
 *
 * @sealed This class uses a singleton-like pattern and should not be extended.
 */
export class IdempotencyManager {
  private readonly config: IIdempotencyConfig;
  private readonly stateFilePath: string;

  /**
   * Create a new IdempotencyManager instance.
   *
   * @param config - Optional configuration to override defaults
   */
  constructor(config?: Partial<IIdempotencyConfig>) {
    this.config = {...defaultConfig, ...config};
    const workspace = process.env['GITHUB_WORKSPACE'] || process.cwd();
    this.stateFilePath = join(workspace, this.config.stateFileName);
    debug(`Idempotency state file: ${this.stateFilePath}`);
  }

  /**
   * Check if installation should be skipped based on existing state.
   * This is the main entry point for idempotency checking.
   *
   * @param settings - The current installation settings
   * @returns IdempotencyResult indicating whether to skip installation
   */
  async checkAndSkipIfAlreadyInstalled(
    settings: IMetanormaSettings
  ): Promise<IdempotencyResult> {
    // If idempotency is disabled, proceed with installation
    if (!this.config.enabled) {
      return this.createResult(
        false,
        'not_installed',
        'Idempotency checking is disabled'
      );
    }

    // Load previous state
    const previousState = await this.loadInstallationState();

    // No previous state → still skip if the exact requested version is
    // already available in PATH (e.g. on a fresh runner/job where no state
    // file exists but the toolchain is pre-installed or restored from cache).
    if (!previousState) {
      const requestedVersionResult =
        await this.checkRequestedVersionInstalled(settings);
      if (requestedVersionResult) {
        return requestedVersionResult;
      }
      return this.createResult(
        false,
        'not_installed',
        'No previous installation state found'
      );
    }

    // Check if we're in the same environment
    const envCheck = this.checkEnvironmentMatch(settings, previousState);
    if (!envCheck.matches) {
      return this.createResult(
        false,
        'configuration_changed',
        envCheck.reason,
        previousState
      );
    }

    // Calculate checksum of current configuration
    const currentChecksum = this.calculateChecksum(settings);

    // Check if configuration changed
    if (currentChecksum !== previousState.checksum) {
      info(`Configuration changed since last installation`);
      debug(`Previous checksum: ${previousState.checksum}`);
      debug(`Current checksum: ${currentChecksum}`);

      if (this.config.reinstallOnConfigChange) {
        return this.createResult(
          false,
          'configuration_changed',
          'Configuration changed, will reinstall',
          previousState
        );
      } else {
        warning(
          'Configuration changed but reinstallOnConfigChange is disabled'
        );
      }
    }

    // Check if metanorma is actually available in PATH
    const isAvailable = await this.checkMetanormaAvailable();

    if (!isAvailable) {
      info('Metanorma not found in PATH despite state file existing');
      return this.createResult(
        false,
        'not_installed',
        'Metanorma not found, will reinstall',
        previousState
      );
    }

    // Get installed version
    const installedVersion = await this.getInstalledVersion();

    // All checks pass → skip installation
    const details = installedVersion
      ? `Metanorma ${installedVersion} is already installed (installed at ${previousState.installedAt})`
      : `Metanorma is already installed`;

    return this.createResult(
      true,
      'already_installed',
      details,
      previousState,
      installedVersion
    );
  }

  /**
   * Skip installation when the exact requested version is already installed
   * and available in PATH, even without a saved state file.
   */
  private async checkRequestedVersionInstalled(
    settings: IMetanormaSettings
  ): Promise<IdempotencyResult | null> {
    if (!settings.version) {
      return null;
    }

    if (!(await this.checkMetanormaAvailable())) {
      return null;
    }

    const installedVersion = await this.getInstalledVersion();
    if (!installedVersion || installedVersion !== settings.version) {
      return null;
    }

    return this.createResult(
      true,
      'already_installed',
      `Metanorma ${installedVersion} is already installed; skipping installation`,
      undefined,
      installedVersion
    );
  }

  /**
   * Save the current installation state after successful installation.
   *
   * @param settings - The installation settings used
   * @param installedVersion - The actual version installed (null if undetectable)
   */
  async saveInstallationState(
    settings: IMetanormaSettings,
    installedVersion: string | null
  ): Promise<void> {
    try {
      const state: InstallationState = {
        platform: settings.platform,
        installationMethod: settings.installationMethod,
        version: settings.version,
        installPath: settings.installPath,
        installedAt: this.config.now!(),
        metanormaVersion: installedVersion,
        checksum: this.calculateChecksum(settings)
      };

      const content = JSON.stringify(state, null, 2);
      await fs.writeFile(this.stateFilePath, content, 'utf-8');

      info(`Saved installation state to ${this.stateFilePath}`);
      debug(`State: ${content}`);
    } catch (error) {
      warning(`Failed to save installation state: ${error}`);
    }
  }

  /**
   * Load the previous installation state from filesystem.
   *
   * @returns InstallationState if found and valid, null otherwise
   */
  async loadInstallationState(): Promise<InstallationState | null> {
    try {
      // Check if state file exists
      if (!existsSync(this.stateFilePath)) {
        debug(`State file does not exist: ${this.stateFilePath}`);
        return null;
      }

      // Read and parse state file
      const content = await fs.readFile(this.stateFilePath, 'utf-8');
      const state = JSON.parse(content) as InstallationState;

      // Validate required fields
      const validation = this.validateState(state);
      if (!validation.valid) {
        warning(`Invalid state file: ${validation.reason}`);
        return null;
      }

      debug(`Loaded installation state from ${this.stateFilePath}`);
      return state;
    } catch (error) {
      if (error instanceof SyntaxError) {
        warning(`Corrupt state file: ${error}`);
      } else {
        warning(`Failed to load installation state: ${error}`);
      }
      return null;
    }
  }

  /**
   * Clear the installation state (for cleanup or testing).
   */
  async clearState(): Promise<void> {
    try {
      if (existsSync(this.stateFilePath)) {
        await fs.unlink(this.stateFilePath);
        info('Cleared installation state');
      }
    } catch (error) {
      warning(`Failed to clear state: ${error}`);
    }
  }

  /**
   * Get the state file path (for testing or debugging).
   */
  getStateFilePath(): string {
    return this.stateFilePath;
  }

  /**
   * Check if the current environment matches the saved state.
   */
  private checkEnvironmentMatch(
    settings: IMetanormaSettings,
    state: InstallationState
  ): {matches: boolean; reason: string} {
    // Check platform
    if (state.platform !== settings.platform) {
      return {
        matches: false,
        reason: `Platform changed: ${state.platform} → ${settings.platform}`
      };
    }

    // Check installation method
    if (state.installationMethod !== settings.installationMethod) {
      return {
        matches: false,
        reason: `Installation method changed: ${state.installationMethod} → ${settings.installationMethod}`
      };
    }

    // Check if install paths are related (one contains the other)
    // This handles cases where GITHUB_WORKSPACE might vary slightly
    const pathsRelated =
      settings.installPath.startsWith(state.installPath) ||
      state.installPath.startsWith(settings.installPath);

    if (!pathsRelated) {
      return {
        matches: false,
        reason: `Install path changed: ${state.installPath} → ${settings.installPath}`
      };
    }

    return {matches: true, reason: ''};
  }

  /**
   * Calculate a checksum of the relevant settings for change detection.
   */
  private calculateChecksum(settings: IMetanormaSettings): string {
    const checksumData: ISettingsForChecksum = {
      platform: settings.platform,
      installationMethod: settings.installationMethod,
      version: settings.version || '',
      snapChannel: settings.snapChannel,
      chocoPrerelease: settings.chocoPrerelease,
      gemfile: settings.gemfile,
      bundlerVersion: settings.bundlerVersion || '2.6.5'
    };

    // Create deterministic string and hash it
    const sortedKeys = Object.keys(checksumData).sort();
    const sortedData: Record<string, any> = {};
    for (const key of sortedKeys) {
      sortedData[key] = checksumData[key as keyof ISettingsForChecksum];
    }

    const content = JSON.stringify(sortedData);
    return crypto.createHash('md5').update(content).digest('hex');
  }

  /**
   * Check if metanorma command is available in PATH.
   */
  private async checkMetanormaAvailable(): Promise<boolean> {
    // Method 1: Try 'command -v'
    try {
      const exitCode = await exec('command', ['-v', 'metanorma'], {
        silent: true,
        ignoreReturnCode: true
      });
      if (exitCode === 0) {
        return true;
      }
    } catch {
      // Continue to next method
    }

    // Method 2: Try 'which' as fallback
    try {
      const exitCode = await exec('which', ['metanorma'], {
        silent: true,
        ignoreReturnCode: true
      });
      return exitCode === 0;
    } catch {
      return false;
    }
  }

  /**
   * Get the installed metanorma version.
   */
  private async getInstalledVersion(): Promise<string | null> {
    try {
      let stdout = '';

      await exec('metanorma', ['--version'], {
        silent: true,
        listeners: {
          stdout: (data: Buffer) => {
            stdout += data.toString();
          }
        }
      });

      // Parse version from common output formats:
      // "Metanorma::Cli 1.19.6" (metanorma-cli; this is the version the
      //   action installs and the version input refers to)
      // "Metanorma 2.2.9" (metanorma core gem)
      // "metanorma version 1.14.3"
      // "metanorma version v1.14.3"
      // "1.14.3"
      const patterns = [
        /^Metanorma::Cli\s+v?(\d+\.\d+\.\d+)/im,
        /^Metanorma\s+v?(\d+\.\d+\.\d+)/im,
        /metanorma\s+version\s+v?(\d+\.\d+\.\d+)/i,
        /^v?(\d+\.\d+\.\d+)$/m
      ];

      for (const pattern of patterns) {
        const match = stdout.match(pattern);
        if (match) {
          return match[1];
        }
      }

      return null;
    } catch {
      return null;
    }
  }

  /**
   * Validate the structure of a loaded state.
   */
  private validateState(state: InstallationState): {
    valid: boolean;
    reason: string;
  } {
    const required: (keyof InstallationState)[] = [
      'platform',
      'installationMethod',
      'checksum'
    ];

    for (const field of required) {
      if (state[field] === undefined || state[field] === null) {
        return {valid: false, reason: `Missing required field: ${field}`};
      }
    }

    if (typeof state.checksum !== 'string' || state.checksum.length !== 32) {
      return {valid: false, reason: 'Invalid checksum format'};
    }

    return {valid: true, reason: ''};
  }

  /**
   * Create a standardized result object.
   */
  private createResult(
    shouldSkip: boolean,
    reason: IdempotencyResult['reason'],
    details: string,
    previousState?: InstallationState,
    installedVersion?: string | null
  ): IdempotencyResult {
    return {
      shouldSkip,
      reason,
      details,
      previousState,
      installedVersion
    };
  }
}
