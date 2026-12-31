import type {IMetanormaSettings} from '../metanorma-settings.js';
import {BaseInstaller} from './base-installer.js';
import {startGroup, endGroup, info, debug} from '@actions/core';
import {existsSync} from 'fs';
import {dirname, join} from 'path';
import {which} from '@actions/io';

const METANORMA_TAP = 'metanorma/metanorma';

/**
 * macOS Homebrew installer
 * Installs Metanorma using Homebrew package manager
 */
export class BrewInstaller extends BaseInstaller {
  private formulaPath = 'metanorma.rb';
  private localTap = 'actions-mn/setup';

  /**
   * Resolve the Homebrew prefix for this machine.
   * Apple Silicon defaults to /opt/homebrew, Intel macOS to /usr/local.
   */
  private async getBrewPrefix(): Promise<string> {
    const {output} = await this.execCommandOutput('brew', ['--prefix'], {
      silent: true,
      ignoreReturnCode: true
    });
    const prefix = output.trim();
    if (prefix) {
      return prefix;
    }

    const envPrefix = process.env['HOMEBREW_PREFIX'];
    if (envPrefix) {
      return envPrefix;
    }

    try {
      const brewPath = await which('brew', false);
      if (brewPath) {
        return dirname(dirname(brewPath));
      }
    } catch {
      // fall through to arch default
    }

    return process.arch === 'arm64' ? '/opt/homebrew' : '/usr/local';
  }

  /**
   * Check whether a tap is already installed on this runner.
   */
  private async isTapped(tap: string): Promise<boolean> {
    const {exitCode, output} = await this.execCommandOutput('brew', ['tap'], {
      silent: true,
      ignoreReturnCode: true
    });
    if (exitCode !== 0) {
      return false;
    }
    return output
      .split('\n')
      .map(line => line.trim())
      .some(line => line === tap || line.startsWith(`${tap} `));
  }

  async install(settings: IMetanormaSettings): Promise<void> {
    startGroup('Installing Metanorma via Homebrew');

    try {
      if (await this.shouldSkipNativeInstall(settings)) {
        return;
      }

      let command = 'brew';
      let args: string[] = ['install'];

      if (settings.version) {
        // For versioned installs, tap at a specific version
        const brewPrefix = await this.getBrewPrefix();
        const tapDir = join(
          brewPrefix,
          'Library',
          'Taps',
          'metanorma',
          'homebrew-metanorma'
        );

        // Ensure tap exists
        await this.execCommand('brew', ['tap', METANORMA_TAP], {
          silent: true,
          ignoreReturnCode: true
        });

        if (existsSync(tapDir)) {
          // Checkout the specific version tag
          await this.execCommand('git', ['checkout', `v${settings.version}`], {
            cwd: tapDir,
            silent: true,
            ignoreReturnCode: true
          });

          // Update brew to pick up the changes
          await this.execCommand('brew', ['update', METANORMA_TAP], {
            silent: true,
            ignoreReturnCode: true
          });
        } else {
          info(
            `Homebrew tap directory not found at ${tapDir}; installing from the tap default`
          );
        }

        args.push(`${METANORMA_TAP}/metanorma`);
      } else {
        // Install latest from tap
        args.push(`${METANORMA_TAP}/metanorma`);
      }

      info(
        `Installing Metanorma${settings.version ? ` version ${settings.version}` : ' latest'}...`
      );
      const exitCode = await this.execCommand(command, args);

      if (exitCode !== 0) {
        throw new Error(
          `Homebrew installation failed with exit code ${exitCode}`
        );
      }

      info('✓ Metanorma installed successfully via Homebrew');
    } finally {
      endGroup();
    }
  }

  async cleanup(): Promise<void> {
    startGroup('Cleaning up Homebrew installation');

    try {
      // Only untap when the tap is actually present
      if (await this.isTapped(this.localTap)) {
        await this.execCommand('brew', ['untap', this.localTap], {
          silent: true,
          ignoreReturnCode: true
        });
        info('✓ Cleanup completed');
      } else {
        debug(`Tap ${this.localTap} is not present; skipping untap`);
        info('✓ Cleanup completed');
      }
    } finally {
      endGroup();
    }
  }
}
