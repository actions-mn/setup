import {describe, it, expect, vi, beforeEach} from 'vitest';
import * as core from '@actions/core';
import {buildOutputs, setOutputs} from '../src/output-helper';
import type {IMetanormaSettings} from '../src/metanorma-settings';
import {Platform, InstallationMethod} from '../src/platform-detector';

vi.mock('@actions/core');

const baseSettings = {
  version: null,
  snapChannel: 'stable',
  chocoPrerelease: false,
  platform: Platform.Linux,
  installPath: '/workspace',
  installationMethod: InstallationMethod.Native
} as IMetanormaSettings;

describe('OutputHelper', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reports idempotent=false after a fresh installation', () => {
    const outputs = buildOutputs(baseSettings, '1.14.3', false);

    expect(outputs.idempotent).toBe(false);
    expect(outputs.version).toBe('1.14.3');
  });

  it('reports idempotent=true when installation was skipped', () => {
    const outputs = buildOutputs(baseSettings, '1.14.3', true);

    expect(outputs.idempotent).toBe(true);
  });

  it('reports idempotent=false after a fresh install even when installed version is null', () => {
    const outputs = buildOutputs(baseSettings, null, false);

    expect(outputs.idempotent).toBe(false);
  });

  it('falls back to requested version then latest', () => {
    expect(
      buildOutputs({...baseSettings, version: '1.13.0'}, null, false).version
    ).toBe('1.13.0');
    expect(buildOutputs(baseSettings, null, false).version).toBe('latest');
  });

  it('sets string idempotent outputs', () => {
    setOutputs(baseSettings, '1.14.3', false);
    expect(core.setOutput).toHaveBeenCalledWith('idempotent', 'false');

    vi.mocked(core.setOutput).mockClear();
    setOutputs(baseSettings, '1.14.3', true);
    expect(core.setOutput).toHaveBeenCalledWith('idempotent', 'true');
  });
});
