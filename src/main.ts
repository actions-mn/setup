import {info, warning, setFailed} from '@actions/core';
import {getInputs} from './input-helper.js';
import {InstallerFactory} from './installers/installer-factory.js';
import {IsPost, cleanupSavedTempFiles} from './state-helper.js';
import {IdempotencyManager} from './idempotency/index.js';
import {FlavorInstaller, configureGitHubPackages} from './flavors/index.js';
import {setOutputs} from './output-helper.js';
import {getInstalledMetanormaVersion} from './metanorma-version.js';

async function run(): Promise<void> {
  const idempotency = new IdempotencyManager();

  try {
    // Get inputs
    const settings = await getInputs();

    // Check for idempotency (skip if already installed with same config)
    const idempotencyResult =
      await idempotency.checkAndSkipIfAlreadyInstalled(settings);

    if (idempotencyResult.shouldSkip) {
      info(`✓ ${idempotencyResult.details}`);
      // Still set outputs for downstream actions
      setOutputs(settings, idempotencyResult.installedVersion, true);
      return;
    }

    info(idempotencyResult.details || 'Proceeding with installation...');

    // Configure GitHub Packages authentication BEFORE main installation
    // This is needed if the existing Gemfile already references private gems
    if (settings.githubPackagesToken) {
      info('Configuring GitHub Packages authentication for private gems');
      await configureGitHubPackages(settings.githubPackagesToken);
    }

    // Create and use installer
    const installer = InstallerFactory.createInstaller(
      settings.platform,
      settings.installationMethod,
      settings
    );

    // Install Metanorma
    await installer.install(settings);

    // Install extra flavors if configured
    if (settings.extraFlavors && settings.extraFlavors.length > 0) {
      const flavorInstaller = new FlavorInstaller(settings);
      await flavorInstaller.installFlavors();
    }

    // Save installation state for idempotency
    const installedVersion = await getInstalledMetanormaVersion();
    await idempotency.saveInstallationState(settings, installedVersion);

    // Set outputs: this was a fresh installation, not an idempotent skip
    setOutputs(settings, installedVersion, false);

    info('✓ Metanorma installation completed successfully');
  } catch (error) {
    setFailed(`${(error as Error)?.message ?? error}`);
  }
}

async function cleanup(): Promise<void> {
  try {
    // Remove temporary files recorded by the main action (e.g. binary
    // downloads/extractions), which live on a different installer instance
    cleanupSavedTempFiles();

    // Get inputs to determine platform and installation method
    const settings = await getInputs();
    const installer = InstallerFactory.createInstaller(
      settings.platform,
      settings.installationMethod,
      settings
    );
    await installer.cleanup();

    // Also clear idempotency state on cleanup
    const idempotency = new IdempotencyManager();
    await idempotency.clearState();
  } catch (error) {
    warning(`${(error as Error)?.message ?? error}`);
  }
}

// Main entry point - use async IIFE to ensure proper awaiting
(async (): Promise<void> => {
  try {
    if (!IsPost) {
      await run();
    } else {
      await cleanup();
    }
  } catch (error) {
    setFailed(`Unhandled error: ${(error as Error)?.message ?? error}`);
  }
})();
