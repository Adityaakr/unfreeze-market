/** Every chart links to the script that produced it (spec reporting rule). */
export const REPO_BLOB = "https://github.com/Adityaakr/unfreeze-market/blob/main/";
export const repoLink = (path: string) => `${REPO_BLOB}${path.replace(/^\/+/, "")}`;
