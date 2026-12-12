/** Chooses which workspace the app shows: the one remembered in the cookie if the person still belongs to it, otherwise the first. */
export function pickWorkspace<T extends { id: string }>(workspaces: T[], chosenId: string | undefined): T | undefined {
  return workspaces.find((w) => w.id === chosenId) ?? workspaces[0];
}
