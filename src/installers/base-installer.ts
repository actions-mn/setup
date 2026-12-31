import type {IMetanormaSettings} from '../metanorma-settings.js';
import {debug, info} from '@actions/core';
import {exec} from '@actions/exec';
import {createWriteStream, promises as fs} from 'fs';
import fetch from 'node-fetch';
import {commandExists as findCommand} from '../command-exists.js';
import {getInstalledMetanormaVersion} from '../metanorma-version.js';

/**
 * Base installer interface
 * All platform-specific installers must implement this interface
 */
export interface IMetanormaInstaller {
  /**
   * Install Metanorma
   * @param settings Installation settings
   */
  install(settings: IMetanormaSettings): Promise<void>;

  /**
   * Cleanup after installation
   * Removes temporary files, partial installations, etc.
   */
  cleanup(): Promise<void>;
}

/**
 * Abstract base class for installers
 * Provides common functionality for all installers
 */
export abstract class BaseInstaller implements IMetanormaInstaller {
  /**
   * Execute a command and return the exit code
   */
  protected async execCommand(
    command: string,
    args: string[] = [],
    options: Record<string, unknown> = {}
  ): Promise<number> {
    const fullCommand = [command, ...args].join(' ');
    debug(`Executing: ${fullCommand}`);
    const result = await exec(command, args, options);
    // When ignoreReturnCode is true, exec returns an object with {code, stdout, stderr}
    // Otherwise it returns the exit code directly
    if (typeof result === 'number') {
      return result;
    }
    // result is an object with code property
    const code = (result as {code?: number}).code;
    return code !== undefined ? code : 1; // Default to 1 (failure) if code is undefined
  }

  /**
   * Download a file from URL
   */
  protected async downloadFile(url: string, path: string): Promise<void> {
    debug(`Downloading ${url} to ${path}`);
    const res = await fetch(url);

    await new Promise<void>((resolve, reject) => {
      const fileStream = createWriteStream(path);
      if (res.body) {
        res.body.pipe(fileStream);
        res.body.on('error', (err: Error) => {
          reject(err);
        });
        fileStream.on('finish', () => {
          debug(`Download completed: ${path}`);
          resolve();
        });
        fileStream.on('error', (err: Error) => {
          reject(err);
        });
      } else {
        reject(new Error('Missing body in response'));
      }
    });
  }

  /**
   * Execute a command and capture its combined output
   */
  protected async execCommandOutput(
    command: string,
    args: string[] = [],
    options: Record<string, unknown> = {}
  ): Promise<{exitCode: number; output: string}> {
    let output = '';
    const exitCode = await this.execCommand(command, args, {
      ...options,
      listeners: {
        stdout: (data: Buffer) => {
          output += data.toString();
        },
        stderr: (data: Buffer) => {
          output += data.toString();
        }
      }
    });
    return {exitCode, output};
  }

  /**
   * Check if a command exists.
   * Uses @actions/io.which so it works on Windows as well as Unix.
   */
  protected async commandExists(command: string): Promise<boolean> {
    return findCommand(command);
  }

  /**
   * Return true (and log) when the requested metanorma version is already
   * installed and available in PATH, so native installers can skip a
   * redundant package-manager installation.
   */
  protected async shouldSkipNativeInstall(
    settings: IMetanormaSettings
  ): Promise<boolean> {
    if (!settings.version || settings.version === 'latest') {
      return false;
    }

    const installedVersion = await getInstalledMetanormaVersion();
    if (installedVersion === settings.version) {
      info(
        `Metanorma ${installedVersion} is already installed; skipping native installation`
      );
      return true;
    }

    return false;
  }

  abstract install(settings: IMetanormaSettings): Promise<void>;
  abstract cleanup(): Promise<void>;
}
