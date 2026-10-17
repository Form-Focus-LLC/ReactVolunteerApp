import nodemailer from 'nodemailer';
import { defineSecret } from 'firebase-functions/params';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { db } from './firebaseAdmin';
import { sanitizeEmail, sanitizeSenderName } from '../shared';
import { assertNotificationLease, type NotificationLease } from './notificationLease';
import { projectId } from './environment';

// The Gmail app password stays in Secret Manager. Only the notify identity can
// read it, and only the digest and the admin status/test Functions bind it.
// A fresh dev project can exercise push and admin settings before Gmail is set
// up. Do not declare an unavailable secret: the CLI validates all declarations,
// even when deploying an unrelated subset of Functions. Production always binds it.
export const gmailAppPassword = projectId === 'tillerystreettrail-dev'
  && process.env.WATERSHED_EMAIL_ENABLED !== 'true' ? undefined : defineSecret('GMAIL_APP_PASSWORD');
export const gmailSecrets = gmailAppPassword ? [gmailAppPassword] : [];

const isEmulator = () => process.env.FUNCTIONS_EMULATOR === 'true';

export const emailConfigRef = () => db.collection('notificationConfig').doc('email');

export type EmailConfig = {
  senderAddress: string;
  senderName: string;
  digestEnabled: boolean;
  lastDigestRunAt: string | null;
  lastDigestStatus: string;
  lastDigestSent: number;
  lastDigestFailed: number;
};

function isoTime(value: unknown): string | null {
  return value && typeof (value as { toDate?: unknown }).toDate === 'function'
    ? (value as { toDate: () => Date }).toDate().toISOString()
    : null;
}

export async function loadEmailConfig(): Promise<EmailConfig> {
  const data = (await emailConfigRef().get()).data() ?? {};
  return {
    senderAddress: sanitizeEmail(data.senderAddress),
    senderName: sanitizeSenderName(data.senderName) || 'WatershedCrew',
    digestEnabled: data.digestEnabled === true,
    lastDigestRunAt: isoTime(data.lastDigestRunAt),
    lastDigestStatus: typeof data.lastDigestStatus === 'string' ? data.lastDigestStatus : '',
    lastDigestSent: Number(data.lastDigestSent) || 0,
    lastDigestFailed: Number(data.lastDigestFailed) || 0,
  };
}

export async function recordDigestRun(status: string, sent: number, failed: number, lease: NotificationLease): Promise<void> {
  await db.runTransaction(async tx => {
    await assertNotificationLease(tx, lease);
    tx.set(emailConfigRef(), {
      lastDigestRunAt: FieldValue.serverTimestamp(),
      lastDigestStatus: status,
      lastDigestSent: sent,
      lastDigestFailed: failed,
    }, { merge: true });
  });
}

/** The app password with Gmail's display spacing removed, or '' when it is not set. */
export function appPassword(): string {
  const raw = isEmulator() ? process.env.GMAIL_APP_PASSWORD || '' : gmailAppPassword?.value() || '';
  return raw.replace(/\s+/g, '');
}

export type MailContent = { subject: string; text: string; html: string };
export type Mailer = { send: (to: string, content: MailContent) => Promise<void> };

export function createMailer(config: EmailConfig, password: string): Mailer {
  // Emulator runs never contact Gmail; nodemailer renders the message locally.
  const transport = isEmulator()
    ? nodemailer.createTransport({ jsonTransport: true })
    : nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: config.senderAddress, pass: password },
    });
  return {
    send: async (to, content) => {
      await transport.sendMail({
        from: { name: config.senderName, address: config.senderAddress },
        to,
        subject: content.subject,
        text: content.text,
        html: content.html,
      });
    },
  };
}

/** Turns SMTP failures into a message an administrator can act on. */
export function mailFailure(error: unknown): HttpsError {
  const code = (error as { code?: unknown })?.code;
  if (code === 'EAUTH') {
    return new HttpsError('failed-precondition',
      'Gmail rejected the sign-in. Check that the sender address matches the Gmail account and that the app password is current.');
  }
  return new HttpsError('unavailable', 'The email could not be sent. Please try again later.');
}
