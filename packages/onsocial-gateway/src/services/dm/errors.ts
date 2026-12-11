export class DmMailboxError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'DmMailboxError';
    this.status = status;
    this.code = code;
  }
}
