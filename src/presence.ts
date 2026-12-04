const GATEWAY = 'wss://gateway.discord.gg/?v=10&encoding=json';
/** Shown under the bot's name in the member list. */
const STATUS = 'cs2stats.online';
const PRESENCE = {
  status: 'online',
  since: null,
  afk: false,
  // Type 4 is a custom status.
  activities: [{ type: 4, name: 'Custom Status', state: STATUS }],
};

const SECOND = 1000;
/** Discord wants a sign of life about every 41 seconds. */
const HEARTBEAT = 30 * SECOND;
/** Discord resets the token of a bot that logs in over 1000 times a day. This allows 720. */
const LOGIN_GAP = 120 * SECOND;
/** After an error that trying again will not fix, such as a wrong token. */
const LONG_GAP = 60 * 60 * SECOND;
const FATAL_CODES = [4004, 4010, 4011, 4012, 4013, 4014];

/** The parts of a Durable Object's storage that this uses. */
export interface PresenceState {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(key: string, value: number): Promise<void>;
    getAlarm(): Promise<number | null>;
    setAlarm(time: number): Promise<void>;
  };
}

/** Finds the one Durable Object that keeps the bot online. */
export interface PresenceNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(url: string): Promise<Response> };
}

/**
 * Stays connected to Discord, only so that the bot looks online and has a status. Commands do not use this.
 * Cloudflare may remove it from memory at any time. The next alarm then connects again.
 */
export class Presence {
  readonly #storage: PresenceState['storage'];
  readonly #token: string;
  readonly #open: (url: string) => WebSocket;
  #socket?: WebSocket;
  /** Whether Discord answered since the last heartbeat. */
  #alive = false;
  #sequence: number | null = null;

  constructor(state: PresenceState, env: { DISCORD_TOKEN: string }, open?: unknown) {
    this.#storage = state.storage;
    this.#token = env.DISCORD_TOKEN;
    this.#open = typeof open === 'function' ? (open as (url: string) => WebSocket) : (url) => new WebSocket(url);
  }

  /** Starts the alarms if they are not running. */
  async fetch(): Promise<Response> {
    if ((await this.#storage.getAlarm()) === null) await this.#storage.setAlarm(Date.now());
    return new Response(this.#socket && this.#alive ? 'online' : 'offline');
  }

  async alarm(): Promise<void> {
    // First, so that an error below does not end the alarms.
    await this.#storage.setAlarm(Date.now() + HEARTBEAT);
    if (this.#socket && this.#alive) {
      this.#alive = false;
      this.#send(1, this.#sequence);
      // Discord may show the bot as offline once an earlier, broken connection times out.
      this.#send(3, PRESENCE);
      return;
    }
    this.#drop();
    await this.#connect();
  }

  async #connect(): Promise<void> {
    const now = Date.now();
    if (now < ((await this.#storage.get<number>('nextLogin')) ?? 0)) return;
    await this.#storage.put('nextLogin', now + LOGIN_GAP);

    const socket = this.#open(GATEWAY);
    this.#socket = socket;
    this.#sequence = null;
    socket.addEventListener('message', ({ data }) => {
      if (socket === this.#socket) this.#receive(JSON.parse(String(data)));
    });
    socket.addEventListener('error', () => console.warn('The connection to Discord failed.'));
    socket.addEventListener('close', async ({ code, reason }) => {
      console.warn(`Discord closed the connection: ${code} ${reason}`);
      if (socket === this.#socket) this.#socket = undefined;
      if (FATAL_CODES.includes(code)) await this.#storage.put('nextLogin', Date.now() + LONG_GAP);
    });
  }

  #receive(message: { op: number; s?: number | null; t?: string | null }): void {
    this.#sequence = message.s ?? this.#sequence;
    switch (message.op) {
      case 0:
        if (message.t === 'READY') console.log('The bot is online.');
        break;
      case 1: // Discord asks for a heartbeat now.
        this.#send(1, this.#sequence);
        break;
      case 7: // Discord asks to connect again.
      case 9: // Discord ended the session.
        this.#drop();
        break;
      case 10: // Hello. Log in, without asking for any events.
        this.#alive = true;
        this.#send(2, {
          token: this.#token,
          intents: 0,
          properties: { os: 'linux', browser: 'cs2-discord-bot', device: 'cs2-discord-bot' },
          presence: PRESENCE,
        });
        break;
      case 11: // Discord got the heartbeat.
        this.#alive = true;
    }
  }

  #send(op: number, d: unknown): void {
    this.#socket?.send(JSON.stringify({ op, d }));
  }

  /** The next alarm connects again. */
  #drop(): void {
    const socket = this.#socket;
    this.#socket = undefined;
    this.#alive = false;
    try {
      socket?.close(1000);
    } catch {
      // It was closed already.
    }
  }
}
