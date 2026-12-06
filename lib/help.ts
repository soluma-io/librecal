import { UPSTREAM_SOURCE_URL } from "./env";

const GUIDE_PATH = "docs/06-user-guide/README.md";

/**
 * The user guide behind the shell's Help item: the repository's Markdown guide on GitHub, at the
 * tag of the running release so it describes the screens this instance shows. A version that is
 * not a plain release (a pre-release or a local build) gets the main branch.
 */
export function userGuideUrl(version: string): string {
  const ref = /^\d+\.\d+\.\d+$/.test(version) ? `v${version}` : "main";
  return `${UPSTREAM_SOURCE_URL}/blob/${ref}/${GUIDE_PATH}`;
}
