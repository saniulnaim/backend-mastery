import { OAuth2Client } from 'google-auth-library';
import { HttpError } from './errors.js';

export interface GoogleIdentity {
  /** Google's stable user id. Never changes, unlike the email. */
  sub: string;
  email: string;
  /** Google has confirmed the user owns this address. */
  emailVerified: boolean;
  name: string;
}

/** Turns a Google ID token into who it belongs to, or throws. */
export interface GoogleVerifier {
  verify(idToken: string): Promise<GoogleIdentity>;
}

/**
 * Talks to Google: checks the token's signature, expiry and that it was issued
 * for OUR client id. Tests replace this with a fake via `setGoogleVerifier`.
 */
export class RealGoogleVerifier implements GoogleVerifier {
  private client = new OAuth2Client();

  async verify(idToken: string): Promise<GoogleIdentity> {
    const clientId = process.env.GOOGLE_CLIENT_ID;

    if (!clientId) {
      throw new HttpError(503, 'Google login is not configured');
    }

    const ticket = await this.client.verifyIdToken({ idToken, audience: clientId });
    const payload = ticket.getPayload();

    if (!payload?.sub || !payload.email) {
      throw new Error('Google token has no subject or email');
    }

    return {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: payload.email_verified === true,
      name: payload.name ?? payload.email.split('@')[0] ?? 'User',
    };
  }
}

let current: GoogleVerifier = new RealGoogleVerifier();

export function getGoogleVerifier(): GoogleVerifier {
  return current;
}

export function setGoogleVerifier(verifier: GoogleVerifier): void {
  current = verifier;
}
