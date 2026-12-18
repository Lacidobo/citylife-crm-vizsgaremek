/** Üzleti hiba HTTP-státusszal; az üzenet a felhasználónak szóló magyar szöveg. */
export class DomainError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
