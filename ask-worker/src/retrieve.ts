// Picks the portfolio notes most likely to answer a question, so Claude only
// reads a few entries instead of the whole knowledge base. Uses the same
// tokenizer as the browser chat, so both sides agree on what words match.
import { tokenize } from "../../assets/chat/chat.js";
import type { KbEntry } from "./types";

export interface Ranker {
  (question: string, limit?: number): KbEntry[];
}

export function createRanker(entries: KbEntry[]): Ranker {
  const docs = entries.map((entry) => {
    const tokens: string[] = tokenize([entry.topic, ...entry.questions, ...entry.tags, entry.answer].join(" "));
    const counts = new Map<string, number>();
    for (const word of tokens) counts.set(word, (counts.get(word) || 0) + 1);
    return { entry, counts, length: tokens.length || 1 };
  });
  const frequencies = new Map<string, number>();
  for (const doc of docs) for (const word of doc.counts.keys()) frequencies.set(word, (frequencies.get(word) || 0) + 1);
  const average = docs.reduce((sum, doc) => sum + doc.length, 0) / (docs.length || 1);

  return (question, limit = 8) => {
    const words: string[] = [...new Set<string>(tokenize(question))];
    if (!words.length) return [];
    return docs
      .map((doc, index) => {
        let score = 0;
        for (const word of words) {
          const count = doc.counts.get(word) || 0;
          if (!count) continue;
          const df = frequencies.get(word) || 0;
          const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
          score += idf * count * 2.2 / (count + 1.2 * (0.25 + 0.75 * doc.length / average));
        }
        return { entry: doc.entry, index, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, limit)
      .map((item) => item.entry);
  };
}
