import {which} from '@actions/io';

/**
 * Check whether a command is available on PATH.
 *
 * Uses @actions/io.which so lookup works on every platform: it resolves
 * PATHEXT extensions on Windows (`metanorma.exe`, `.cmd`, `.bat`) instead of
 * spawning `command` (a cmd builtin, not an executable) or `which` (not
 * standard on Windows runners).
 */
export async function commandExists(command: string): Promise<boolean> {
  try {
    const resolved = await which(command, false);
    return resolved !== '';
  } catch {
    return false;
  }
}
