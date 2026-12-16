import bcrypt from 'bcryptjs';

export class PasswordHasher {
  private readonly dummyHash: Promise<string>;

  constructor(private readonly rounds: number) {
    // Compared against when an email is unknown, so a failed login takes
    // the same time whether or not the account exists.
    this.dummyHash = bcrypt.hash('dummy-password-for-timing', rounds);
  }

  hash(password: string): Promise<string> {
    return bcrypt.hash(password, this.rounds);
  }

  async verify(password: string, hash: string | undefined): Promise<boolean> {
    if (!hash) {
      await bcrypt.compare(password, await this.dummyHash);
      return false;
    }
    return bcrypt.compare(password, hash);
  }
}
