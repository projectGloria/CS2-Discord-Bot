/** The parts of Discord's HTTP API that the bot uses. See https://discord.com/developers/docs */

const API = 'https://discord.com/api/v10';

export const EPHEMERAL = 1 << 6;
export const COMPONENTS_V2 = 1 << 15;

export interface Text {
  type: 10;
  content: string;
}
/** Text with a picture to its right. */
export interface Section {
  type: 9;
  components: [Text];
  accessory: { type: 11; media: { url: string } };
}
export interface Separator {
  type: 14;
}
export interface Card {
  type: 17;
  accent_color?: number;
  components: (Text | Section | Separator)[];
}

export interface Message {
  content?: string;
  components?: Card[];
  flags?: number;
}

/** What Discord sends for a slash command (type 2), or while someone types one (type 4). Type 1 is a connection test. */
export interface Interaction {
  type: number;
  application_id: string;
  token: string;
  /** In a server, `member` has the user. In a direct message, `user` is here. */
  member?: { user: { id: string } };
  user?: { id: string };
  data?: { name: string; options?: { name: string; value: string; focused?: boolean }[] };
}

export const escapeMarkdown = (text: string) => text.replace(/[\\*_~`|[\]()<>]/g, '\\$&');

const bytes = (hex: string) => new Uint8Array((hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)));

/** Whether Discord sent this. Anyone can send requests to the bot's address, but only Discord can sign them. */
export async function isSigned(request: Request, body: string, publicKey: string): Promise<boolean> {
  const signature = request.headers.get('X-Signature-Ed25519') ?? '';
  const timestamp = request.headers.get('X-Signature-Timestamp') ?? '';
  if (!/^[0-9a-f]{128}$/i.test(signature)) return false;
  const key = await crypto.subtle.importKey('raw', bytes(publicKey), 'Ed25519', false, ['verify']);
  return crypto.subtle.verify('Ed25519', key, bytes(signature), new TextEncoder().encode(timestamp + body));
}

/** Answers a command after the fact. Discord allows this for 15 minutes, without the bot's token. */
export class Reply {
  readonly #url: string;
  readonly #fetch: typeof fetch;

  constructor({ application_id, token }: Interaction, fetchFn: typeof fetch) {
    this.#url = `${API}/webhooks/${application_id}/${token}`;
    this.#fetch = fetchFn;
  }

  /** Fills in the message that says the bot is thinking. */
  edit = (message: Message) => this.#send('PATCH', '/messages/@original', message);
  delete = () => this.#send('DELETE', '/messages/@original');
  followUp = (message: Message) => this.#send('POST', '', message);

  async #send(method: string, path: string, message?: Message): Promise<void> {
    const response = await this.#fetch(this.#url + path, {
      method,
      headers: message && { 'Content-Type': 'application/json' },
      body: message && JSON.stringify(message),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Discord returned HTTP ${response.status} to ${method} ${path}: ${text}`);
  }
}
