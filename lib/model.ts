// The token radar's model: one sealed snapshot in, one fully ranked board out.
//
// The board ranks every ELIGIBLE protocol in the snapshot that records no token (198 of the 342
// with no token, of 758 in all), not only the 40 on the house watchlist: the watchlist is the floor
// the gate checks, and the other eligible rows are the early protocols this radar exists to find.
// Eligibility is the house watchlist rule itself, applied at every TVL: a pre-token protocol that
// its category, its name or its branding marks as a wrapped, staked or bridged product of a token
// that already trades, as a centralized exchange, or as a later version of a tokenized protocol is
// not a launch candidate, so it is never ranked; the dashboard sets those 144 aside in an Excluded
// view, each with its reason. Protocols whose token already trades are never mixed into the ranking
// either: they are set aside as the peer set the value model is calibrated on, and the dashboard
// shows them apart, at the market's own values.
//
// Implied value is derived in code from the snapshot's own figures, and from nothing else:
//
//   peers      = the snapshot's tokenized protocols (mcap_usd and tvl_usd both recorded, both > 0)
//   multiple   = median of (mcap / TVL) over the peers in the protocol's own category;
//                a category with fewer than MIN_CATEGORY_PEERS peers falls back to the global
//                median over all peers; the multiple is clamped to [MULTIPLE_FLOOR, MULTIPLE_CAP]
//   growth     = 1 + GROWTH_WEIGHT x clamp(change_7d, -50, +100) / 100   (unreported change: 0)
//   maturity   = 0.7 + 0.6 x min(age_days, 1460) / 1460                   (age unknown: 365 days)
//   implied    = round(TVL x multiple x growth x maturity x LAUNCH_DISCOUNT), at least $1
//
// LAUNCH_DISCOUNT (0.5) is the stated no-token discount: a protocol with no token carries launch,
// liquidity and contract risk a trading peer does not, so the peer multiple is halved before it is
// applied. The components are rounded to 4 decimals BEFORE the multiplication, so the arithmetic a
// reader sees in the dashboard's detail view reproduces board.json's number exactly. No protocol
// name is ever special-cased: one function scores every row, and the farm plan of every row is
// derived from its category, its chains, its TVL tier and its age.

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

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  min_category_peers: number;
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_floor_pct: number;
  growth_cap_pct: number;
  maturity_base: number;
  maturity_span: number;
  maturity_days: number;
  unknown_age_days: number;
  launch_discount: number;
}

export const MODEL: ModelConstants = {
  min_category_peers: 4,
  multiple_floor: 0.02,
  multiple_cap: 2.5,
  growth_weight: 0.5,
  growth_floor_pct: -50,
  growth_cap_pct: 100,
  maturity_base: 0.7,
  maturity_span: 0.6,
  maturity_days: 1460,
  unknown_age_days: 365,
  launch_discount: 0.5,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'peer-multiple-1';

/** How many live-token protocols the dashboard's Already tokenized view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The value model's per-row breakdown: every input the dashboard's detail view shows. */
export interface ModelBreakdown {
  category_multiple: number;
  multiple_basis: string;
  peer_count: number;
  growth_pct: number;
  growth_factor: number;
  age_days: number | null;
  maturity_factor: number;
  launch_discount: number;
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
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: ModelBreakdown;
  farm_steps: string[];
}

/** The dashboard's view of one board row: the row, its breakdown and its farm plan, as board.json has them. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  model: ModelBreakdown;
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

/** Everything the dashboard needs: the board, the excluded set, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  excluded_size: number;
  live_size: number;
  live_shown: number;
  rows: RadarRow[];
  excluded: ExcludedRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// ------------------------------------------------------------------ eligibility

/**
 * The categories the house watchlist rule keeps off a launch board outright: bridges and staking
 * wrappers are products of tokens that already trade, and an exchange is not a protocol awaiting
 * a launch. ("Cross Chain Bridge" is not among them: the house names Bridge and Canonical Bridge.)
 */
export const EXCLUDED_CATEGORIES: ReadonlySet<string> = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** A version marker at the end of a name: a space, then V2, v2, 2.0 or the like. */
const VERSION_MARKER = /\s(?:[Vv]\d+(?:\.\d+)?|\d+\.\d+)$/;

/** A whole word wrapped, staked or staking, in any case. */
const PRODUCT_WORD = /\b(?:wrapped|staked|staking)\b/i;

/** An exchange's name at the start of a name. */
const EXCHANGE_PREFIX = /^(?:Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)(?=\s|$)/;

/**
 * Why a pre-token protocol is not a launch candidate, or null when it is eligible: the house
 * watchlist rule, applied at every TVL rather than only at the watchlist's $50M floor. A protocol
 * that fails it records no token of its own, but it is a wrapped, staked or bridged product of one
 * that already trades, a centralized exchange, or a later version of a tokenized protocol, so
 * ranking it by an implied launch value would price a launch that is not coming. The first reason
 * that applies is the one the dashboard shows.
 */
export function exclusionReason(p: SnapshotProtocol): string | null {
  switch (p.category) {
    case 'CEX':
      return 'centralized exchange';
    case 'Bridge':
    case 'Canonical Bridge':
      return 'bridge product of a tokenized protocol';
    case 'Liquid Staking':
    case 'Liquid Restaking':
    case 'Restaked BTC':
      return 'wrapped or staked product of a token that already trades';
    default:
      break;
  }
  if (PRODUCT_WORD.test(p.name)) return 'wrapped or staked product of a token that already trades';
  if (EXCHANGE_PREFIX.test(p.name)) return 'centralized exchange';
  if (VERSION_MARKER.test(p.name)) return 'later version of a tokenized protocol';
  return null;
}

/** A pre-token protocol the eligibility rule sets aside: shown with its reason, never ranked. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  reason: string;
}

/** Every pre-token protocol the rule excludes, largest TVL first, for the dashboard's Excluded view. */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  const out: ExcludedRow[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    const reason = exclusionReason(p);
    if (reason === null) continue;
    out.push({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      reason,
    });
  }
  out.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return out;
}

/** The median of a non-empty list of numbers. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** What one category's peers say a token is worth per dollar of TVL, and on how many peers. */
export interface CategoryMultiple {
  multiple: number;
  peers: number;
  basis: string;
}

/**
 * The peer calibration: for every category, the median market-cap/TVL multiple of the snapshot's
 * tokenized protocols in it. A category with too few peers falls back to the global median, so a
 * single wild peer (a 400x market cap on a thin TVL) can never set a whole category's values.
 */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { byCategory: Map<string, CategoryMultiple>; global: CategoryMultiple } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const key = p.category ?? '';
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    const list = ratiosByCategory.get(key);
    if (list === undefined) ratiosByCategory.set(key, [ratio]);
    else list.push(ratio);
  }
  const clampMultiple = (n: number): number => Math.min(model.multiple_cap, Math.max(model.multiple_floor, n));
  const global: CategoryMultiple = {
    multiple: round4(clampMultiple(median(all))),
    peers: all.length,
    basis: `global median of ${all.length} tokenized peers`,
  };
  const byCategory = new Map<string, CategoryMultiple>();
  for (const [key, ratios] of ratiosByCategory) {
    if (ratios.length >= model.min_category_peers) {
      byCategory.set(key, {
        multiple: round4(clampMultiple(median(ratios))),
        peers: ratios.length,
        basis: `category median of ${ratios.length} tokenized peers`,
      });
    }
  }
  return { byCategory, global };
}

/** The multiple one protocol is scored with: its category's, or the global fallback. */
function multipleFor(p: SnapshotProtocol, calibration: { byCategory: Map<string, CategoryMultiple>; global: CategoryMultiple }): CategoryMultiple {
  return calibration.byCategory.get(p.category ?? '') ?? calibration.global;
}

/** The breakdown and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  calibration: { byCategory: Map<string, CategoryMultiple>; global: CategoryMultiple },
  model: ModelConstants = MODEL,
): { implied: number; breakdown: ModelBreakdown } {
  const age = ageDays(asOf, protocol.listed_at);
  const peer = multipleFor(protocol, calibration);
  const growthPct = Math.min(model.growth_cap_pct, Math.max(model.growth_floor_pct, finite(protocol.change_7d, 0)));
  const growthFactor = round4(1 + (growthPct / 100) * model.growth_weight);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityFactor = round4(model.maturity_base + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_span);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * peer.multiple * growthFactor * maturityFactor * model.launch_discount));
  return {
    implied,
    breakdown: {
      category_multiple: peer.multiple,
      multiple_basis: peer.basis,
      peer_count: peer.peers,
      growth_pct: growthPct,
      growth_factor: growthFactor,
      age_days: age,
      maturity_factor: maturityFactor,
      launch_discount: model.launch_discount,
    },
  };
}

/** The protocols the board ranks, strongest first, with ranks 1..n: every eligible pre-token protocol. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const calibration = categoryMultiples(snapshot, model);
  const watch = new Set(snapshot.watchlist);
  const scored = snapshot.protocols
    .filter((p) => isPreToken(p) && exclusionReason(p) === null)
    .map((p) => {
      const { implied, breakdown } = impliedValue(p, snapshot.as_of, calibration, model);
      return { p, implied, breakdown };
    });
  scored.sort(
    (a, b) =>
      b.implied - a.implied ||
      b.p.tvl_usd - a.p.tvl_usd ||
      (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0),
  );
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    watchlist: watch.has(s.p.slug),
    age_days: s.breakdown.age_days,
    implied_value_usd: s.implied,
    model: s.breakdown,
    farm_steps: farmSteps(s.p, s.breakdown.age_days).map(stepText),
  }));
}

// ------------------------------------------------------------------ farm plans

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

/** What one on-chain action costs in gas on a chain: Ethereum is dear, most other chains are not. */
function gasFor(chain: string): number {
  if (chain === 'Ethereum') return 8;
  if (LOW_FEE_CHAINS.has(chain)) return 1;
  return 3;
}

const LOW_FEE_CHAINS = new Set([
  'Arbitrum', 'Avalanche', 'Base', 'Berachain', 'Blast', 'BSC', 'Celo', 'Fantom', 'Gnosis', 'Linea',
  'Mantle', 'Mode', 'Optimism', 'Polygon', 'Scroll', 'Solana', 'Sonic', 'Sui', 'Tron', 'zkSync Era',
]);

/** The suggested farm budget, from the protocol's own TVL tier: bigger protocols reward bigger positions. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 1000;
  if (p.tvl_usd >= 1_000_000_000) return 500;
  if (p.tvl_usd >= 250_000_000) return 250;
  if (p.tvl_usd >= 50_000_000) return 150;
  if (p.tvl_usd >= 10_000_000) return 75;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Everything a playbook's steps are written from: the protocol's own record, nothing else. */
interface FarmContext {
  name: string;
  chain: string;
  chainCount: number;
  capital: number;
  gas: number;
  hold: number;
}

/** Which playbook a category follows: the protocol's line of business decides the farm, not its name. */
function playbookOf(category: string | null): string {
  switch (category) {
    case 'Lending':
    case 'Uncollateralized Lending':
    case 'CDP':
    case 'CDP Manager':
    case 'Collateral Markets':
      return 'lending';
    case 'Dexs':
    case 'Liquidity Manager':
      return 'dex';
    case 'Derivatives':
    case 'Interest Rate Derivatives':
    case 'Options':
    case 'Options Vault':
    case 'Synthetics':
      return 'perps';
    case 'Bridge':
    case 'Canonical Bridge':
    case 'Cross Chain Bridge':
      return 'bridge';
    case 'Yield':
    case 'Yield Aggregator':
    case 'Farm':
    case 'Leveraged Farming':
      return 'yield';
    case 'Liquid Staking':
    case 'Liquid Restaking':
    case 'Restaking':
    case 'Staking Pool':
    case 'Anchor BTC':
    case 'Restaked BTC':
    case 'Decentralized BTC':
      return 'staking';
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
      return 'curator';
    case 'Basis Trading':
      return 'basis';
    case 'RWA':
    case 'Indexes':
      return 'rwa';
    case 'CEX':
    case 'CeDeFi':
      return 'cex';
    case 'Chain':
      return 'chain';
    case 'Dual-Token Stablecoin':
    case 'Stablecoin Wrapper':
    case 'Stablecoin Issuer':
      return 'stable';
    case 'Prediction Market':
      return 'prediction';
    case 'Insurance':
      return 'insurance';
    case 'Payments':
    case 'Crypto Card Issuer':
      return 'payments';
    case 'Privacy':
      return 'privacy';
    default:
      return 'generic';
  }
}

const WALLET_STEP: FarmStep = {
  text: 'Set up a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline on paper.',
  cost: 'no fee to create, under $3 of gas to fund',
  time: '10 minutes',
};

const LOG_STEP: FarmStep = {
  text: 'Record the wallet, the dates and every transaction hash in a farm log, so the position can be repeated, proven or unwound later.',
  cost: 'nothing but the log itself',
  time: '5 minutes',
};

/** One playbook: five concrete steps for one line of business, written from the protocol's own figures. */
function playbookSteps(kind: string, c: FarmContext): FarmStep[] {
  const { name, chain, capital, gas, hold } = c;
  const weekly: FarmStep = {
    text: `Repeat one qualifying action on ${name} every week (a deposit, a trade or a rebalance) so the wallet shows a pattern, not a single visit.`,
    cost: `about $${gas} of gas a week`,
    time: '10 minutes a week',
  };
  const holdStep = (what: string): FarmStep => ({
    text: `Hold the ${what} for at least ${hold} days so the activity is counted in more than one weekly snapshot of the protocol.`,
    cost: `the $${capital} stays in the position`,
    time: `${hold} days`,
  });
  const claimStep: FarmStep = {
    text: `Before withdrawing, open ${name}'s own points or rewards page and claim only from the link the protocol itself publishes.`,
    cost: 'no fee to check, and never pay anyone to claim',
    time: '10 minutes',
  };
  switch (kind) {
    case 'lending':
      return [
        WALLET_STEP,
        {
          text: `Supply $${capital} of USDC to ${name} on ${chain} as collateral, choosing the market with the deepest liquidity.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '15 minutes to set up',
        },
        {
          text: `Borrow about 40% of the supplied value ($${Math.round(capital * 0.4)}) against it and re-supply the borrowed asset, keeping the health factor above 1.6.`,
          cost: `about $${gas * 2} of gas for the borrow and re-supply`,
          time: '15 minutes',
        },
        weekly,
        holdStep('supply position'),
        claimStep,
      ];
    case 'dex':
      return [
        WALLET_STEP,
        {
          text: `Add $${capital} of liquidity to ${name}'s deepest stable or major pair on ${chain}, split evenly between the two assets.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '15 minutes to set up',
        },
        {
          text: `Make two swaps a week through ${name}'s own interface (about $${Math.max(10, Math.round(capital / 5))} each way) so the wallet reads as a trader, not only a depositor.`,
          cost: `about $${gas} of gas plus the pool's swap fee each time`,
          time: '5 minutes, twice a week',
        },
        holdStep('liquidity position'),
        claimStep,
        LOG_STEP,
      ];
    case 'perps':
      return [
        WALLET_STEP,
        {
          text: `Deposit $${capital} of USDC as margin on ${name} (${chain}) and verify the account shows the funds before trading.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '10 minutes to set up',
        },
        {
          text: `Open one small hedged position (long and short of about $${Math.round(capital / 2)} notional each) so trading volume accrues without directional risk.`,
          cost: 'the maker/taker fees on two opens, about 0.1% of notional',
          time: '10 minutes',
        },
        {
          text: `Roll or adjust the hedge once a week and keep total volume growing steadily rather than in one burst.`,
          cost: 'about 0.1% of notional in fees a week',
          time: '10 minutes a week',
        },
        holdStep('margin balance'),
        claimStep,
      ];
    case 'bridge':
      return [
        WALLET_STEP,
        {
          text: `Bridge $${capital} of USDC from Ethereum to ${chain} through ${name}, and keep the destination transaction hash.`,
          cost: `$${capital} of capital, the bridge fee, and about $${gas} of gas`,
          time: '15 minutes including the wait for finality',
        },
        {
          text: `Use the bridged funds in one app on ${chain} (a swap or a deposit) so the trip ends in activity, not in an idle balance.`,
          cost: `about $${gas} of gas`,
          time: '10 minutes',
        },
        {
          text: `Bridge a smaller amount (about $${Math.round(capital / 3)}) back or onward once a week, varying the route across ${name}'s supported chains.`,
          cost: 'the bridge fee and about $' + gas + ' of gas each trip',
          time: '15 minutes a week',
        },
        holdStep('bridged balance on the destination chain'),
        claimStep,
      ];
    case 'yield':
      return [
        WALLET_STEP,
        {
          text: `Deposit $${capital} of USDC into ${name}'s flagship vault on ${chain} and keep the vault shares in the same wallet.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '10 minutes to set up',
        },
        {
          text: `Split a second deposit of about $${Math.round(capital / 2)} into a different ${name} vault or strategy, so the wallet is exposed to more than one of its products.`,
          cost: `about $${gas} of gas`,
          time: '10 minutes',
        },
        weekly,
        holdStep('vault shares'),
        claimStep,
      ];
    case 'staking':
      return [
        WALLET_STEP,
        {
          text: `Stake $${capital} worth of the chain's staking asset through ${name} on ${chain} and keep the liquid receipt token in the same wallet.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '15 minutes to set up',
        },
        {
          text: `Use the receipt token once in a supported lending or liquidity market, which is the activity staking programs usually weight most.`,
          cost: `about $${gas} of gas`,
          time: '10 minutes',
        },
        weekly,
        holdStep('staked position'),
        claimStep,
      ];
    case 'curator':
      return [
        WALLET_STEP,
        {
          text: `Deposit $${capital} of USDC into a ${name}-curated vault on ${chain}, choosing the vault with the longest track record.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '10 minutes to set up',
        },
        {
          text: `Spread a second deposit of about $${Math.round(capital / 2)} across a second vault from a different curator on ${name}.`,
          cost: `about $${gas} of gas`,
          time: '10 minutes',
        },
        weekly,
        holdStep('vault shares'),
        claimStep,
      ];
    case 'basis':
      return [
        WALLET_STEP,
        {
          text: `Deposit $${capital} of USDC into ${name}'s basis strategy on ${chain} and confirm the position shows as open.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '15 minutes to set up',
        },
        {
          text: `Add about $${Math.round(capital / 2)} more after the first weekly rebalance, once the strategy's reporting shows the position is live.`,
          cost: `about $${gas} of gas`,
          time: '10 minutes',
        },
        weekly,
        holdStep('basis position'),
        claimStep,
      ];
    case 'rwa':
      return [
        WALLET_STEP,
        {
          text: `Mint or buy $${capital} of ${name}'s yield-bearing asset on ${chain} through its own app, completing any allowlist check it requires first.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '20 minutes including the allowlist check',
        },
        {
          text: `Hold the asset in the minting wallet and make one further small mint of about $${Math.round(capital / 4)} after a month, so the record shows repeat use.`,
          cost: `about $${gas} of gas`,
          time: '10 minutes',
        },
        holdStep('asset balance'),
        claimStep,
        LOG_STEP,
      ];
    case 'cex':
      return [
        {
          text: `Open an account on ${name} with an email used only for farming, and complete its standard identity verification.`,
          cost: 'no fee to open or verify',
          time: '20 minutes including verification',
        },
        {
          text: `Deposit $${capital} of USDC and place it in ${name}'s simplest earn or staking product rather than leaving it idle.`,
          cost: `$${capital} of capital and the deposit network fee`,
          time: '10 minutes',
        },
        {
          text: `Make two spot trades a week (about $${Math.max(10, Math.round(capital / 5))} each) so the account shows a trading pattern, not a parked balance.`,
          cost: "the exchange's spot fee, about 0.1% per trade",
          time: '5 minutes, twice a week',
        },
        holdStep('earn balance'),
        claimStep,
      ];
    case 'chain':
      return [
        WALLET_STEP,
        {
          text: `Bridge $${capital} of USDC onto ${name}'s chain and hold it as the wallet's main balance there.`,
          cost: `$${capital} of capital, the bridge fee, and about $${gas} of gas`,
          time: '15 minutes including the wait for finality',
        },
        {
          text: `Use three different apps native to ${name} in the first week (a swap, a lend and a stake), one transaction each.`,
          cost: `about $${gas} of gas per app`,
          time: '30 minutes across the week',
        },
        weekly,
        holdStep('balance on the chain'),
        claimStep,
      ];
    case 'stable':
      return [
        WALLET_STEP,
        {
          text: `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}, following its own mint page.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '15 minutes to set up',
        },
        {
          text: `Provide about $${Math.round(capital / 2)} of the minted asset as liquidity in its deepest pool, so the wallet both mints and supplies.`,
          cost: `about $${gas} of gas`,
          time: '10 minutes',
        },
        weekly,
        holdStep('minted balance'),
        claimStep,
      ];
    case 'prediction':
      return [
        WALLET_STEP,
        {
          text: `Fund $${capital} on ${name} and place a first position of about $${Math.round(capital / 5)} in its most liquid market.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '15 minutes to set up',
        },
        {
          text: `Trade in at least three different markets over the first month, keeping each position under a quarter of the funded amount.`,
          cost: 'the market spread on each trade',
          time: '10 minutes a week',
        },
        weekly,
        holdStep('funded balance'),
        claimStep,
      ];
    case 'insurance':
      return [
        WALLET_STEP,
        {
          text: `Buy $${capital} of cover from ${name} on ${chain} against a position you actually hold, and keep the policy NFT or receipt.`,
          cost: `the premium, about 2-3% of the covered $${capital} a year`,
          time: '15 minutes to set up',
        },
        {
          text: `Stake about $${Math.round(capital / 2)} into ${name}'s underwriting pool as well, so the wallet appears on both sides of the market.`,
          cost: `about $${gas} of gas`,
          time: '10 minutes',
        },
        holdStep('cover and staked position'),
        claimStep,
        LOG_STEP,
      ];
    case 'payments':
      return [
        WALLET_STEP,
        {
          text: `Fund $${capital} through ${name} and make a first real payment or transfer of about $${Math.round(capital / 5)}.`,
          cost: `$${capital} of capital and the service's transfer fee`,
          time: '15 minutes to set up',
        },
        {
          text: `Route one recurring payment a week through ${name} (a subscription or a transfer you would make anyway).`,
          cost: 'the transfer fee each time',
          time: '5 minutes a week',
        },
        weekly,
        holdStep('account balance'),
        claimStep,
      ];
    case 'privacy':
      return [
        WALLET_STEP,
        {
          text: `Deposit $${capital} of USDC into ${name} on ${chain} using its standard deposit flow, and store the withdrawal note offline.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '15 minutes to set up',
        },
        {
          text: `Make one further deposit of about $${Math.round(capital / 3)} after two weeks, so the wallet's record is not a single visit.`,
          cost: `about $${gas} of gas`,
          time: '10 minutes',
        },
        holdStep('deposited balance'),
        claimStep,
        LOG_STEP,
      ];
    default:
      return [
        WALLET_STEP,
        {
          text: `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open.`,
          cost: `$${capital} of capital and about $${gas} of gas`,
          time: '15 minutes to set up',
        },
        weekly,
        holdStep('position'),
        claimStep,
        LOG_STEP,
      ];
  }
}

/**
 * A protocol's farm plan: five or six steps from the playbook of its category, parameterized by its
 * own chains, TVL tier and age. Never a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const ctx: FarmContext = {
    name: p.name,
    chain,
    chainCount: p.chains.length,
    capital: capitalFor(p),
    gas: gasFor(chain),
    hold: holdDaysFor(age),
  };
  return playbookSteps(playbookOf(p.category), ctx);
}

// ------------------------------------------------------------------ the radar

/** The live-token protocols, by market cap, for the dashboard's Already tokenized view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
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

/** A board row's form for data.js: the row, its breakdown and its plan, exactly as board.json has them. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    watchlist: row.watchlist,
    implied_value_usd: row.implied_value_usd,
    model: row.model,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const excluded = excludedRows(snapshot);
  const liveAll = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    excluded_size: excluded.length,
    live_size: liveAll,
    live_shown: live.length,
    rows: board.map(radarRow),
    excluded,
    live,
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
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const seen = new Set<string>();
  for (const r of board) {
    if (seen.has(r.slug)) return `${r.slug} appears twice`;
    seen.add(r.slug);
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${byRank[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
