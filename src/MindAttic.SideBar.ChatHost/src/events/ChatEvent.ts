import type { ChatEvent, ChatEventBody } from "../protocol/chat-events.js";

/**
 * A chat's events in order, each given the next seq as it is appended and handed to `publish`. It holds the events from
 * `firstSeq` on; the ones before are in the chat's transcript. Only the newest {@link ChatEventLog.Keep} stay in memory
 * (bughunt M.ORCH-T5465): every streamed delta was kept for the process's life; firstSeq moves up past the ones let go.
 */
export class ChatEventLog {
  readonly #chatId: string;
  readonly #publish: (event: ChatEvent) => void;
  /** How many events stay in memory; older ones are read from the transcript. */
  static readonly Keep = 5000;

  readonly #events: ChatEvent[] = [];
  #firstSeq: number;

  constructor(chatId: string, publish: (event: ChatEvent) => void, firstSeq = 1) {
    this.#chatId = chatId;
    this.#publish = publish;
    this.#firstSeq = firstSeq;
  }

  /** The seq of the oldest event held in memory; the ones before it are in the transcript. */
  get firstSeq(): number {
    return this.#firstSeq;
  }

  /** The seq the next event gets. */
  get nextSeq(): number {
    return this.firstSeq + this.#events.length;
  }

  append(body: ChatEventBody): ChatEvent {
    const event: ChatEvent = { chatId: this.#chatId, seq: this.nextSeq, at: new Date().toISOString(), ...body };
    this.#events.push(event);
    this.#publish(event);
    if (this.#events.length > ChatEventLog.Keep * 1.2) {
      const drop = this.#events.length - ChatEventLog.Keep;
      this.#events.splice(0, drop);
      this.#firstSeq += drop;
    }
    return event;
  }

  /** The events whose seq is `fromSeq` or later. */
  from(fromSeq: number): ChatEvent[] {
    return this.#events.slice(Math.max(0, fromSeq - this.firstSeq));
  }
}
