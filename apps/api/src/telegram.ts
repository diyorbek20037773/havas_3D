import { formatTelegramMessages } from './format.js';
import type { Order } from './order.js';

export interface TelegramSender {
  send(order: Order): Promise<void>;
}

/** Real Bot API sender. Errors never include the token or chat id. */
export class BotApiSender implements TelegramSender {
  constructor(
    private readonly token: string | undefined,
    private readonly chatId: string | undefined,
    private readonly timeoutMs = 5000,
  ) {}

  async send(order: Order): Promise<void> {
    if (!this.token || !this.chatId) throw new Error('telegram not configured');
    for (const text of formatTelegramMessages(order)) await this.sendOne(text);
  }

  private async sendOne(text: string): Promise<void> {
    let res: Response;
    try {
      res = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: this.chatId,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      // fetch errors may embed the URL; keep only the error name.
      throw new Error(`telegram request failed: ${e instanceof Error ? e.name : 'error'}`, {
        cause: e,
      });
    }
    if (!res.ok) throw new Error(`telegram http ${res.status}`);
  }
}
