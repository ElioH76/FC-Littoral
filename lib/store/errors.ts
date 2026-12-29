/** Erreur métier affichable telle quelle à l'utilisateur. */
export class StoreError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 422,
  ) {
    super(message);
  }
}
