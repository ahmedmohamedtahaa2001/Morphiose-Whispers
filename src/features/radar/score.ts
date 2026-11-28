import type { HuntListing, HuntSettings } from '../../infra/storage/types';
import type { ProductCluster } from './cluster';
import { concept, hasBrandRisk, type Risk, type Trait, type WeightClass } from './lexicon';

/**
 * Winning-product score: a deterministic, explainable multi-factor model.
 *
 *   score = 100 × Σ(weightᵢ × factorᵢ) × Π(1 − riskPenaltyⱼ)
 *
 * Each factor is in 0..1 and records whether it came from real data (`known`)
 * or from a neutral prior. Confidence is the share of weight backed by real
 * data, so a high score built on guesses is visibly labelled as such.
 */
export type FactorKey = 'demand' | 'validation' | 'margin' | 'momentum' | 'access' | 'fit' | 'competition' | 'supplier';
export type Factor = { key: FactorKey; label: string; value: number; weight: number; known: boolean; detail: string };
export type Tier = 'winning' | 'promising' | 'watch' | 'skip';
export type RiskFlag = { risk: Risk; penalty: number; label: string };

export type Economics = {
  costUsd?: number; costHighUsd?: number; shippingUsd: number; landedUsd?: number;
  retailUsd?: number; feesUsd?: number; adCostUsd?: number; profitUsd?: number; marginPct?: number; weightClass: WeightClass;
};
export type ScoredCandidate = {
  id: string; title: string; imageUrl?: string; type?: string; listings: HuntListing[];
  score: number; tier: Tier; confidence: number; factors: Factor[]; risks: RiskFlag[]; reasons: string[]; warnings: string[];
  economics: Economics;
  stats: { platforms: string[]; suppliers: number; listingCount: number; salesTotal?: number; moqMin?: number; bestPosition: number; firstSeenAt: number; lastSeenAt: number; priceSpread?: number; dropship: boolean };
};

export const DEFAULT_WEIGHTS: Record<FactorKey, number> = { demand: 0.22, margin: 0.2, validation: 0.14, momentum: 0.12, access: 0.1, fit: 0.09, competition: 0.08, supplier: 0.05 };
const LABELS: Record<FactorKey, string> = { demand: 'Demand', validation: 'Cross-market validation', margin: 'Profit margin', momentum: 'Momentum', access: 'Easy to start', fit: 'Product appeal', competition: 'Competition room', supplier: 'Supplier quality' };
/** Estimated air/ePacket freight per unit by weight class, USD. */
const SHIPPING_USD: Record<WeightClass, number> = { light: 3, medium: 6, heavy: 14, bulky: 30 };
const RISK_PENALTY: Record<Risk, [number, string]> = {
  brand: [0.4, 'Brand / IP name: likely counterfeit, ad accounts get banned'],
  regulated: [0.4, 'Regulated category (medical, vape, weapon, cosmetic claims)'],
  battery: [0.1, 'Contains a battery: restricted on many shipping lines'],
  liquid: [0.12, 'Liquid / powder: shipping restrictions and leaks'],
  fragile: [0.08, 'Fragile: breakage and refunds'],
  bulky: [0.15, 'Bulky / heavy: freight eats the margin'],
  electrical: [0.05, 'Mains electrical: plug types and certification (CE/FCC)'],
  sizing: [0.06, 'Sized item: higher return rate'],
  seasonal: [0.05, 'Seasonal: demand window is short'],
};
const TRAIT_BONUS: Record<Trait, [number, string]> = {
  problem: [0.2, 'solves a clear problem'], wow: [0.15, 'is visual / demonstrable in a short video'], gift: [0.08, 'is giftable'],
  niche: [0.1, 'sits in a passionate niche (pets, fitness, baby, car…)'], consumable: [0.1, 'invites repeat purchases'],
};

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const median = (values: number[]) => quantile(values, 0.5);
function quantile(values: number[], q: number): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position); const high = Math.ceil(position);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (position - low);
}
const money = (value: number) => `$${value < 10 ? value.toFixed(2) : Math.round(value)}`;
const supplierKey = (listing: HuntListing) => (listing.supplierName ?? new URL(listing.url).hostname.replace(/^www\./, '')).toLowerCase();

/** Cluster-level facts computed once, shared by every factor. */
type Facts = ReturnType<typeof factsFor>;
function factsFor(cluster: ProductCluster) {
  const { listings } = cluster;
  const rawPrices = listings.map((listing) => listing.priceMinUsd).filter((price): price is number => typeof price === 'number' && price > 0);
  // Drop bait prices ($0.01 "from" listings): anything under 1/8 of the median.
  const center = median(rawPrices) ?? 0;
  const prices = rawPrices.filter((price) => price >= center / 8);
  const salesByListing = listings.map((listing) => listing.sales).filter((sales): sales is number => typeof sales === 'number');
  const moqs = listings.map((listing) => listing.moq).filter((moq): moq is number => typeof moq === 'number');
  const years = listings.map((listing) => listing.supplierYears).filter((value): value is number => typeof value === 'number');
  const ratings = listings.map((listing) => listing.rating).filter((value): value is number => typeof value === 'number');
  return {
    prices, costUsd: quantile(prices, 0.25), costHighUsd: quantile(prices, 0.75), medianPrice: median(prices),
    salesTotal: salesByListing.length ? salesByListing.reduce((sum, value) => sum + value, 0) : undefined,
    moqMin: moqs.length ? Math.min(...moqs) : undefined,
    platforms: [...new Set(listings.map((listing) => listing.sourceId))],
    suppliers: new Set(listings.map(supplierKey)).size,
    bestRelativePosition: Math.min(...listings.map((listing) => (listing.position - 1) / Math.max(listing.pageSize, 1))),
    bestPosition: Math.min(...listings.map((listing) => listing.position)),
    verifiedShare: listings.filter((listing) => listing.verified).length / listings.length,
    medianYears: median(years), medianRating: median(ratings),
    dropship: listings.some((listing) => listing.dropship), sample: listings.some((listing) => listing.sample),
    concepts: [...new Set(listings.flatMap((listing) => [listing.type, ...listing.attrs]).filter((key): key is string => Boolean(key)))],
    text: listings.map((listing) => listing.title).join(' '),
  };
}

/** Typical dropshipping retail multiplier: cheap items carry a higher multiple than expensive ones. */
export function estimateRetail(landedUsd: number): number {
  const multiple = clamp(5.2 - 1.05 * Math.log(Math.max(landedUsd, 0.5)), 2, 4.5);
  return Math.round(landedUsd * multiple * 100) / 100;
}

export function economicsFor(facts: Pick<Facts, 'costUsd' | 'costHighUsd' | 'concepts'>): Economics {
  const weights = facts.concepts.map((key) => concept(key)?.weight).filter((weight): weight is WeightClass => Boolean(weight));
  const order: WeightClass[] = ['light', 'medium', 'heavy', 'bulky'];
  const weightClass = weights.length ? weights.reduce((heaviest, weight) => order.indexOf(weight) > order.indexOf(heaviest) ? weight : heaviest) : 'medium';
  const shippingUsd = SHIPPING_USD[weightClass];
  if (facts.costUsd === undefined) return { shippingUsd, weightClass };
  const landedUsd = facts.costUsd + shippingUsd;
  const retailUsd = estimateRetail(landedUsd);
  const feesUsd = retailUsd * 0.06 + 0.3; // payment + platform
  const adCostUsd = retailUsd * 0.25; // paid-acquisition cost per order, conservative
  const profitUsd = retailUsd - landedUsd - feesUsd - adCostUsd;
  return { costUsd: facts.costUsd, ...(facts.costHighUsd !== undefined ? { costHighUsd: facts.costHighUsd } : {}), shippingUsd, landedUsd, retailUsd, feesUsd, adCostUsd, profitUsd, marginPct: profitUsd / retailUsd, weightClass };
}

export type ScoreContext = { settings: Pick<HuntSettings, 'retailMin' | 'retailMax' | 'maxUnitCostUsd' | 'maxMoq'>; now: number; weights?: Partial<Record<FactorKey, number>>; /** Sorted sales totals of all clusters, for percentile demand. */ salesDistribution: number[] };

function percentile(sorted: number[], value: number): number {
  if (!sorted.length) return 0.5;
  let below = 0;
  for (const entry of sorted) if (entry < value) below += 1;
  return below / sorted.length;
}

function demandFactor(facts: Facts, context: ScoreContext): Omit<Factor, 'weight' | 'key' | 'label'> {
  if (facts.salesTotal !== undefined && facts.salesTotal > 0) {
    const absolute = clamp(Math.log10(1 + facts.salesTotal) / Math.log10(1 + 5_000));
    const relative = percentile(context.salesDistribution, facts.salesTotal);
    return { value: 0.55 * absolute + 0.45 * relative, known: true, detail: `${facts.salesTotal.toLocaleString()} units sold across listings` };
  }
  // No sales printed: infer demand from how many sellers stock it and how high it ranks in search.
  const rank = 1 - clamp(facts.bestRelativePosition);
  const breadth = 1 - Math.exp(-facts.suppliers / 6);
  return { value: 0.35 + 0.3 * (0.4 * rank + 0.6 * breadth), known: false, detail: `No sales counts shown; inferred from ${facts.suppliers} sellers and search rank #${facts.bestPosition}` };
}

function validationFactor(facts: Facts): Omit<Factor, 'weight' | 'key' | 'label'> {
  const platformScore = [0, 0.25, 0.6, 0.8, 0.92][Math.min(facts.platforms.length, 4)] ?? 0.95;
  return { value: 0.7 * platformScore + 0.3 * (1 - Math.exp(-facts.suppliers / 5)), known: true, detail: `${facts.platforms.length} store${facts.platforms.length === 1 ? '' : 's'}, ${facts.suppliers} supplier${facts.suppliers === 1 ? '' : 's'}` };
}

function marginFactor(economics: Economics, context: ScoreContext): Omit<Factor, 'weight' | 'key' | 'label'> {
  if (economics.profitUsd === undefined || economics.retailUsd === undefined || economics.costUsd === undefined) return { value: 0.4, known: false, detail: 'No price found on the listings' };
  const { retailMin, retailMax, maxUnitCostUsd } = context.settings;
  const profit = clamp((economics.profitUsd - 2) / 12);
  const retail = economics.retailUsd;
  const distance = retail < retailMin ? (retailMin - retail) / retailMin : retail > retailMax ? (retail - retailMax) / retailMax : 0;
  const bandFit = Math.exp(-distance * 2);
  const overBudget = economics.costUsd > maxUnitCostUsd ? 0.3 : 1;
  return { value: profit * (0.4 + 0.6 * bandFit) * overBudget, known: true, detail: `Cost ${money(economics.costUsd)} → sell ~${money(retail)} → ~${money(economics.profitUsd)} profit/order after shipping, fees and ads` };
}

function momentumFactor(cluster: ProductCluster, context: ScoreContext): Omit<Factor, 'weight' | 'key' | 'label'> {
  const tracked = cluster.listings.filter((listing) => listing.history.length >= 2);
  const fresh = cluster.listings.filter((listing) => !listing.baseline && context.now - listing.firstSeenAt < 21 * 86_400_000);
  if (!tracked.length && !fresh.length) return { value: 0.5, known: false, detail: 'Needs a second scan to measure change' };
  let salesGrowth = 0; let rankGain = 0; let salesSamples = 0;
  for (const listing of tracked) {
    const first = listing.history[0]!; const last = listing.history[listing.history.length - 1]!;
    const weeks = Math.max((last.at - first.at) / (7 * 86_400_000), 1 / 7);
    if (first.sales !== undefined && last.sales !== undefined) { salesGrowth += (last.sales - first.sales) / (first.sales + 20) / weeks; salesSamples += 1; }
    rankGain += (first.position - last.position) / Math.max(listing.pageSize, 1);
  }
  const growth = salesSamples ? salesGrowth / salesSamples : 0;
  const rank = tracked.length ? rankGain / tracked.length : 0;
  const newSellerShare = fresh.length / cluster.listings.length;
  const value = clamp(0.5 + 0.3 * Math.tanh(3 * growth) + 0.25 * Math.tanh(4 * rank) + 0.25 * newSellerShare);
  const parts = [salesSamples ? `sales ${growth >= 0 ? '+' : ''}${Math.round(growth * 100)}%/week` : '', fresh.length ? `${fresh.length} new listing${fresh.length === 1 ? '' : 's'}` : '', tracked.length ? `rank ${rank >= 0 ? 'up' : 'down'} ${Math.abs(Math.round(rank * 100))}%` : ''].filter(Boolean);
  return { value, known: true, detail: parts.join(' · ') || 'Stable since last scan' };
}

function accessFactor(facts: Facts, context: ScoreContext): Omit<Factor, 'weight' | 'key' | 'label'> {
  const bonus = (facts.dropship ? 0.12 : 0) + (facts.sample ? 0.05 : 0);
  if (facts.moqMin === undefined) return { value: clamp(0.5 + bonus), known: false, detail: facts.dropship ? 'Dropshipping offered; MOQ not shown' : 'MOQ not shown' };
  const moq = facts.moqMin;
  const base = moq <= 2 ? 1 : moq <= 10 ? 0.9 : moq <= 50 ? 0.72 : moq <= 200 ? 0.48 : moq <= 1000 ? 0.24 : 0.08;
  const capped = moq > context.settings.maxMoq ? base * 0.5 : base;
  return { value: clamp(capped + bonus), known: true, detail: `Lowest MOQ ${moq.toLocaleString()}${facts.dropship ? ' · dropship available' : ''}${facts.sample ? ' · samples' : ''}` };
}

function fitFactor(facts: Facts): Omit<Factor, 'weight' | 'key' | 'label'> & { traits: Trait[] } {
  const traits = [...new Set(facts.concepts.flatMap((key) => concept(key)?.traits ?? []))];
  const value = clamp(0.35 + traits.reduce((sum, trait) => sum + TRAIT_BONUS[trait][0], 0));
  return { value, traits, known: facts.concepts.length > 0, detail: traits.length ? `It ${traits.map((trait) => TRAIT_BONUS[trait][1]).join(', ')}` : 'No standout traits recognised' };
}

function competitionFactor(facts: Facts): Omit<Factor, 'weight' | 'key' | 'label'> & { spread?: number } {
  const n = facts.suppliers;
  let value = n <= 1 ? 0.6 : n <= 15 ? 1 - (n - 1) / 60 : Math.max(0.15, 0.77 - (n - 15) / 80);
  const spread = facts.medianPrice && facts.costUsd !== undefined && facts.costHighUsd !== undefined ? (facts.costHighUsd - facts.costUsd) / facts.medianPrice : undefined;
  // Many sellers all at the same price = a commodity price war.
  if (spread !== undefined && n >= 10 && spread < 0.15) value *= 0.8;
  return { value, known: true, ...(spread !== undefined ? { spread } : {}), detail: n <= 1 ? 'Single supplier: unproven but uncrowded' : `${n} competing suppliers${spread !== undefined ? ` · price spread ${Math.round(spread * 100)}%` : ''}` };
}

function supplierFactor(facts: Facts): Omit<Factor, 'weight' | 'key' | 'label'> {
  const hasData = facts.medianYears !== undefined || facts.verifiedShare > 0 || facts.medianRating !== undefined;
  if (!hasData) return { value: 0.5, known: false, detail: 'No supplier credentials shown' };
  const years = facts.medianYears !== undefined ? clamp(facts.medianYears / 8) : 0.5;
  const rating = facts.medianRating !== undefined ? clamp((facts.medianRating - 3.5) / 1.5) : 0.5;
  return { value: 0.4 * facts.verifiedShare + 0.4 * years + 0.2 * rating, known: true, detail: [`${Math.round(facts.verifiedShare * 100)}% verified`, facts.medianYears !== undefined ? `~${Math.round(facts.medianYears)} yrs in business` : '', facts.medianRating !== undefined ? `${facts.medianRating.toFixed(1)}★` : ''].filter(Boolean).join(' · ') };
}

function risksFor(facts: Facts, economics: Economics): RiskFlag[] {
  const risks = new Set(facts.concepts.flatMap((key) => concept(key)?.risks ?? []));
  if (hasBrandRisk(facts.text)) risks.add('brand');
  if (economics.weightClass === 'bulky') risks.add('bulky');
  return [...risks].map((risk) => ({ risk, penalty: RISK_PENALTY[risk][0], label: RISK_PENALTY[risk][1] })).sort((a, b) => b.penalty - a.penalty);
}

export function tierFor(score: number, confidence: number): Tier {
  if (score >= 70 && confidence >= 0.55) return 'winning';
  if (score >= 57) return 'promising';
  if (score >= 45) return 'watch';
  return 'skip';
}

/** Representative listing: the richest card (photo + price + English title wins for display). */
function representative(listings: HuntListing[]): HuntListing {
  const richness = (listing: HuntListing) => (listing.imageUrl ? 3 : 0) + (listing.priceMinUsd !== undefined ? 2 : 0) + (listing.language === 'en' ? 1.5 : 0) + (listing.sales ? 1 : 0) - listing.position / 100;
  return [...listings].sort((a, b) => richness(b) - richness(a))[0]!;
}

export function scoreCluster(cluster: ProductCluster, context: ScoreContext): ScoredCandidate {
  const weights = { ...DEFAULT_WEIGHTS, ...context.weights };
  const facts = factsFor(cluster);
  const economics = economicsFor(facts);
  const fit = fitFactor(facts);
  const competition = competitionFactor(facts);
  const raw: Record<FactorKey, Omit<Factor, 'weight' | 'key' | 'label'>> = {
    demand: demandFactor(facts, context), validation: validationFactor(facts), margin: marginFactor(economics, context),
    momentum: momentumFactor(cluster, context), access: accessFactor(facts, context), fit, competition, supplier: supplierFactor(facts),
  };
  const totalWeight = Object.values(weights).reduce((sum, weight) => sum + weight, 0) || 1;
  const factors: Factor[] = (Object.keys(raw) as FactorKey[]).map((key) => ({ key, label: LABELS[key], weight: weights[key] / totalWeight, value: clamp(raw[key].value), known: raw[key].known, detail: raw[key].detail }));
  const risks = risksFor(facts, economics);
  const riskMultiplier = risks.reduce((product, flag) => product * (1 - flag.penalty), 1);
  const base = factors.reduce((sum, factor) => sum + factor.weight * factor.value, 0);
  const score = Math.round(100 * base * riskMultiplier);
  const confidence = Math.round(factors.reduce((sum, factor) => sum + (factor.known ? factor.weight : 0), 0) * 100) / 100;

  const reasons = factors.filter((factor) => factor.known && factor.value >= 0.7).sort((a, b) => b.weight * b.value - a.weight * a.value).slice(0, 4).map((factor) => `${factor.label}: ${factor.detail}`);
  const warnings = [
    ...factors.filter((factor) => factor.known && factor.value < 0.3).map((factor) => `Weak ${factor.label.toLowerCase()}: ${factor.detail}`),
    ...(confidence < 0.55 ? ['Low data confidence: scan more stores or rescan in a few days'] : []),
    ...(competition.spread !== undefined && competition.spread > 0.6 ? [`Prices vary ${Math.round(competition.spread * 100)}% between suppliers: compare before ordering`] : []),
  ];
  const lead = representative(cluster.listings);
  return {
    id: cluster.id, title: lead.title, ...(lead.imageUrl ? { imageUrl: lead.imageUrl } : {}), ...(cluster.type ? { type: cluster.type } : {}),
    listings: [...cluster.listings].sort((a, b) => (a.priceMinUsd ?? Infinity) - (b.priceMinUsd ?? Infinity)),
    score, tier: tierFor(score, confidence), confidence, factors, risks, reasons, warnings, economics,
    stats: {
      platforms: facts.platforms, suppliers: facts.suppliers, listingCount: cluster.listings.length,
      ...(facts.salesTotal !== undefined ? { salesTotal: facts.salesTotal } : {}), ...(facts.moqMin !== undefined ? { moqMin: facts.moqMin } : {}),
      bestPosition: facts.bestPosition, firstSeenAt: Math.min(...cluster.listings.map((listing) => listing.firstSeenAt)), lastSeenAt: Math.max(...cluster.listings.map((listing) => listing.lastSeenAt)),
      ...(competition.spread !== undefined ? { priceSpread: competition.spread } : {}), dropship: facts.dropship,
    },
  };
}

export function scoreClusters(clusters: ProductCluster[], options: Omit<ScoreContext, 'salesDistribution'>): ScoredCandidate[] {
  const salesDistribution = clusters.map((cluster) => cluster.listings.reduce((sum, listing) => sum + (listing.sales ?? 0), 0)).filter((total) => total > 0).sort((a, b) => a - b);
  return clusters.map((cluster) => scoreCluster(cluster, { ...options, salesDistribution })).sort((a, b) => b.score - a.score || b.confidence - a.confidence);
}
