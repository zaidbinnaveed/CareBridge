/**
 * SMS and email. Privacy boundary #7: a message goes out only when the
 * matching consent flag is recorded. `ConsentGuardedMessenger` is the only
 * thing application code should call; it refuses (and says why) without consent.
 */
import { idSequence, systemClock, type Clock } from './support.ts';

export interface SmsMessage {
  readonly to: string;
  readonly body: string;
}

export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export interface SmsSender {
  sendSms(message: SmsMessage): Promise<{ messageId: string }>;
}

export interface EmailSender {
  sendEmail(message: EmailMessage): Promise<{ messageId: string }>;
}

export interface RecipientConsent {
  readonly smsConsent: boolean;
  readonly emailConsent: boolean;
}

export type SendResult =
  | { readonly sent: true; readonly messageId: string }
  | { readonly sent: false; readonly reason: 'NO_CONSENT' };

export class ConsentGuardedMessenger {
  readonly #sms: SmsSender;
  readonly #email: EmailSender;

  constructor(sms: SmsSender, email: EmailSender) {
    this.#sms = sms;
    this.#email = email;
  }

  async sms(message: SmsMessage, consent: RecipientConsent): Promise<SendResult> {
    if (!consent.smsConsent) return { sent: false, reason: 'NO_CONSENT' };
    return { sent: true, ...(await this.#sms.sendSms(message)) };
  }

  async email(message: EmailMessage, consent: RecipientConsent): Promise<SendResult> {
    if (!consent.emailConsent) return { sent: false, reason: 'NO_CONSENT' };
    return { sent: true, ...(await this.#email.sendEmail(message)) };
  }
}

/** Records messages instead of sending them (Mailpit catches real SMTP locally later). */
export class FakeMessaging implements SmsSender, EmailSender {
  readonly smsOutbox: (SmsMessage & { messageId: string; sentAt: Date })[] = [];
  readonly emailOutbox: (EmailMessage & { messageId: string; sentAt: Date })[] = [];
  readonly #nextId = idSequence('fake-msg');
  readonly #clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.#clock = clock;
  }

  async sendSms(message: SmsMessage) {
    const messageId = this.#nextId();
    this.smsOutbox.push({ to: message.to, body: message.body, messageId, sentAt: this.#clock() });
    return { messageId };
  }

  async sendEmail(message: EmailMessage) {
    const messageId = this.#nextId();
    this.emailOutbox.push({
      to: message.to,
      subject: message.subject,
      text: message.text,
      messageId,
      sentAt: this.#clock(),
    });
    return { messageId };
  }
}
