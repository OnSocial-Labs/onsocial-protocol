export class DmRegistrationError extends Error {
  readonly code: string;

  constructor(message: string, code = 'DM_REGISTRATION_UNAVAILABLE') {
    super(message);
    this.name = 'DmRegistrationError';
    this.code = code;
  }
}
