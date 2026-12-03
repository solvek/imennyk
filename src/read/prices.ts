// Prices of the Anthropic models a batch may read with, in dollars per million tokens of the
// standard (not batch) rate, as published on 2026-12-03. The Message Batches API takes half of
// every rate, the cache included. A model that is not here gets tokens without a cost.

export interface ModelPrice {
  readonly input: number;
  readonly output: number;
  /** Reading the cache. Writing it costs 1.25 × input for five minutes, 2 × input for an hour. */
  readonly cacheRead: number;
}

export const PRICES: Readonly<Record<string, ModelPrice>> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
};

/** The share of the standard rate a batch pays. */
export const BATCH_RATE = 0.5;

export interface TokenUsage {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite5m: number;
  readonly cacheWrite1h: number;
}

export const NO_USAGE: TokenUsage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite5m: 0,
  cacheWrite1h: 0,
};

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite5m: a.cacheWrite5m + b.cacheWrite5m,
    cacheWrite1h: a.cacheWrite1h + b.cacheWrite1h,
  };
}

/** What `usage` costs at batch prices, in dollars; undefined for a model without a price. */
export function batchCost(model: string, usage: TokenUsage): number | undefined {
  const price = PRICES[model];
  if (price === undefined) return undefined;
  const dollars =
    usage.input * price.input +
    usage.output * price.output +
    usage.cacheRead * price.cacheRead +
    usage.cacheWrite5m * price.input * 1.25 +
    usage.cacheWrite1h * price.input * 2;
  return (dollars * BATCH_RATE) / 1_000_000;
}
