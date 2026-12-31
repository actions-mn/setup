import type {IMetanormaSettings} from '../metanorma-settings.js';
import {BaseInstaller} from './base-installer.js';
import {
  startGroup,
  endGroup,
  info,
  debug,
  warning,
  addPath
} from '@actions/core';
import * as tc from '@actions/tool-cache';
import {
  existsSync,
  mkdirSync,
  copyFileSync,
  chmodSync,
  readdirSync,
  rmSync
} from 'fs';
import {join} from 'path';
import {homedir} from 'os';
import {Platform} from '../platform-detector.js';
import {getVersionStore} from '../version/index.js';
import type {BinaryProvider, BinaryPlatformArtifact} from '../version/index.js';
import {saveTempFiles} from '../state-helper.js';
import {restoreCache, saveCache} from '../cache-helper.js';

/**
 * Binary installer for packed-mn releases
 *
 * Downloads pre-compiled Metanorma binaries directly from GitHub releases.
 * This is the fastest installation method as it doesn't require package managers
 * or Ruby/Bundler.
 */
export class BinaryInstaller extends BaseInstaller {
  private tempFiles: string[] = [];

  /**
   * Install Metanorma using packed-mn binary
   */
  async install(settings: IMetanormaSettings): Promise<void> {
    startGroup('Installing Metanorma via binary (packed-mn)');

    try {
      const version = settings.version || 'latest';

      // Get the version store to fetch binary info
      const store = await getVersionStore();
      if (!store) {
        throw new Error('Failed to fetch version data for binary installation');
      }

      const binaryProvider = await store.getBinaryProvider();

      // Resolve version
      const resolvedVersion =
        version === 'latest' ? binaryProvider.getLatest() : version;

      if (!resolvedVersion) {
        throw new Error(`Could not resolve version: ${version}`);
      }

      // Check if version is available
      if (!binaryProvider.isAvailable(resolvedVersion)) {
        const available = binaryProvider
          .getAvailableVersions()
          .slice(-10)
          .join(', ');
        throw new Error(
          `Version ${resolvedVersion} is not available as binary.\n` +
            `Available versions (last 10): ${available}`
        );
      }

      info(`Installing Metanorma ${resolvedVersion} via packed-mn binary`);

      // Get the best matching artifact for current platform
      const artifact = binaryProvider.getBestMatch(resolvedVersion);
      if (!artifact) {
        const platforms = binaryProvider.getPlatforms(resolvedVersion);
        throw new Error(
          `No binary available for current platform (${process.platform}/${process.arch}).\n` +
            `Available platforms: ${platforms.map(p => `${p.name}/${p.arch}`).join(', ')}`
        );
      }

      info(
        `Selected binary: ${artifact.filename} (${formatSize(artifact.size)})`
      );

      // Check if already cached in the runner tool cache
      const toolPath = tc.find('metanorma', resolvedVersion, artifact.arch);
      if (toolPath) {
        info(`Found cached binary at: ${toolPath}`);
        await this.addToPath(toolPath);
        await this.verifyInstallation();
        info('Metanorma installed successfully from cache');
        return;
      }

      const binaryName =
        process.platform === 'win32' ? 'metanorma.exe' : 'metanorma';
      const cacheKey = `metanorma-binary-${process.platform}-${artifact.arch}-${resolvedVersion}-${artifact.filename}`;
      const cacheDir = join(
        homedir(),
        '.metanorma',
        'binary',
        resolvedVersion,
        artifact.arch
      );
      const cachedBinary = join(cacheDir, binaryName);

      // Check cross-run cache (tool-cache is per-job on hosted runners)
      const restoredKey = await restoreCache([cacheDir], cacheKey);
      if (restoredKey && existsSync(cachedBinary)) {
        info(`Found cross-run cached binary at: ${cachedBinary}`);
        await this.addToPath(cacheDir);
        try {
          await this.verifyInstallation();
          info('Metanorma installed successfully from cache');
          return;
        } catch (error) {
          warning(
            `Cached binary verification failed, downloading again: ${error}`
          );
        }
      }

      // Download the binary
      const downloadPath = await this.downloadBinary(artifact, resolvedVersion);

      // Extract and install
      const installPath = await this.extractAndInstall(
        downloadPath,
        artifact,
        resolvedVersion
      );

      // Store in cross-run cache for future runs
      const installedBinary = join(installPath, binaryName);
      if (existsSync(installedBinary)) {
        try {
          mkdirSync(cacheDir, {recursive: true});
          copyFileSync(installedBinary, cachedBinary);
          if (process.platform !== 'win32') {
            chmodSync(cachedBinary, 0o755);
          }
          await saveCache([cacheDir], cacheKey);
        } catch (error) {
          warning(`Failed to populate cross-run binary cache: ${error}`);
        }
      }

      // Add to PATH
      await this.addToPath(installPath);

      // Verify installation
      await this.verifyInstallation();

      info(`Metanorma ${resolvedVersion} installed successfully via binary`);
    } finally {
      endGroup();
    }
  }

  /**
   * Download the binary file
   */
  private async downloadBinary(
    artifact: BinaryPlatformArtifact,
    version: string
  ): Promise<string> {
    info(`Downloading from: ${artifact.url}`);

    const downloadPath = await tc.downloadTool(artifact.url);
    this.trackTempFile(downloadPath);

    debug(`Downloaded to: ${downloadPath}`);
    return downloadPath;
  }

  /**
   * Record a temporary path and persist it in action state so the post
   * action (which runs with a fresh installer instance) can clean it up.
   */
  private trackTempFile(filePath: string): void {
    this.tempFiles.push(filePath);
    saveTempFiles(this.tempFiles);
  }

  /**
   * Extract and install the binary
   */
  private async extractAndInstall(
    downloadPath: string,
    artifact: BinaryPlatformArtifact,
    version: string
  ): Promise<string> {
    let extractedPath: string;

    // Extract based on format
    if (artifact.format === 'zip' || artifact.format === 'exe') {
      // Windows uses zip or exe
      if (artifact.format === 'exe') {
        // exe is a self-extracting archive or direct binary
        const targetDir = join(
          process.env.RUNNER_TEMP || '/tmp',
          'metanorma-binary'
        );
        mkdirSync(targetDir, {recursive: true});
        const targetPath = join(targetDir, 'metanorma.exe');
        copyFileSync(downloadPath, targetPath);
        extractedPath = targetDir;
      } else {
        extractedPath = await tc.extractZip(downloadPath);
      }
    } else {
      // tgz for macOS/Linux
      extractedPath = await tc.extractTar(downloadPath);
    }

    this.trackTempFile(extractedPath);
    debug(`Extracted to: ${extractedPath}`);

    // Find the binary in the extracted directory
    const binaryName =
      process.platform === 'win32' ? 'metanorma.exe' : 'metanorma';
    let binaryPath = join(extractedPath, binaryName);

    // Check if binary exists at root level
    if (!existsSync(binaryPath)) {
      // Look for it in subdirectories
      const entries = readdirSync(extractedPath, {withFileTypes: true});
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const subBinaryPath = join(extractedPath, entry.name, binaryName);
          if (existsSync(subBinaryPath)) {
            binaryPath = subBinaryPath;
            break;
          }
        }
      }
    }

    if (!existsSync(binaryPath)) {
      throw new Error(`Binary not found after extraction: ${binaryPath}`);
    }

    // Make executable (Unix)
    if (process.platform !== 'win32') {
      chmodSync(binaryPath, 0o755);
    }

    // Cache the tool
    const cachedPath = await tc.cacheFile(
      binaryPath,
      binaryName,
      'metanorma',
      version,
      artifact.arch
    );

    debug(`Cached to: ${cachedPath}`);
    return cachedPath;
  }

  /**
   * Add binary directory to PATH
   */
  private async addToPath(toolPath: string): Promise<void> {
    addPath(toolPath);
    info(`Added to PATH: ${toolPath}`);
  }

  /**
   * Verify Metanorma installation
   */
  private async verifyInstallation(): Promise<void> {
    info('Verifying installation...');

    const binaryName =
      process.platform === 'win32' ? 'metanorma.exe' : 'metanorma';
    const exitCode = await this.execCommand(binaryName, ['--version'], {
      silent: false,
      ignoreReturnCode: true
    });

    if (exitCode !== 0) {
      throw new Error('Metanorma installation verification failed');
    }

    info('Installation verified successfully');
  }

  /**
   * Cleanup temporary files
   */
  async cleanup(): Promise<void> {
    for (const tempFile of this.tempFiles) {
      try {
        if (existsSync(tempFile)) {
          rmSync(tempFile, {recursive: true, force: true});
          debug(`Cleaned up: ${tempFile}`);
        }
      } catch (error) {
        warning(`Failed to cleanup ${tempFile}: ${error}`);
      }
    }
    this.tempFiles = [];
  }
}

/**
 * Format file size in human-readable format
 */
function formatSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }

  return `${size.toFixed(1)} ${units[unitIndex]}`;
}
