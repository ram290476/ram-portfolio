export interface KvStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface Env {
  ANTHROPIC_API_KEY?: string;
  RATE?: KvStore;
  CORS_ORIGINS?: string;
  SITE_ORIGIN?: string;
  MODEL?: string;
  RATE_LIMIT_MAX?: string;
  RATE_LIMIT_WINDOW_SECONDS?: string;
  DAILY_LIMIT?: string;
}

export interface KbEntry {
  id: string;
  topic: string;
  answer: string;
  link: string;
  questions: string[];
  tags: string[];
  source?: string;
}

export interface Turn {
  question: string;
  answer: string;
}
