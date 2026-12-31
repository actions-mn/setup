import {setOutput} from '@actions/core';
import type {IMetanormaSettings} from './metanorma-settings.js';

export interface SetupOutputs {
  version: string;
  platform: string;
  installationMethod: string;
  idempotent: boolean;
}

/**
 * Build action outputs.
 *
 * `idempotent` is true only when an existing installation was reused
 * (the action skipped installing), regardless of whether the installed
 * version could be detected.
 */
export function buildOutputs(
  settings: IMetanormaSettings,
  installedVersion: string | null | undefined,
  idempotent: boolean
): SetupOutputs {
  return {
    version: installedVersion || settings.version || 'latest',
    platform: settings.platform,
    installationMethod: settings.installationMethod,
    idempotent
  };
}

export function setOutputs(
  settings: IMetanormaSettings,
  installedVersion: string | null | undefined,
  idempotent: boolean
): void {
  const outputs = buildOutputs(settings, installedVersion, idempotent);
  setOutput('version', outputs.version);
  setOutput('platform', outputs.platform);
  setOutput('installation-method', outputs.installationMethod);
  setOutput('idempotent', String(outputs.idempotent));
}
