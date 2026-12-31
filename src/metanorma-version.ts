import {exec} from '@actions/exec';

// Output formats:
// "Metanorma::Cli 1.19.6" (metanorma-cli; this is the version the action
//   installs and the version input refers to)
// "Metanorma 2.2.9" (metanorma core gem)
// "metanorma version 1.14.3"
// "metanorma version v1.14.3"
// "1.14.3"
const VERSION_PATTERNS = [
  /^Metanorma::Cli\s+v?(\d+\.\d+\.\d+)/im,
  /^Metanorma\s+v?(\d+\.\d+\.\d+)/im,
  /metanorma\s+version\s+v?(\d+\.\d+\.\d+)/i,
  /^v?(\d+\.\d+\.\d+)$/m
];

/**
 * Parse the installed metanorma-cli version from `metanorma --version` output.
 */
export function parseMetanormaVersion(output: string): string | null {
  for (const pattern of VERSION_PATTERNS) {
    const match = output.match(pattern);
    if (match) {
      return match[1];
    }
  }
  return null;
}

/**
 * Detect the metanorma-cli version currently available on PATH.
 * Returns null when metanorma is not installed or its version cannot be parsed.
 */
export async function getInstalledMetanormaVersion(): Promise<string | null> {
  try {
    let stdout = '';

    await exec('metanorma', ['--version'], {
      silent: true,
      ignoreReturnCode: true,
      listeners: {
        stdout: (data: Buffer) => {
          stdout += data.toString();
        }
      }
    });

    return parseMetanormaVersion(stdout);
  } catch {
    return null;
  }
}
