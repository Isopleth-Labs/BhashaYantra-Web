import type { AccountWorkspaceRole } from "@/domain/accounts/account-workspaces";

export interface SavedLoginCredential {
  readonly email: string;
  readonly password: string;
  readonly role: AccountWorkspaceRole;
}

// The browser adapter never stores passwords in localStorage, sessionStorage or cookies.
// Users can choose their own browser password manager through the native login form.
export async function loadSavedLoginCredential(): Promise<SavedLoginCredential | null> {
  return null;
}

export async function saveLoginCredential(credential: SavedLoginCredential) {
  void credential;
  return false;
}

export async function clearSavedLoginCredential() {
  return false;
}
