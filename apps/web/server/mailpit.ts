import type { EmailMessage, EmailSender } from '@carebridge/integrations';

/** Local demo delivery. Mailpit captures the mail without relaying it externally. */
export class MailpitEmailSender implements EmailSender {
  readonly #from: string;

  constructor(from: string) {
    this.#from = from;
  }

  async sendEmail(message: EmailMessage): Promise<{ messageId: string }> {
    const response = await fetch('http://127.0.0.1:8025/api/v1/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        From: { Email: this.#from, Name: 'CareBridge' },
        To: [{ Email: message.to }],
        Subject: message.subject,
        Text: message.text,
      }),
    });
    if (!response.ok) throw new Error(`Local mail delivery failed (HTTP ${response.status})`);
    const result: { ID?: unknown } = await response.json();
    if (typeof result.ID !== 'string' || !result.ID) {
      throw new Error('Local mail delivery returned no message ID');
    }
    return { messageId: result.ID };
  }
}
