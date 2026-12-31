import * as cache from '@actions/cache';
import {info, warning} from '@actions/core';
import {existsSync} from 'fs';

/**
 * Restore a cross-run cache. Returns the matched cache key, or undefined
 * when nothing was restored or the cache service failed.
 */
export async function restoreCache(
  paths: string[],
  primaryKey: string,
  restoreKeys: string[] = []
): Promise<string | undefined> {
  if (paths.length === 0) {
    return undefined;
  }

  try {
    const matchedKey = await cache.restoreCache(paths, primaryKey, restoreKeys);
    if (matchedKey) {
      info(`Cache restored from key: ${matchedKey}`);
    } else {
      info(`Cache not found for key: ${primaryKey}`);
    }
    return matchedKey;
  } catch (error) {
    warning(
      `Cache restore failed for ${primaryKey}: ${
        error instanceof Error ? error.message : error
      }`
    );
    return undefined;
  }
}

/**
 * Save a cross-run cache. Returns true when the cache was saved.
 * Existing identical caches and service failures are logged as warnings
 * and never fail the installation.
 */
export async function saveCache(
  paths: string[],
  key: string
): Promise<boolean> {
  const existingPaths = paths.filter(path => {
    try {
      return existsSync(path);
    } catch {
      return false;
    }
  });

  if (existingPaths.length === 0) {
    return false;
  }

  try {
    await cache.saveCache(existingPaths, key);
    info(`Cache saved with key: ${key}`);
    return true;
  } catch (error) {
    warning(
      `Cache save failed for ${key}: ${
        error instanceof Error ? error.message : error
      }`
    );
    return false;
  }
}
