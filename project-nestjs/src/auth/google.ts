import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';

export interface GoogleIdentity {
  /** Google's stable user id. Never changes, unlike the email. */
  sub: string;
  email: string;
  /** Google has confirmed the user owns this address. */
  emailVerified: boolean;
  name: string;
}

/**
 * Turns a Google ID token into who it belongs to, or throws. An abstract class
 * so Nest can use it as the injection token (like `Mailer`); tests replace it
 * with a fake through `overrideProvider(GoogleVerifier)`.
 */
export abstract class GoogleVerifier {
  abstract verify(idToken: string): Promise<GoogleIdentity>;
}

/**
 * Talks to Google: checks the token's signature, expiry and that it was issued
 * for OUR client id.
 */
@Injectable()
export class RealGoogleVerifier extends GoogleVerifier {
  private readonly client = new OAuth2Client();

  async verify(idToken: string): Promise<GoogleIdentity> {
    const clientId = process.env.GOOGLE_CLIENT_ID;

    if (!clientId) {
      throw new ServiceUnavailableException('Google login is not configured');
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
