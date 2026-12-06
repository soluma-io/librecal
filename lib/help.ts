const GUIDE_PATH = "docs/06-user-guide/README.md";

/**
 * The user guide behind the shell's Help item: the Markdown guide in the source repository
 * (SOURCE_URL, so a fork's Help opens the fork's guide), at the tag of the running release so it
 * describes the screens this instance shows. A version that is not a plain release (a pre-release
 * or a local build) gets the main branch. The `/blob/<ref>/` path is GitHub's (and Gitea's).
 */
export function userGuideUrl(version: string, sourceUrl: string): string {
  const ref = /^\d+\.\d+\.\d+$/.test(version) ? `v${version}` : "main";
  return `${sourceUrl.replace(/\/+$/, "")}/blob/${ref}/${GUIDE_PATH}`;
}
