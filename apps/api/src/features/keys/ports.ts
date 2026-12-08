/**
 * A service that makes keys (079): from the person's own key, one key per project with the least
 * rights, and its revocation. The provider id is the connection's; no provider name here.
 */
export interface KeyMinter {
  readonly provider: string;
  /** The project variable the key fills, as the project's code reads it. */
  readonly variable: string;
  mint(
    credential: string,
    project: { name: string; databaseRef: string | null },
  ): Promise<{ externalId: string; secret: string }>;
  revoke(credential: string, externalId: string): Promise<void>;
}
