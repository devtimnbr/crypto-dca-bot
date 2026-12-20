export interface Command {
  readonly description: string;
  /** Returns the reply as Telegram-compatible HTML. */
  readonly run: () => Promise<string>;
}

export type Commands = Readonly<Record<string, Command>>;

/** Outbound channel for bot events plus optional interactive commands. */
export interface Notifier {
  start(commands: Commands): Promise<void>;
  /** Sends an HTML message. Must never throw — delivery problems are logged. */
  notify(html: string): Promise<void>;
  stop(): void;
}

/** Used when no notification channel is configured. */
export class NoopNotifier implements Notifier {
  start(): Promise<void> {
    return Promise.resolve();
  }

  notify(): Promise<void> {
    return Promise.resolve();
  }

  stop(): void {
    // nothing to stop
  }
}
