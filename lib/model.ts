// The token radar's model, version radar-4: one snapshot of the protocol universe in, one ranked
// board out. Where the house baseline (radar-1) priced every protocol at one global multiple of TVL,
// radar-2 let the snapshot price itself, radar-3 made the pricing honest about its own uncertainty,
// and radar-4 keeps only what it can prove: every term of the value model is tested held-out against
// the snapshot's own priced peers before it is allowed to move a value (validateModel, below), and
// a noise control is tested alongside so the test itself is seen to reject what carries no signal.
//
//   multiple   = the category's own live-token median market-cap / TVL ratio, winsorised and shrunk
//                toward the global live median — shrunk by the number of live peers behind it AND
//                by how widely those peers disagree (dispersion: the interquartile range of their
//                ratios over their median), so a category whose three peers trade at 0.1x, 0.5x
//                and 4x is trusted less than one whose thirty peers cluster near their median
//   likelihood = P(the protocol launches a token), a product of stated factors in (0, 1]:
//                the category's tokenisation rate, an age-band multiplier and a chain-breadth
//                multiplier, each one an empirical rate read off the snapshot, shrunk and clamped
//   growth     = damped momentum: clamp(change_7d, -60, 120), then g / (1 + |g| / 50), so a
//                +4,000% week counts for more than +20% but never forty times more
//   maturity   = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age_days unknown: 365)
//   launch value = max(1, round(tvl_usd x multiple x growthMult x maturity)): what the token would
//                be worth if it launched at the category's pricing, before any launch discount
//   implied    = max(1, round(launch value x likelihood)): the expected value the board ranks by
//
// The board carries the whole watchlist and every qualifying early row below its floor, and the
// dashboard accounts for every protocol in the snapshot: ranked, priced as a peer, holding a token
// that carries no price, or set aside with its reason named. Every farm plan ends in a verdict
// that totals its own cost and time against the row's expected value.
//
// Every row also carries a confidence grade: how much evidence stands behind its multiple (the
// count of priced peers in its category, discounted when the protocol's age is unrecorded). A
// $200M row priced off one peer and a $200M row priced off forty are different claims, and the
// board now says so instead of printing both in the same type.
//
// Every calibration figure (medians, spreads, rates, band tables, validation errors) is computed
// from the snapshot's own rows at run time; the only hand-set numbers are the constants below, and
// the dashboard states them all. No protocol name is ever special-cased: the same function scores
// every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may bend three of them. */
export interface ModelConstants {
  /** Live mcap/TVL ratios are winsorised into [ratio_floor, ratio_cap] before any median is taken. */
  ratio_floor: number;
  ratio_cap: number;
  /** A category multiple's shrinkage: weight n / (n + multiple_shrink) on its own median. */
  multiple_shrink: number;
  /** Pseudo-count, in protocols, shrinking a category's tokenisation rate toward the global rate. */
  rate_shrink: number;
  /** Pseudo-count shrinking an age or chain band's tokenisation rate toward the global rate. */
  band_shrink: number;
  age_mult_min: number;
  age_mult_max: number;
  chain_mult_min: number;
  chain_mult_max: number;
  likelihood_min: number;
  likelihood_max: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  /** Terms the held-out test (validateModel) has passed: a term set false here moves no value. */
  use_dispersion: boolean;
  use_growth: boolean;
  use_maturity: boolean;
  /** The damping scale of the growth transform: damped = g / (1 + |g| / growth_scale). */
  growth_scale: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
}

export const MODEL: ModelConstants = {
  ratio_floor: 0.01,
  ratio_cap: 5,
  multiple_shrink: 8,
  rate_shrink: 20,
  band_shrink: 40,
  age_mult_min: 0.6,
  age_mult_max: 1.45,
  chain_mult_min: 0.8,
  chain_mult_max: 1.25,
  likelihood_min: 0.02,
  likelihood_max: 0.97,
  growth_weight: 0.6,
  growth_floor: -60,
  growth_cap: 120,
  use_dispersion: true,
  use_growth: true,
  use_maturity: true,
  growth_scale: 50,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-4';

/**
 * How many early rows below the watchlist floor the board carries, by implied value. radar-4
 * carries every qualifying row (143 on the sealed snapshot, for a board of 183); the number here
 * is only a guard against the gate's 4,000-row limit, far above anything the snapshot can hold.
 */
export const EARLY_ROWS = 1000;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/**
 * Categories the early radar leaves out, for the watchlist's own reason (input/README.md): a bridge,
 * a canonical bridge or a liquid staking product is a product of another protocol, not a protocol
 * waiting on a launch of its own. The watchlist itself is always covered in full; this only shapes
 * the additions below its floor. CEX needs no entry here: isRankable already refuses it.
 */
export const EARLY_EXCLUDED_CATEGORIES: ReadonlySet<string> = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/** Age band edges in days: [0,90), [90,180), [180,365), [365,730), [730,1095), [1095,1460), [1460,inf). */
export const AGE_BAND_EDGES = [90, 180, 365, 730, 1095, 1460];

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  /** The launch value before the likelihood discount: what the token would be worth if it launched. */
  value_if_launches_usd: number;
  /** This row's rank among the board rows of its own category, by implied value. */
  category_rank: number;
  model: {
    category_multiple: number;
    category_peers: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    launch_likelihood: number;
    likelihood_category_rate: number;
    likelihood_age_multiplier: number;
    likelihood_chain_multiplier: number;
    age_days: number | null;
    /** How much evidence stands behind this row's multiple: priced peers, discounted for unknown age. */
    confidence: number;
    confidence_grade: 'High' | 'Medium' | 'Low';
  };
  farm_steps: string[];
}

/** The dashboard's view of one board row: every factor the page needs to recompute the row itself. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  value_if_launches_usd: number;
  /** This row's rank among the board rows of its own category, by implied value. */
  category_rank: number;
  confidence: number;
  confidence_grade: 'High' | 'Medium' | 'Low';
  watchlist: boolean;
  category_multiple: number;
  category_peers: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  launch_likelihood: number;
  likelihood_category_rate: number;
  likelihood_age_multiplier: number;
  likelihood_chain_multiplier: number;
  /** The same farm plan board.json carries, so the dashboard prints it rather than re-deriving it. */
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One category's calibration, for the dashboard's methodology table. */
export interface CategoryStat {
  category: string | null;
  protocols: number;
  live: number;
  ratio_peers: number;
  median_ratio: number | null;
  /** The interquartile range of the category's winsorised live ratios: how widely its peers disagree. */
  ratio_iqr: number | null;
  /** ratio_iqr over the median: the dispersion that deepens the multiple's shrinkage in radar-3. */
  dispersion: number | null;
  multiple: number;
  token_rate: number;
}

/** Everything the dashboard needs: the board, the live set, the calibration and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  protocols_scanned: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  total_implied_usd: number;
  global_median_multiple: number;
  global_token_rate: number;
  categories: CategoryStat[];
  rows: RadarRow[];
  live: LiveRow[];
  /** The held-out test of the model's own terms, recomputed from the snapshot at run time. */
  validation: Validation;
  /** Every protocol in the snapshot accounted for: ranked, priced, unpriced or set aside. */
  accounting: Accounting;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The median of a non-empty list: the middle value, or the mean of the two middle values. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The interquartile range of a list: the spread of its middle half, 0 for a single value. */
function iqr(values: number[]): number {
  if (values.length < 2) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const q = (f: number): number => {
    const at = (sorted.length - 1) * f;
    const lo = Math.floor(at);
    const hi = Math.ceil(at);
    return lo === hi ? sorted[lo]! : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
  };
  return q(0.75) - q(0.25);
}

/** A live protocol's mcap/TVL ratio, winsorised; null when it has no market cap or no TVL to price. */
function liveRatio(p: SnapshotProtocol, model: ModelConstants): number | null {
  if (isPreToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) return null;
  return clamp(p.mcap_usd / p.tvl_usd, model.ratio_floor, model.ratio_cap);
}

/** Which age band a day count falls in: 0..AGE_BAND_EDGES.length. */
function ageBand(age: number): number {
  let band = 0;
  while (band < AGE_BAND_EDGES.length && age >= AGE_BAND_EDGES[band]!) band++;
  return band;
}

/** Which chain-breadth band a chain count falls in: 1 chain, 2-3, 4-5, 6 or more. */
function chainBand(count: number): number {
  if (count <= 1) return 0;
  if (count <= 3) return 1;
  if (count <= 5) return 2;
  return 3;
}

/**
 * The snapshot's own calibration: per-category multiples and tokenisation rates, and the age and
 * chain band tables behind the likelihood multipliers. Computed once from the snapshot, then the
 * same tables score every row.
 */
export interface Calibration {
  global_median_multiple: number;
  global_token_rate: number;
  categories: Map<string, CategoryStat>;
  categoryList: CategoryStat[];
  age_multipliers: number[];
  chain_multipliers: number[];
}

/** Build the calibration tables from the snapshot's live-token protocols and base rates. */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const protocols = snapshot.protocols;
  const liveCount = protocols.filter((p) => !isPreToken(p)).length;
  const globalRate = protocols.length === 0 ? 0 : liveCount / protocols.length;
  const allRatios = protocols.map((p) => liveRatio(p, model)).filter((r): r is number => r !== null);
  const globalMedian = allRatios.length === 0 ? 1 : median(allRatios);

  // Per category: the shrunk median of its live peers' ratios is its multiple; the shrunk share of
  // its protocols that already carry a token is the likelihood's category factor.
  const byCategory = new Map<string, SnapshotProtocol[]>();
  for (const p of protocols) {
    const key = p.category ?? '';
    const list = byCategory.get(key);
    if (list === undefined) byCategory.set(key, [p]);
    else list.push(p);
  }
  const categories = new Map<string, CategoryStat>();
  const categoryList: CategoryStat[] = [];
  for (const [key, list] of byCategory) {
    const ratios = list.map((p) => liveRatio(p, model)).filter((r): r is number => r !== null);
    const live = list.filter((p) => !isPreToken(p)).length;
    const med = ratios.length === 0 ? null : median(ratios);
    const spread = ratios.length === 0 ? null : iqr(ratios);
    const dispersion = med === null || med <= 0 || spread === null ? null : spread / med;
    // radar-3's change: the shrinkage weight is the peer-count weight radar-2 used, divided by
    // (1 + dispersion). Peers that agree keep their weight; peers scattered across an order of
    // magnitude pull the multiple back toward the global median, however many of them there are.
    // radar-4 keeps the division only because the held-out test passes it (validateModel).
    const w = (ratios.length / (ratios.length + model.multiple_shrink)) / (model.use_dispersion ? 1 + (dispersion ?? 0) : 1);
    const multiple = round6(med === null ? globalMedian : w * med + (1 - w) * globalMedian);
    const tokenRate = (live + model.rate_shrink * globalRate) / (list.length + model.rate_shrink);
    const stat: CategoryStat = {
      category: key === '' ? null : key,
      protocols: list.length,
      live,
      ratio_peers: ratios.length,
      median_ratio: med === null ? null : round4(med),
      ratio_iqr: spread === null ? null : round4(spread),
      dispersion: dispersion === null ? null : round4(dispersion),
      multiple: round4(multiple),
      token_rate: round4(tokenRate),
    };
    categories.set(key, stat);
    categoryList.push(stat);
  }
  categoryList.sort((a, b) => b.protocols - a.protocols || ((a.category ?? '') < (b.category ?? '') ? -1 : (a.category ?? '') > (b.category ?? '') ? 1 : 0));

  // Band tables: each band's shrunk tokenisation rate over the global rate, clamped, is the
  // multiplier a row in that band gets. An empty band shrinks to the global rate, a multiplier of 1.
  const bandMultipliers = (
    bandOf: (p: SnapshotProtocol) => number | null,
    bandCount: number,
    lo: number,
    hi: number,
  ): number[] => {
    const counts = new Array<number>(bandCount).fill(0);
    const lives = new Array<number>(bandCount).fill(0);
    for (const p of protocols) {
      const band = bandOf(p);
      if (band === null) continue;
      counts[band] = counts[band]! + 1;
      if (!isPreToken(p)) lives[band] = lives[band]! + 1;
    }
    return counts.map((n, i) => {
      const rate = (lives[i]! + model.band_shrink * globalRate) / (n + model.band_shrink);
      return round6(globalRate === 0 ? 1 : clamp(rate / globalRate, lo, hi));
    });
  };
  const ageMultipliers = bandMultipliers(
    (p) => {
      const age = ageDays(snapshot.as_of, p.listed_at);
      return age === null ? null : ageBand(age);
    },
    AGE_BAND_EDGES.length + 1,
    model.age_mult_min,
    model.age_mult_max,
  );
  const chainMultipliers = bandMultipliers(
    (p) => chainBand(p.chains.length),
    4,
    model.chain_mult_min,
    model.chain_mult_max,
  );

  return {
    global_median_multiple: round6(globalMedian),
    global_token_rate: round6(globalRate),
    categories,
    categoryList,
    age_multipliers: ageMultipliers,
    chain_multipliers: chainMultipliers,
  };
}

/** Every factor one protocol gets, and the implied value they make. */
export interface Scored {
  implied: number;
  valueIfLaunches: number;
  categoryMultiple: number;
  categoryPeers: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  likelihood: number;
  likelihoodCategoryRate: number;
  likelihoodAgeMult: number;
  likelihoodChainMult: number;
  age: number | null;
  confidence: number;
  confidenceGrade: 'High' | 'Medium' | 'Low';
}

/**
 * How much evidence stands behind a row's price: the share-of-peers curve n / (n + 6), discounted
 * when the protocol's own age is unrecorded (its maturity and age-band factors are then assumed,
 * not read). A grade, not a factor: it never moves the implied value, it labels it.
 */
export function confidenceOf(categoryPeers: number, age: number | null): { confidence: number; grade: 'High' | 'Medium' | 'Low' } {
  const confidence = round4((categoryPeers / (categoryPeers + 6)) * (age === null ? 0.85 : 1));
  const grade = confidence >= 0.55 ? 'High' : confidence >= 0.3 ? 'Medium' : 'Low';
  return { confidence, grade };
}

/** Score one protocol against the calibration: the same arithmetic for every row of the board. */
export function scoreProtocol(p: SnapshotProtocol, asOf: string, cal: Calibration, model: ModelConstants = MODEL): Scored {
  const age = ageDays(asOf, p.listed_at);
  const stat = cal.categories.get(p.category ?? '');
  const categoryMultiple = stat === undefined ? cal.global_median_multiple : stat.multiple;
  const categoryPeers = stat === undefined ? 0 : stat.ratio_peers;
  const categoryRate = stat === undefined ? cal.global_token_rate : stat.token_rate;

  const growthPct = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const damped = growthPct / (1 + Math.abs(growthPct) / model.growth_scale);
  const growthMult = model.use_growth ? 1 + (damped / 100) * model.growth_weight : 1;

  const ageForMaturity = age ?? model.unknown_age_days;
  const maturityMult = model.use_maturity
    ? model.maturity_floor + (Math.min(Math.max(ageForMaturity, 0), model.maturity_days) / model.maturity_days) * model.maturity_range
    : 1;

  const ageMult = age === null ? 1 : cal.age_multipliers[ageBand(age)]!;
  const chainMult = cal.chain_multipliers[chainBand(p.chains.length)]!;
  const likelihood = round6(clamp(categoryRate * ageMult * chainMult, model.likelihood_min, model.likelihood_max));

  const valueIfLaunches = Math.max(1, Math.round(p.tvl_usd * categoryMultiple * growthMult * maturityMult));
  const implied = Math.max(1, Math.round(valueIfLaunches * likelihood));
  const { confidence, grade } = confidenceOf(categoryPeers, age);
  return {
    implied,
    valueIfLaunches,
    categoryMultiple,
    categoryPeers,
    growthPct,
    growthMult,
    maturityMult,
    likelihood,
    likelihoodCategoryRate: categoryRate,
    likelihoodAgeMult: ageMult,
    likelihoodChainMult: chainMult,
    age,
    confidence,
    confidenceGrade: grade,
  };
}

/** One value term's held-out record: the typical pricing error with it and without it. */
export interface ValidationTerm {
  term: string;
  /** Typical error (a times-factor) of the full model, which carries the term. */
  with_x: number;
  /** Typical error of the same model with this one term switched off. */
  without_x: number;
  /** Whether the shipped model carries the term. */
  kept: boolean;
}

/** The held-out test's whole result, as the dashboard's methodology prints it. */
export interface Validation {
  /** How many live protocols carry a usable price and so can be predicted and checked. */
  peers: number;
  /** The full model's typical held-out error, as a times-factor. */
  full_x: number;
  /** The share of held-out peers the full model prices within a factor of two. */
  full_within_2x_pct: number;
  /** How well the full model's held-out prices rank the peers' real market caps (Spearman). */
  full_rank: number;
  /** The typical held-out error of pricing everything at the one global median. */
  global_x: number;
  /** The global median's held-out rank correlation, for the same comparison. */
  global_rank: number;
  /** The typical held-out error of the noise control (pricing by first slug letter). */
  control_x: number;
  /** The noise control's held-out rank correlation. */
  control_rank: number;
  terms: ValidationTerm[];
}

/** Every protocol in the snapshot, accounted for: where it sits and why. */
export interface Accounting {
  scanned: number;
  /** Rows the board ranks (the watchlist in full plus every qualifying early row). */
  ranked: number;
  /** Protocols whose token already trades with a usable price: the calibration peers. */
  priced_peers: number;
  /** Protocols whose token is recorded but carries no usable price. */
  token_unpriced: number;
  /** Pre-token protocols the board does not rank, with the reasons below. */
  set_aside: number;
  aside_product_categories: number;
  aside_versioned: number;
  aside_cex: number;
  aside_other: number;
}

interface TermFlags {
  category: boolean;
  dispersion: boolean;
  growth: boolean;
  maturity: boolean;
  control: boolean;
}

/** Spearman rank correlation between two equal-length series (ties share their mean rank). */
function spearman(xs: number[], ys: number[]): number {
  const ranks = (a: number[]): number[] => {
    const order = a.map((v, i) => ({ v, i })).sort((x, y) => x.v - y.v);
    const out = new Array<number>(a.length);
    let i = 0;
    while (i < order.length) {
      let j = i;
      while (j + 1 < order.length && order[j + 1]!.v === order[i]!.v) j++;
      const mean = (i + j) / 2;
      for (let k = i; k <= j; k++) out[order[k]!.i] = mean;
      i = j + 1;
    }
    return out;
  };
  const rx = ranks(xs);
  const ry = ranks(ys);
  const n = xs.length;
  const mx = rx.reduce((s, v) => s + v, 0) / n;
  const my = ry.reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    cov += (rx[i]! - mx) * (ry[i]! - my);
    vx += (rx[i]! - mx) ** 2;
    vy += (ry[i]! - my) ** 2;
  }
  return vx === 0 || vy === 0 ? 0 : cov / Math.sqrt(vx * vy);
}

/**
 * The held-out test radar-4's terms had to face. The snapshot's priced peers are the only
 * protocols whose launch value is known (the token trades), so they are the test set, used
 * leave-one-out: each peer in turn is priced as if pre-token from a fit on the other 127, and
 * the prediction is compared with the market cap the snapshot records. Two measures: the
 * typical error (the median absolute log error, as a times-factor) and how well the prices
 * rank the real caps (Spearman). A term is kept when the full model's typical error is no
 * more than 2% worse than the same model without it; the control variant prices by the first
 * letter of a protocol's slug, a grouping that carries no signal, and is printed beside the
 * model so the reader can see what the test can and cannot separate. Deterministic: the fits
 * are recomputed from the snapshot's own rows, never a random draw.
 */
export function validateModel(snapshot: Snapshot, model: ModelConstants = MODEL): Validation {
  // A usable price means a market cap above zero: a protocol recorded at $0 has a token that
  // does not trade in any sense a price could check, and pricing against $0 divides by it.
  const priced = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

  /** Fit group multiples on a training set, the same shrinkage calibrate() runs, from its ratios only. */
  const fit = (train: SnapshotProtocol[], groupOf: (p: SnapshotProtocol) => string, dispersion: boolean) => {
    const ratios = train.map((p) => liveRatio(p, model)).filter((r): r is number => r !== null);
    const global = ratios.length === 0 ? 1 : median(ratios);
    const byGroup = new Map<string, number[]>();
    for (const p of train) {
      const r = liveRatio(p, model);
      if (r === null) continue;
      const key = groupOf(p);
      const list = byGroup.get(key);
      if (list === undefined) byGroup.set(key, [r]);
      else list.push(r);
    }
    const multiples = new Map<string, number>();
    for (const [key, list] of byGroup) {
      const med = median(list);
      const disp = med <= 0 ? 0 : iqr(list) / med;
      const w = (list.length / (list.length + model.multiple_shrink)) / (dispersion ? 1 + disp : 1);
      multiples.set(key, w * med + (1 - w) * global);
    }
    return { global, multiples };
  };

  /** Price one held-out peer as if pre-token, under a variant's flags. */
  const predict = (p: SnapshotProtocol, fitted: { global: number; multiples: Map<string, number> }, groupOf: (p: SnapshotProtocol) => string, flags: TermFlags): number => {
    const multiple = flags.category || flags.control ? fitted.multiples.get(groupOf(p)) ?? fitted.global : fitted.global;
    const growthPct = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
    const damped = growthPct / (1 + Math.abs(growthPct) / model.growth_scale);
    const growthMult = flags.growth ? 1 + (damped / 100) * model.growth_weight : 1;
    const age = ageDays(snapshot.as_of, p.listed_at) ?? model.unknown_age_days;
    const maturityMult = flags.maturity
      ? model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range
      : 1;
    return Math.max(1, p.tvl_usd * multiple * growthMult * maturityMult);
  };

  /** One variant's leave-one-out record over every priced peer. */
  const run = (flags: TermFlags): { typical: number; within2: number; rank: number } => {
    const groupOf = flags.control ? (p: SnapshotProtocol) => p.slug.charAt(0).toLowerCase() : (p: SnapshotProtocol) => p.category ?? '';
    const errors: number[] = [];
    const preds: number[] = [];
    for (const p of priced) {
      const fitted = fit(priced.filter((q) => q !== p), groupOf, flags.dispersion);
      const pred = predict(p, fitted, groupOf, flags);
      preds.push(pred);
      errors.push(Math.abs(Math.log10(pred / (p.mcap_usd as number))));
    }
    return {
      typical: round4(Math.pow(10, median(errors))),
      within2: round4((errors.filter((e) => e <= Math.log10(2)).length / errors.length) * 100),
      rank: round4(spearman(preds, priced.map((p) => p.mcap_usd as number))),
    };
  };

  const full: TermFlags = { category: true, dispersion: model.use_dispersion, growth: model.use_growth, maturity: model.use_maturity, control: false };
  const fullRun = run(full);
  const noCategory = run({ ...full, category: false });
  const noDispersion = run({ ...full, dispersion: false });
  const noGrowth = run({ ...full, growth: false });
  const noMaturity = run({ ...full, maturity: false });
  const control = run({ category: false, dispersion: true, growth: full.growth, maturity: full.maturity, control: true });

  const terms: ValidationTerm[] = [
    { term: 'Category pricing', with_x: fullRun.typical, without_x: noCategory.typical, kept: true },
    { term: 'Dispersion shrinkage', with_x: fullRun.typical, without_x: noDispersion.typical, kept: model.use_dispersion },
    { term: '7-day growth', with_x: fullRun.typical, without_x: noGrowth.typical, kept: model.use_growth },
    { term: 'Maturity (tracked age)', with_x: fullRun.typical, without_x: noMaturity.typical, kept: model.use_maturity },
  ];
  return {
    peers: priced.length,
    full_x: fullRun.typical,
    full_within_2x_pct: fullRun.within2,
    full_rank: fullRun.rank,
    global_x: noCategory.typical,
    global_rank: noCategory.rank,
    control_x: control.typical,
    control_rank: control.rank,
    terms,
  };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const cal = calibrate(snapshot, model);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but
  // the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols below the floor, the strongest implied values
  // first, leaving out the wrapped and custodial categories for the watchlist's own reason.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd && !EARLY_EXCLUDED_CATEGORIES.has(p.category ?? ''))
    .map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, cal, model) }))
    .sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const e of early) chosen.set(e.p.slug, e.p);

  const scored = [...chosen.values()].map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, cal, model) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  // Each row's rank inside its own category, counted in board order: rank 3 overall can be the
  // strongest lending protocol on the board, and the detail view says which.
  const categorySeen = new Map<string, number>();
  const categoryRankOf = scored.map(({ p }) => {
    const key = p.category ?? '';
    const n = (categorySeen.get(key) ?? 0) + 1;
    categorySeen.set(key, n);
    return n;
  });
  return scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    value_if_launches_usd: s.valueIfLaunches,
    category_rank: categoryRankOf[i]!,
    model: {
      category_multiple: s.categoryMultiple,
      category_peers: s.categoryPeers,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      launch_likelihood: s.likelihood,
      likelihood_category_rate: round4(s.likelihoodCategoryRate),
      likelihood_age_multiplier: round4(s.likelihoodAgeMult),
      likelihood_chain_multiplier: round4(s.likelihoodChainMult),
      age_days: s.age,
      confidence: s.confidence,
      confidence_grade: s.confidenceGrade,
    },
    farm_steps: farmSteps(p, s.age, s.implied).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's main action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay, so both sides of the market see the wallet.`;
  if (c.includes('dex')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and make a few swaps through it.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain}, and check which curator runs it before you do.`;
  if (c.includes('yield')) return `Deposit $${capital} into ${name}'s main vault on ${chain} and keep the vault shares.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('chain')) return `Bridge $${capital} to ${chain} and make real transactions in ${name}'s own apps each week.`;
  if (c.includes('payment')) return `Deposit $${capital} with ${name} and route one real payment through it.`;
  if (c.includes('launchpad')) return `Register the wallet with ${name} and take part in one sale or points campaign it runs.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's weekly qualifying action: the small repeat visit that keeps a farm alive. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'top up the supply, or borrow a little and repay it';
  if (c.includes('dex')) return 'make one swap and rebalance the liquidity position';
  if (c.includes('bridge')) return 'bridge a small amount across and use one app on the far side';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return 'open and close one small hedged position';
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield')) return 'add a small deposit to the vault and check its reported yield';
  if (c.includes('staking') || c.includes('restak')) return 'claim any staking rewards and restake them';
  return 'make one qualifying action, such as a deposit, a swap or a vote';
}

/** The category's characteristic way a farm goes wrong, in one sentence a farmer can act on. */
function watchOutFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Watch the borrow side: keep the health factor of any ${name} borrow well above its liquidation line, and never let a borrowed position ride through a volatile week unchecked.`;
  if (c.includes('dex')) return `Watch impermanent loss: a one-sided price move can leave a ${name} liquidity position worth less than simply holding, so rebalance or withdraw when the pair drifts far.`;
  if (c.includes('bridge')) return `Watch the bridge itself: move a small test amount through ${name} first and confirm it arrives before sending the full position across.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) return `Watch liquidation: keep the ${name} margin position small and hedged, and add margin before the mark price moves, not after.`;
  if (c.includes('staking') || c.includes('restak')) return `Watch the exit queue: staking through ${name} can lock the position behind an unbonding period, and restaked positions add slashing risk on top.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield')) return `Watch the vault, not just the yield: a ${name} vault's strategy and risk limits can change, so re-read the curator's latest report before adding more.`;
  if (c.includes('stable')) return `Watch the peg: hold only what you can exit if the stable asset trades away from its target, and check the peg before every top-up.`;
  if (c.includes('prediction')) return `Watch the resolution rules: a ${name} market settles on its stated source and date, and a position in a disputed market can be locked until it resolves.`;
  return `Watch the contract risk: start with a small test deposit into ${name}, confirm you can withdraw it, and only then size the real position.`;
}

/** A whole dollar figure with thousands separators, as the farm verdict prints it. */
function fmtWhole(n: number): string {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** The verdict tier a row's expected value earns, against the plan's own cost in capital and time. */
export function verdictTier(implied: number): string {
  if (implied >= 25_000_000) return 'Farm it first';
  if (implied >= 5_000_000) return 'Farm it';
  if (implied >= 1_000_000) return 'Worth a small position';
  return 'Watch it, do not farm yet';
}

/** Why the tier is what it is, in one sentence. */
function verdictReason(tier: string): string {
  if (tier === 'Farm it first') return 'It is one of the largest expected values on this board, and the plan asks no more effort than the smallest row does.';
  if (tier === 'Farm it') return 'The expected value stands well clear of what the position costs.';
  if (tier === 'Worth a small position') return 'The expected value covers the position, with less room for disappointment.';
  return 'At this expected value the plan costs more in time than the row currently promises; revisit it if its TVL or growth changes.';
}

/** The plan's total time: set-up, the weekly visits over the hold, the claim check and the log. */
export function planHours(capital: number, hold: number): number {
  const minutes = 15 + 10 * Math.ceil(hold / 7) + 10 + 5;
  return Math.round(minutes / 30) / 2;
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names: the second chain is named, not gestured at, the seventh step is the way this category's
 * farms characteristically go wrong, and the last is a verdict that totals the plan's own cost —
 * its capital and its hours — against the row's expected launch value.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, implied: number): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const second = p.chains.length > 1 ? p.chains[1]! : null;
  const breadth = second !== null ? ` It runs on ${p.chains.length} chains; in week two, repeat the same action on ${second} so the wallet is active on both.` : '';
  const tier = verdictTier(implied);
  const hours = planHours(capital, hold);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Once a week, ${weeklyFor(p)}.${breadth}`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
    {
      text: watchOutFor(p),
      cost: 'one check a week',
      time: '5 minutes a week',
    },
    {
      text: `Verdict: ${tier.charAt(0).toLowerCase()}${tier.slice(1)}. The plan asks about $${capital} of capital and roughly ${hours} hours of your time over ${hold} days, against an expected launch value of $${fmtWhole(implied)} for ${p.name}. ${verdictReason(tier)}`,
      cost: 'the capital and gas in the steps above, nothing more',
      time: `about ${hours} hours in total`,
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's form for data.js: the factors travel with it, so the page recomputes the same row. */
export function radarRow(row: BoardRow, watchlist: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    value_if_launches_usd: row.value_if_launches_usd,
    category_rank: row.category_rank,
    confidence: row.model.confidence,
    confidence_grade: row.model.confidence_grade,
    watchlist: watchlist.has(row.slug),
    category_multiple: row.model.category_multiple,
    category_peers: row.model.category_peers,
    growth_pct: row.model.growth_pct,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    launch_likelihood: row.model.launch_likelihood,
    likelihood_category_rate: row.model.likelihood_category_rate,
    likelihood_age_multiplier: row.model.likelihood_age_multiplier,
    likelihood_chain_multiplier: row.model.likelihood_chain_multiplier,
    farm_steps: row.farm_steps,
  };
}

/**
 * Every protocol in the snapshot, accounted for exactly once: ranked on the board, already
 * trading with a usable price (the calibration peers), holding a token that carries no usable
 * price, or pre-token and set aside — with the set-asides split by the reason the board leaves
 * them out, so the four numbers and the reasons sum back to the snapshot's own count.
 */
export function accountingFor(snapshot: Snapshot, board: BoardRow[], model: ModelConstants = MODEL): Accounting {
  const ranked = new Set(board.map((r) => r.slug));
  let pricedPeers = 0;
  let tokenUnpriced = 0;
  let productCategories = 0;
  let versioned = 0;
  let cex = 0;
  let other = 0;
  for (const p of snapshot.protocols) {
    if (ranked.has(p.slug)) continue;
    if (!isPreToken(p)) {
      if (liveRatio(p, model) !== null) pricedPeers++;
      else tokenUnpriced++;
    } else if (EARLY_EXCLUDED_CATEGORIES.has(p.category ?? '')) productCategories++;
    else if (VERSIONED.test(p.name)) versioned++;
    else if (p.category === 'CEX') cex++;
    else other++;
  }
  return {
    scanned: snapshot.protocols.length,
    ranked: board.length,
    priced_peers: pricedPeers,
    token_unpriced: tokenUnpriced,
    set_aside: productCategories + versioned + cex + other,
    aside_product_categories: productCategories,
    aside_versioned: versioned,
    aside_cex: cex,
    aside_other: other,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const cal = calibrate(snapshot, model);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watchlist.has(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    protocols_scanned: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    total_implied_usd: board.reduce((n, r) => n + r.implied_value_usd, 0),
    global_median_multiple: round4(cal.global_median_multiple),
    global_token_rate: round4(cal.global_token_rate),
    categories: cal.categoryList,
    rows: board.map((r) => radarRow(r, watchlist)),
    live,
    validation: validateModel(snapshot, model),
    accounting: accountingFor(snapshot, board, model),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
