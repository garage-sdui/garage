/**
 * Whether an edit is published straight from the Studio. On unless STUDIO_DIRECT_PUBLISH is false: then the Studio
 * offers a pull request instead, and only a merge (or `garage publish`) releases an edit.
 */
export const directPublish = (env: Record<string, string | undefined> = process.env) => !['false', '0'].includes((env.STUDIO_DIRECT_PUBLISH ?? '').trim().toLowerCase());
