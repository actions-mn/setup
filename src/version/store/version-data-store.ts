import {info} from '@actions/core';
import {MnenvYamlFetcher} from '../client/mnenv-yaml-fetcher.js';
import type {MnenvAllVersions} from '../types/mnenv-types.js';
import {SnapProvider} from '../providers/snap-provider.js';
import {GemfileProvider} from '../providers/gemfile-provider.js';
import {HomebrewProvider} from '../providers/homebrew-provider.js';
import {ChocolateyProvider} from '../providers/chocolatey-provider.js';
import {BinaryProvider} from '../providers/binary-provider.js';
import type {IVersionProvider, Platform} from '../types/provider-types.js';
import type {VersionPlatform} from '../client/mnenv-yaml-fetcher.js';

const EMPTY_PLATFORM_DATA = {count: 0, latest: '', versions: []};

/**
 * VersionDataStore manages version data for all platforms.
 *
 * Responsibilities:
 * - Fetch version data from metanorma/versions YAML files via HTTPS,
 *   lazily and only for the platform actually requested
 * - Create and cache platform-specific providers
 * - Provide typed access to each platform's provider
 * - No Ruby/Bundler/git needed - pure TypeScript implementation
 *
 * @sealed This class uses a singleton pattern and should not be extended.
 */
export class VersionDataStore {
  private static instance: VersionDataStore | null = null;
  private fetcher: MnenvYamlFetcher;
  private providers: Map<Platform, IVersionProvider>;
  private pendingProviders: Map<Platform, Promise<IVersionProvider>>;

  private constructor() {
    this.fetcher = new MnenvYamlFetcher();
    this.providers = new Map();
    this.pendingProviders = new Map();
  }

  /**
   * Get the singleton instance.
   * Does not fetch any version data until a provider is requested.
   */
  static async getInstance(): Promise<VersionDataStore | null> {
    if (!VersionDataStore.instance) {
      VersionDataStore.instance = new VersionDataStore();
    }
    return VersionDataStore.instance;
  }

  /**
   * Fetch and construct the provider for one platform on first use.
   */
  private async createProvider(platform: Platform): Promise<IVersionProvider> {
    info(`Initializing version data for platform: ${platform}`);

    const platformData = await this.fetcher.fetchPlatform(
      platform as VersionPlatform
    );
    if (!platformData) {
      throw new Error(`Failed to fetch version data for ${platform}`);
    }

    const data = {
      gemfile: EMPTY_PLATFORM_DATA,
      snap: EMPTY_PLATFORM_DATA,
      homebrew: EMPTY_PLATFORM_DATA,
      chocolatey: EMPTY_PLATFORM_DATA,
      binary: EMPTY_PLATFORM_DATA,
      [platform]: platformData
    } as unknown as MnenvAllVersions;

    switch (platform) {
      case 'snap':
        return new SnapProvider(data);
      case 'gemfile':
        return new GemfileProvider(data);
      case 'homebrew':
        return new HomebrewProvider(data);
      case 'chocolatey':
        return new ChocolateyProvider(data);
      case 'binary':
        return new BinaryProvider(data);
      default:
        throw new Error(`Unknown platform: ${platform}`);
    }
  }

  /**
   * Get provider for a specific platform (lazy fetch, cached).
   * @throws Error if version data cannot be fetched
   */
  async getProvider(platform: Platform): Promise<IVersionProvider> {
    const cached = this.providers.get(platform);
    if (cached) {
      return cached;
    }

    let pending = this.pendingProviders.get(platform);
    if (!pending) {
      pending = this.createProvider(platform);
      this.pendingProviders.set(platform, pending);
    }

    try {
      const provider = await pending;
      this.providers.set(platform, provider);
      return provider;
    } catch (error) {
      this.pendingProviders.delete(platform);
      throw error;
    }
  }

  /**
   * Get snap provider (typed).
   */
  async getSnapProvider(): Promise<SnapProvider> {
    return (await this.getProvider('snap')) as SnapProvider;
  }

  /**
   * Get gemfile provider (typed).
   */
  async getGemfileProvider(): Promise<GemfileProvider> {
    return (await this.getProvider('gemfile')) as GemfileProvider;
  }

  /**
   * Get homebrew provider (typed).
   */
  async getHomebrewProvider(): Promise<HomebrewProvider> {
    return (await this.getProvider('homebrew')) as HomebrewProvider;
  }

  /**
   * Get chocolatey provider (typed).
   */
  async getChocolateyProvider(): Promise<ChocolateyProvider> {
    return (await this.getProvider('chocolatey')) as ChocolateyProvider;
  }

  /**
   * Get binary provider (typed).
   */
  async getBinaryProvider(): Promise<BinaryProvider> {
    return (await this.getProvider('binary')) as BinaryProvider;
  }

  /**
   * Clean up resources (no-op for YAML fetcher, kept for API compatibility).
   */
  async cleanup(): Promise<void> {
    // No cleanup needed for YAML fetcher
  }
}
