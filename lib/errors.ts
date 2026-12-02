/** Errors raised by our server-side API clients, with a kind the UI can explain. */
export type ErrorKind = "auth" | "rate" | "credits" | "busy" | "network" | "config" | "other";

export type Service = "TinyFish" | "Gemini" | "OpenRouter" | "AI";

export class ServiceError extends Error {
  constructor(
    public service: Service,
    public kind: ErrorKind,
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

export function kindFromStatus(status: number): ErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rate";
  if (status === 402) return "credits";
  return "other";
}

/** Turn any error into a short, friendly message. Never shows raw errors. */
export function friendlyError(err: unknown): string {
  if (err instanceof ServiceError) {
    const svc = err.service;
    switch (err.kind) {
      case "auth":
        return `Your ${svc} API key looks wrong. Check it in .env.local and restart the server.`;
      case "rate":
        return "Too many requests, wait a minute and try again.";
      case "credits":
        return svc === "TinyFish"
          ? "Daily free limit reached. Try again after the daily reset or add funds to your TinyFish wallet."
          : svc === "OpenRouter"
            ? "Your OpenRouter credits ran out. Add credits at openrouter.ai or switch to a free model."
            : `Daily free limit reached for ${svc}. Try again later.`;
      case "busy":
        return `${svc} is overloaded right now. Wait a minute and try again.`;
      case "network":
        return `Couldn't reach ${svc}. Check your internet connection.`;
      case "config":
        return err.message;
      default:
        return `Something went wrong talking to ${svc}. Please try again.`;
    }
  }
  return "Something went wrong. Please try again.";
}

/** Fatal errors stop the whole search; others are logged and skipped. */
export function isFatal(err: unknown): boolean {
  return err instanceof ServiceError && ["auth", "credits", "config"].includes(err.kind);
}
