// Shapes the account routes send to the browser. No key material, no subject.

export interface AccountInfo {
  /** The Access login's email; null for the local dev user. */
  email: string | null;
  /** The local dev user (`next dev` with no Access settings). */
  dev: boolean;
  owner: boolean;
  visitorId: string;
  /** False until a browser has given the account the id its history is under. */
  adopted: boolean;
}
