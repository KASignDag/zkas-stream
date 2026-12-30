import { LanguagePicker, TranslationNote } from './i18n/LanguagePicker';
import { FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { DagMusicHandle } from './components/DagMusic';
import {
  Activity,
  Boxes,
  ChevronDown,
  CircleDollarSign,
  Clock3,
  Coins,
  CodeXml,
  Database,
  Download,
  ExternalLink,
  Gauge,
  GitMerge,
  Globe2,
  Hash,
  History,
  Link2,
  LockKeyhole,
  Mail,
  Menu,
  MessageCircle,
  Moon,
  Network,
  Search,
  Send,
  Server,
  ShieldCheck,
  Sun,
  TimerReset,
  TrendingUp,
  UsersRound,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import {
  API_BASE,
  fetchBlockRelationships,
  fetchDashboard,
  fetchMiningDistribution,
  searchChain,
  type BlockRelationships,
  type BlockRow,
  type DashboardData,
  type MiningDistributionData,
  type PublicNodeRow,
  type TxRow,
} from './api';
import { MetricCard } from './components/MetricCard';
import { OtcMarketPage } from './components/OtcMarketPage';
import { OtcScreenshotImporter } from './components/OtcScreenshotImporter';
import { SparkChart } from './components/SparkChart';
import { GenesisSupportersPage } from './components/GenesisSupportersPage';
import { MiningPayoutRanking } from './components/MiningPayoutRanking';
import { ExchangesPage } from './components/ExchangesPage';
import { KasUsdConverter, ZkasUsdConverter } from './components/KasUsdConverter';
import { CoinGeckoZkasChart } from './components/CoinGeckoZkasChart';
import { NetworkMap } from './components/NetworkMap';
import { useGenesisArchive } from './genesisHistory';
import { LiveDag, V2Home } from './components/LiveDag';
import { ObsidianPage } from './components/ObsidianPage';

type Tab = 'obsidian' | 'live3d' | 'intelligence' | 'merged' | 'health' | 'nodes' | 'events' | 'explorer' | 'otc' | 'otcPreview' | 'exchanges' | 'importer' | 'history' | 'supply' | 'reference' | 'supporters';

const tabHashes: Record<Tab, string> = {
  obsidian: 'obsidian',
  live3d: 'live-3d',
  intelligence: 'intelligence',
  merged: 'merged-mining',
  health: 'network-health',
  nodes: 'nodes',
  events: 'events',
  explorer: 'explorer',
  otc: 'otc',
  otcPreview: 'otc-api-preview',
  exchanges: 'exchanges',
  importer: 'otc-import',
  history: 'history',
  supply: 'supply-privacy',
  reference: 'reference',
  supporters: 'genesis-supporters',
};

function tabFromHash(hash: string): Tab {
  const route = hash.replace(/^#\/?/, '').toLowerCase();
  if (!route && window.location.pathname.replace(/\/+$/, '').toLowerCase() === '/obsidian') return 'obsidian';
  const requestedTab = Object.entries(tabHashes).find(([, value]) => value === route)?.[0] as Tab | undefined;
  // The OTC desk is suspended. Keep its implementation, importer and route
  // definitions for restoration, but send all old OTC UI links to the dashboard.
  if (requestedTab === 'otc' || requestedTab === 'otcPreview' || requestedTab === 'importer') return 'intelligence';
  return requestedTab ?? 'intelligence';
}
type Detail = { type: 'block' | 'transaction' | 'privacy'; query: string; data: unknown };

const fmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });

// ZKrise ended the development share at mainnet DAA 6,983,500.
// These helpers describe current and future rewards, not historical blocks.
const MINER_REWARD_SHARE = 1;
const DEVELOPMENT_SHARE = 0;

function minerPayout(gross: number | null) {
  return gross === null ? null : gross * MINER_REWARD_SHARE;
}

function developmentAllocation(gross: number | null) {
  return gross === null ? null : gross * DEVELOPMENT_SHARE;
}

function displayNumber(v: number | null, compactMode = false) {
  if (v === null || !Number.isFinite(v)) return '—';
  return compactMode ? compact.format(v) : fmt.format(v);
}

function displayHashrate(v: number | null) {
  if (v === null) return '—';
  const units = ['H/s', 'KH/s', 'MH/s', 'GH/s', 'TH/s', 'PH/s', 'EH/s'];
  let n = v;
  let i = 0;
  while (Math.abs(n) >= 1000 && i < units.length - 1) { n /= 1000; i += 1; }
  return `${fmt.format(n)} ${units[i]}`;
}

function age(ts: number) {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function duration(seconds: number | null) {
  if (seconds === null) return '—';
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  return `${Math.floor(seconds / 86400)}d ${Math.floor((seconds % 86400) / 3600)}h`;
}

function short(value: string, n = 10) {
  return value.length > n * 2 ? `${value.slice(0, n)}…${value.slice(-n)}` : value;
}

function countdown(seconds: number | null) {
  if (seconds === null) return '—';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${d}d ${h}h ${m}m`;
}

function displayMiningEstimate(value: number | null, suffix = '') {
  if (value === null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  let text: string;
  if (abs > 0 && abs < 0.01) text = value.toFixed(4);
  else if (abs < 1) text = value.toFixed(3);
  else text = fmt.format(value);
  return `${text}${suffix}`;
}

function displayMiningPercent(value: number | null) {
  if (value === null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs > 0 && abs < 0.01) return `${value.toFixed(4)}%`;
  if (abs < 1) return `${value.toFixed(3)}%`;
  return `${fmt.format(value)}%`;
}

function displayUsd(value: number | null) {
  if (value === null || !Number.isFinite(value)) return '—';
  const digits = Math.abs(value) < 1 ? 6 : 2;
  return '$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: digits });
}

function objectEntries(data: unknown): Array<[string, string]> {
  if (!data || typeof data !== 'object') return [['Result', String(data ?? '—')]];
  return Object.entries(data as Record<string, unknown>).slice(0, 24).map(([key, value]) => {
    if (typeof value === 'string') return [key, value];
    if (typeof value === 'number' || typeof value === 'boolean') return [key, String(value)];
    return [key, JSON.stringify(value)];
  });
}


const emptyDashboard: DashboardData = {
  source: 'live',
  updatedAt: Date.now(),
  network: 'mainnet',
  bps: null,
  nodes: null,
  mempool: null,
  hashrate: null,
  blockCount: null,
  daaScore: null,
  supply: null,
  reward: null,
  nextReward: null,
  nextReductionSeconds: null,
  txCount: null,
  shieldedNotes: null,
  nullifiers: null,
  shieldedValue: null,
  stateRoot: null,
  priceUsd: null,
  marketCapUsd: null,
  merged: { scannedAt: null, peers: null, checked: null, reachable: null, found: null, attributionMatched: null, attributionUpdatedAt: null, ports: [], nodes: [] },
  relay: { activePeers: null, mempoolSize: null, tipHashes: null, difficulty: null, blocksIngested: null, transactionsProcessed: null, databaseBlocks: null },
  difficulty: null,
  publicNodes: {
    updatedAt: null,
    totals: {
      nodes: null,
      peers: null,
      countries: null,
      located: null,
      inbound: null,
      outbound: null,
      ipv4: null,
      ipv6: null,
      blocksRelayed: null,
    },
    countries: [],
    nodes: [],
  },
  pulse: [],
  chainWorkHistory: [],
  blocks: [],
};

const LIVE_CACHE_KEY = 'zkas-stream:v033:last-live-dashboard';
const MERGED_CACHE_KEY = 'zkas-stream:v033:last-completed-merged-scan';
const ATTRIBUTION_CACHE_KEY = 'zkas-stream:v034:last-attribution-snapshot';
const HISTORY_CACHE_KEY = 'zkas-stream:v040:history';
const HISTORY_SAMPLE_MS = 5 * 60 * 1000;
const HISTORY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

type HistoryRange = '1h' | '24h' | '7d' | '30d';
type HistorySnapshot = {
  t: number;
  hashrate: number | null;
  bps: number | null;
  difficulty: number | null;
  visibleNodes: number | null;
  countries: number | null;
  activePeers: number | null;
  tipHashes: number | null;
  mempool: number | null;
  attributedBlocks: number | null;
  attributionGroups: number | null;
  weightedConfidencePct: number | null;
  largestSharePct: number | null;
  coLocatedPeers: number | null;
  peersChecked: number | null;
  coLocationPct: number | null;
  supply?: number | null;
  reward?: number | null;
  nextReward?: number | null;
  shieldedNotes?: number | null;
  nullifiers?: number | null;
  shieldedValue?: number | null;
};

function validNumber(value: number | null | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readHistory(): HistorySnapshot[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as HistorySnapshot[];
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - HISTORY_RETENTION_MS;
    return parsed.filter((row) => row && Number.isFinite(row.t) && row.t >= cutoff);
  } catch {
    return [];
  }
}

function makeHistorySnapshot(data: DashboardData): HistorySnapshot {
  const groups = attributionGroups(data);
  const attributedBlocks = data.merged.attributionMatched ?? (groups.reduce((sum, g) => sum + g.blocks, 0) || null);
  const weightedConfidence = weightedAttributionConfidence(groups);
  const topShare = fractionPercent(groups[0]?.share ?? null);
  return {
    t: Date.now(),
    hashrate: validNumber(data.hashrate),
    bps: validNumber(data.bps),
    difficulty: validNumber(data.difficulty),
    visibleNodes: validNumber(data.publicNodes.totals.nodes ?? data.nodes),
    countries: validNumber(data.publicNodes.totals.countries),
    activePeers: validNumber(data.relay.activePeers ?? data.nodes),
    tipHashes: validNumber(data.relay.tipHashes),
    mempool: validNumber(data.mempool),
    attributedBlocks: validNumber(attributedBlocks),
    attributionGroups: groups.length || null,
    weightedConfidencePct: fractionPercent(weightedConfidence),
    largestSharePct: topShare,
    coLocatedPeers: validNumber(data.merged.found),
    peersChecked: validNumber(data.merged.checked),
    coLocationPct: pct(data.merged.found, data.merged.checked),
    supply: validNumber(data.supply),
    reward: validNumber(data.reward),
    nextReward: validNumber(data.nextReward),
    shieldedNotes: validNumber(data.shieldedNotes),
    nullifiers: validNumber(data.nullifiers),
    shieldedValue: validNumber(data.shieldedValue),
  };
}

function appendHistorySnapshot(history: HistorySnapshot[], data: DashboardData): HistorySnapshot[] {
  if (data.source !== 'live' || !data.network) return history;
  const next = makeHistorySnapshot(data);
  const cutoff = next.t - HISTORY_RETENTION_MS;
  const kept = history.filter((row) => row.t >= cutoff);
  const last = kept.at(-1);
  let result: HistorySnapshot[];
  // Keep the timestamp of the current 5-minute bucket stable while refreshing
  // its values. Resetting the timestamp on every 15-second poll would prevent
  // the bucket from ever reaching five minutes and history would remain stuck
  // at one snapshot forever.
  if (last && next.t - last.t < HISTORY_SAMPLE_MS) {
    result = [...kept.slice(0, -1), { ...next, t: last.t }];
  } else {
    result = [...kept, next];
  }
  try { window.localStorage.setItem(HISTORY_CACHE_KEY, JSON.stringify(result)); } catch { /* optional history cache */ }
  return result;
}

function rangeMs(range: HistoryRange) {
  if (range === '1h') return 60 * 60 * 1000;
  if (range === '24h') return 24 * 60 * 60 * 1000;
  if (range === '7d') return 7 * 24 * 60 * 60 * 1000;
  return 30 * 24 * 60 * 60 * 1000;
}

function deltaPercent(first: number | null, last: number | null) {
  if (first === null || last === null || first === 0) return null;
  return ((last - first) / Math.abs(first)) * 100;
}

function deltaAbsolute(first: number | null, last: number | null) {
  if (first === null || last === null) return null;
  return last - first;
}

function signed(value: number | null, suffix = '%') {
  if (value === null || !Number.isFinite(value)) return 'Collecting history';
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${fmt.format(value)}${suffix}`;
}

function dateStamp(ts: number | null) {
  if (!ts) return 'Not started';
  return new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

type TimedValue = { time: number; value: number | null };

function combinedChainSeries(
  local: TimedValue[],
  chain: TimedValue[],
  cutoff: number,
): TimedValue[] {
  const chainRows = chain.filter((point) => point.time >= cutoff && point.value !== null);
  if (!chainRows.length) return local.filter((point) => point.time >= cutoff && point.value !== null);

  // The public chain-work endpoint reconstructs the recent work window directly
  // from chain data. Use locally recorded points only BEFORE that backfill starts,
  // then let the chain-derived bins own the overlapping recent period.
  const chainStart = chainRows[0].time;
  const localOlder = local.filter((point) => point.time >= cutoff && point.time < chainStart && point.value !== null);
  return [...localOlder, ...chainRows].sort((a, b) => a.time - b.time);
}

function seriesDelta(series: TimedValue[]) {
  if (series.length < 2) return null;
  return deltaPercent(series[0].value, series.at(-1)?.value ?? null);
}

function seriesSpan(series: TimedValue[]) {
  if (series.length < 2) return 0;
  return Math.max(0, series.at(-1)!.time - series[0].time);
}

function readCachedLive(): DashboardData | null {
  try {
    const raw = window.sessionStorage.getItem(LIVE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardData;
    if (!parsed || parsed.source !== 'live' || !parsed.network) return null;
    return parsed;
  } catch {
    return null;
  }
}

function readCachedMerged(): DashboardData['merged'] | null {
  try {
    const raw = window.localStorage.getItem(MERGED_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardData['merged'];
    if ((parsed.scannedAt ?? 0) <= 0 || (parsed.checked ?? 0) <= 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

function hasCompletedMergedValue(value: DashboardData['merged']) {
  return (value.scannedAt ?? 0) > 0 && (value.checked ?? 0) > 0;
}

function hasCompletedMergedScan(value: DashboardData) {
  return hasCompletedMergedValue(value.merged);
}

function hasProbeNodeDetails(value: DashboardData['merged']) {
  const found = value.found ?? 0;
  if (found <= 0) return true;
  const detailed = value.nodes.filter((node) => node.kaspaDetected).length;
  // Aggregate scans remain valid when the public API withholds per-peer matches.
  return detailed >= found || ((value.scannedAt ?? 0) > 0 && (value.checked ?? 0) > 0);
}

function hasAttributionValue(value: DashboardData['merged']) {
  return (value.attributionMatched ?? 0) > 0 && value.nodes.some((node) =>
    node.attributed && ((node.attributedBlocks ?? 0) > 0 || node.attributionShare !== null),
  );
}

function readCachedAttribution(): DashboardData['merged'] | null {
  try {
    const raw = window.localStorage.getItem(ATTRIBUTION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardData['merged'];
    return hasAttributionValue(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function blankIncompleteMerged(value: DashboardData['merged']): DashboardData['merged'] {
  // Blank only the active peer-probe fields. Attribution is produced by a separate
  // public block-observation pipeline and can remain valid while the probe scanner
  // is warming up or restarting.
  return {
    ...value,
    scannedAt: null,
    checked: null,
    reachable: null,
    found: null,
  };
}

function applyCachedAttribution(incoming: DashboardData['merged'], cached: DashboardData['merged']): DashboardData['merged'] {
  const incomingById = new Map(incoming.nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const nodes = cached.nodes.map((old) => {
    const current = incomingById.get(old.id);
    seen.add(old.id);
    if (!current) return old;
    if (current.attributed) return current;
    return {
      ...current,
      attributed: old.attributed,
      attributedBlocks: old.attributedBlocks,
      attributionConfidence: old.attributionConfidence,
      attributionShare: old.attributionShare,
      attributionAddresses: old.attributionAddresses ?? [],
    };
  });
  for (const node of incoming.nodes) if (!seen.has(node.id)) nodes.push(node);
  return {
    ...incoming,
    attributionMatched: incoming.attributionMatched && incoming.attributionMatched > 0 ? incoming.attributionMatched : cached.attributionMatched,
    attributionUpdatedAt: incoming.attributionUpdatedAt && incoming.attributionUpdatedAt > 0 ? incoming.attributionUpdatedAt : cached.attributionUpdatedAt,
    nodes,
  };
}

function applyCachedScan(incoming: DashboardData['merged'], cached: DashboardData['merged']): DashboardData['merged'] {
  const incomingById = new Map(incoming.nodes.map((node) => [node.id, node]));
  const seen = new Set<string>();
  const nodes = cached.nodes.map((old) => {
    const current = incomingById.get(old.id);
    seen.add(old.id);
    if (!current) return old;
    // Keep the freshest attribution/location data, but restore the last completed
    // probe result. This also keeps geography/client views aligned with the last
    // completed probe instead of briefly falling back to an empty current scan.
    return {
      ...old,
      ...current,
      checked: old.checked,
      reachable: old.reachable,
      kaspaDetected: old.kaspaDetected,
      kaspaAddress: old.kaspaAddress,
    };
  });
  for (const node of incoming.nodes) if (!seen.has(node.id)) nodes.push(node);
  return {
    ...incoming,
    scannedAt: cached.scannedAt,
    checked: cached.checked,
    reachable: cached.reachable,
    found: cached.found,
    ports: incoming.ports.length ? incoming.ports : cached.ports,
    nodes,
  };
}

const rawInitialCachedLive = readCachedLive();
const initialCachedMerged = readCachedMerged();
const initialCachedLive = rawInitialCachedLive
  ? {
      ...rawInitialCachedLive,
      merged: hasCompletedMergedScan(rawInitialCachedLive) && hasProbeNodeDetails(rawInitialCachedLive.merged)
        ? rawInitialCachedLive.merged
        : (initialCachedMerged ? applyCachedScan(rawInitialCachedLive.merged, initialCachedMerged) : blankIncompleteMerged(rawInitialCachedLive.merged)),
    }
  : null;

function stabilizeLiveSnapshot(previous: DashboardData, incoming: DashboardData): DashboardData {
  let next = incoming;

  // Block attribution is produced by a separate public pipeline. Cache it
  // independently so a short attribution refresh/reset cannot make the homepage
  // and mining-share panel disagree with each other.
  if (hasAttributionValue(incoming.merged)) {
    try { window.localStorage.setItem(ATTRIBUTION_CACHE_KEY, JSON.stringify(incoming.merged)); } catch { /* optional cache */ }
  } else if ((incoming.nodes ?? 0) > 0) {
    const attributionFallback = hasAttributionValue(previous.merged) ? previous.merged : readCachedAttribution();
    if (attributionFallback) next = { ...next, merged: applyCachedAttribution(next.merged, attributionFallback) };
  }

  // Peer probing and block attribution are separate signals. Persist completed
  // probe results, but never let an incomplete scan replace the last completed
  // probe geography/client view.
  if (hasCompletedMergedValue(next.merged)) {
    try { window.localStorage.setItem(MERGED_CACHE_KEY, JSON.stringify(next.merged)); } catch { /* optional cache */ }
  } else if ((incoming.nodes ?? 0) > 0) {
    const previousProbe = hasCompletedMergedScan(previous) && hasProbeNodeDetails(previous.merged) ? previous.merged : null;
    const fallback = previousProbe ?? readCachedMerged() ?? (hasCompletedMergedScan(previous) ? previous.merged : null);
    next = {
      ...next,
      merged: fallback ? applyCachedScan(next.merged, fallback) : blankIncompleteMerged(next.merged),
    };
  }

  // The pulse/work-history cache can also be empty for a short period after an
  // upstream restart. The tell is BPS=0 together with no hashrate estimate while
  // the rest of the network is clearly online. Keep the last good short-term work
  // signals until the public pulse history refills.
  const pulseLooksUnseeded = incoming.bps === 0 && incoming.hashrate === null && (incoming.nodes ?? 0) > 0;
  if (pulseLooksUnseeded && previous.bps !== null && previous.bps > 0 && previous.hashrate !== null) {
    next = {
      ...next,
      bps: previous.bps,
      hashrate: previous.hashrate,
      pulse: previous.pulse.length ? previous.pulse : incoming.pulse,
    };
  }

  // The convenience/reference endpoints are noncritical and can occasionally miss
  // one poll while the core network endpoints remain live. Keep the last reported
  // values instead of flashing rows of dashes in Reference.
  next = {
    ...next,
    supply: next.supply ?? previous.supply,
    reward: next.reward ?? previous.reward,
    nextReward: next.nextReward ?? previous.nextReward,
    nextReductionSeconds: next.nextReductionSeconds ?? previous.nextReductionSeconds,
    txCount: next.txCount ?? previous.txCount,
    shieldedNotes: next.shieldedNotes ?? previous.shieldedNotes,
    nullifiers: next.nullifiers ?? previous.nullifiers,
    shieldedValue: next.shieldedValue ?? previous.shieldedValue,
    stateRoot: next.stateRoot ?? previous.stateRoot,
    blockCount: next.blockCount ?? previous.blockCount,
    daaScore: next.daaScore ?? previous.daaScore,
    chainWorkHistory: next.chainWorkHistory?.length ? next.chainWorkHistory : (previous.chainWorkHistory ?? []),
  };

  return next;
}

const heroTitles: Record<Tab, string> = {
  obsidian: 'ZKAS Obsidian',
  live3d: 'ZKAS Live 3D',
  intelligence: 'Merged-mining & network intelligence',
  merged: 'Mining & merged-mining intelligence',
  health: 'Network health signals',
  nodes: 'Public node view',
  events: 'Live event intelligence',
  explorer: 'Privacy-aware chain explorer',
  otc: 'ZKAS OTC market price',
  otcPreview: 'ZKAS OTC shared-market preview',
  exchanges: 'ZKAS exchange markets',
  importer: 'OTC screenshot importer',
  history: 'Historical intelligence',
  supply: 'Supply & privacy intelligence',
  reference: 'ZKas quick reference',
  supporters: 'Genesis Supporters',
};

const heroDescriptions: Record<Tab, string> = {
  obsidian: 'Proposed post-quantum privacy upgrade.',
  live3d: 'Explore real mainnet blocks and their connections.',
  intelligence: 'Public ZKas intelligence with a focus on Kaspa ↔ ZKas merged mining, network work, peer signals and security context.',
  merged: 'Public mining signals, producer distribution and practical solo merged-mining estimates for the ZKas network.',
  health: 'Current public network capacity, consensus activity, peer reachability and relay health in one view.',
  nodes: 'Privacy-aware observations of the public nodes currently visible to the ZKas network scanner.',
  events: 'Recent public block and network activity, organized into stable signals instead of a reconstructed animated DAG.',
  explorer: 'Inspect recent BlockDAG activity, blocks and transactions without exposing shielded addresses, balances or transferred amounts.',
  otc: 'View the shared ZKAS OTC order book, completed-trade price chart and live buy and sell offers across the official Discord and Telegram bots.',
  otcPreview: 'Preview the unified completed-trade market powered by the shared Discord and Telegram OTC order-book API.',
  exchanges: 'Live ZKAS exchange prices, bid and ask liquidity, actual trading volume and real-time market charts.',
  importer: 'Privately read trade-log screenshots, review the detected facts and publish completed trades to the OTC chart.',
  history: 'Chain-derived work history and observer history, kept separate so unavailable historical data is never invented.',
  supply: 'Consensus supply, emission and aggregate shielded-activity intelligence without exposing individual holders.',
  reference: 'Convenient public chain information and links to the official ZKas explorer.',
  supporters: 'A transparent view of the ZKAS community fund, supporter recognition and public wallet activity.',
};

function App() {
  const [tab, setTab] = useState<Tab>(() => tabFromHash(window.location.hash));
  const [data, setData] = useState<DashboardData>(initialCachedLive ?? emptyDashboard);
  const [exchangeSupply, setExchangeSupply] = useState<number | null>(null);
  const [status, setStatus] = useState<'connecting' | 'live' | 'stale'>(initialCachedLive ? 'live' : 'connecting');
  const [error, setError] = useState<string | null>(null);
  const [dark, setDark] = useState(true);
  const navRef = useRef<HTMLElement | null>(null);
  const dagMusicRef = useRef<DagMusicHandle | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistorySnapshot[]>(() => readHistory());
  const [historyRange, setHistoryRange] = useState<HistoryRange>('24h');
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const hasLiveRef = useRef(Boolean(initialCachedLive));
  const consecutiveFailuresRef = useRef(0);
  const lastSuccessAtRef = useRef(initialCachedLive?.updatedAt ?? 0);

  // The public pulse data is already binned at 15-second intervals. Polling all
  // explorer endpoints every 5 seconds creates unnecessary load and can cause
  // transient failures. A 15-second default keeps the dashboard fresh without
  // hammering the public API.
  const pollMs = Number(import.meta.env.VITE_POLL_MS || 15000);

  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, [dark]);

  useEffect(() => {
    const onHashChange = () => setTab(tabFromHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  function navigateToTab(nextTab: Tab) {
    navRef.current?.querySelectorAll('details[open]').forEach(el => el.removeAttribute('open'));
    setMenuOpen(false);
    if (nextTab === 'live3d' && tab !== 'live3d') {
      // Commit the audio element and call play() in the original navigation
      // gesture, rather than relying on a later effect to unlock iOS Safari.
      flushSync(() => setTab(nextTab));
      dagMusicRef.current?.startFromNavigation();
    } else {
      setTab(nextTab);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (window.location.pathname.replace(/\/+$/, '').toLowerCase() === '/obsidian' && nextTab !== 'obsidian') {
      window.history.replaceState(window.history.state, '', '/' + window.location.search);
    }
    const nextHash = nextTab === 'intelligence' ? '' : tabHashes[nextTab];
    if (nextHash) window.location.hash = nextHash;
    else window.location.hash = '';
  }

  useEffect(() => {
    if (status !== 'live') return;
    setHistory((previous) => appendHistorySnapshot(previous, data));
  }, [data, status]);

  useEffect(() => {
    let stopped = false;

    async function refresh() {
      // Never overlap a full dashboard refresh. Some public endpoints can take
      // longer than one polling interval, and aborting an in-flight request was
      // what made the UI flip between LIVE and DEMO.
      if (inFlightRef.current) return;
      inFlightRef.current = true;

      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const live = await fetchDashboard(controller.signal, (supply) => {
          if (!stopped && !controller.signal.aborted) setExchangeSupply(supply);
        });
        if (!stopped) {
          setData((previous: DashboardData) => {
            const stable = stabilizeLiveSnapshot(previous, live);
            try { window.sessionStorage.setItem(LIVE_CACHE_KEY, JSON.stringify(stable)); } catch { /* cache is optional */ }
            return stable;
          });
          hasLiveRef.current = true;
          consecutiveFailuresRef.current = 0;
          lastSuccessAtRef.current = live.updatedAt;
          setStatus('live');
          setError(null);
        }
      } catch (e) {
        if (controller.signal.aborted || stopped) return;
        const message = e instanceof Error ? e.message : 'API unavailable';
        setError(message);

        // Never replace public-network data with fabricated/demo values.
        // If we already have a live snapshot, keep it and mark it stale while
        // the next refresh retries. Before the first successful snapshot, remain
        // in CONNECTING state with blank metrics.
        if (hasLiveRef.current) {
          consecutiveFailuresRef.current += 1;
          const lastGoodAge = Date.now() - lastSuccessAtRef.current;

          // A single missed poll (or several short misses) is not an outage. Keep
          // MAINNET LIVE and the last good values. Only mark the snapshot stale if
          // the entire core API has failed repeatedly for at least two minutes.
          if (consecutiveFailuresRef.current >= 8 && lastGoodAge >= 120_000) {
            setStatus('stale');
          } else {
            setStatus('live');
          }
        } else {
          setStatus('connecting');
        }
      } finally {
        inFlightRef.current = false;
      }
    }

    void refresh();
    const id = window.setInterval(refresh, Math.max(10000, pollMs));
    return () => {
      stopped = true;
      window.clearInterval(id);
      abortRef.current?.abort();
      inFlightRef.current = false;
    };
  }, [pollMs]);


  const txs = useMemo(() => {
    const rows: Array<TxRow & { blockHash: string; timestamp: number }> = [];
    for (const block of data.blocks) {
      for (const tx of block.txs) rows.push({ ...tx, blockHash: block.hash, timestamp: block.timestamp });
    }
    return rows.slice(0, 500);
  }, [data.blocks]);

  const pulseTimes = data.pulse.map((p) => p.time);
  const diffValues = data.pulse.map((p) => p.difficulty);
  const txValues = data.pulse.map((p) => p.txs);

  async function doSearch(text = query) {
    const q = text.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    try {
      const result = await searchChain(q);
      setDetail(result);
      setQuery(q);
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : 'Search failed');
    } finally {
      setSearching(false);
    }
  }

  function onSearch(e: FormEvent) { e.preventDefault(); void doSearch(); }

  const navItems: Array<{label:string;tab:Tab}|{label:string;items:Array<[Tab,string]>}> = [
    {label:'Intelligence',tab:'intelligence'},
    {label:'Obsidian',tab:'obsidian'},
    {label:'Live 3D',tab:'live3d'},
    {label:'Explorer',tab:'explorer'},
    {label:'Network',items:[['health','Network Health'],['nodes','Public node view'],['events','Events'],['history','History']]},
    {label:'Mining',items:[['merged','Merged Mining']]},
    {label:'Exchange',tab:'exchanges'},
    {label:'Resources',items:[['reference','Reference']]},
    {label:'Supply & Privacy',tab:'supply'},
  ];
  const featurePage = tab === 'intelligence' || tab === 'live3d';

  useEffect(() => {
    const dismiss = (event: MouseEvent) => { if (!navRef.current?.contains(event.target as Node)) navRef.current?.querySelectorAll('details[open]').forEach(el => el.removeAttribute('open')); };
    const escape = (event: KeyboardEvent) => { if(event.key==='Escape') { navRef.current?.querySelectorAll('details[open]').forEach(el=>el.removeAttribute('open')); setMenuOpen(false); } };
    document.addEventListener('click',dismiss); document.addEventListener('keydown',escape);
    return () => {document.removeEventListener('click',dismiss); document.removeEventListener('keydown',escape);};
  },[]);

  return (
    <div className="app-shell v2-app">
      <header className="topbar">
        <button className="brand" onClick={() => navigateToTab('intelligence')} aria-label="ZKAS Stream home">
          <span className="brand-mark"><ShieldCheck size={22} /></span>
          <span><b>ZKAS</b><em>.stream</em></span>
          <small>V2.0</small>
        </button>

        <nav ref={navRef} className={`nav v2-nav ${menuOpen ? 'open' : ''}`} aria-label="Main navigation">
          {navItems.map(group=>'tab' in group
            ? <button key={group.tab} className={tab===group.tab?'active':''} aria-current={tab===group.tab?'page':undefined} onClick={()=>navigateToTab(group.tab)}>{group.tab==='live3d'&&<GitMerge size={16}/>} {group.label}{group.tab==='obsidian'&&<span className="ob-nav-new">NEW</span>}</button>
            : <details key={group.label} className={group.items.some(([id])=>id===tab)?'active':''} onToggle={event=>{const current=event.currentTarget;if(current.open)navRef.current?.querySelectorAll('details[open]').forEach(el=>{if(el!==current)el.removeAttribute('open');});}}>
            <summary>{group.label}<ChevronDown size={13}/></summary>
            <div className="v2-nav-menu">
              {group.items.map(([id,label])=><button key={id} className={tab===id?'active':''} onClick={()=>navigateToTab(id)}>{label}</button>)}
              {group.label==='Mining'&&<a href={`/community-mining.html${window.location.search}`}>Community Mining</a>}
              {group.label==='Mining'&&<a href="/community-mining-triple">Triple Community Bridge</a>}
              {group.label==='Network'&&<a href="/blockle">Blockle Intelligence ↗</a>}
              {group.label==='Mining'&&<a href="/blockle#mining">Blockle Mining Intelligence ↗</a>}
              {group.label==='Resources'&&<><a href="https://services.zkas.info" target="_blank" rel="noreferrer">Services index</a><a href="https://zkas.info/wallet" target="_blank" rel="noreferrer">Wallets</a><a href="https://github.com/firecash/zkas-btcpay-plugin/releases" target="_blank" rel="noreferrer">BTCPay Plugin</a><a href="https://docs.zkas.info" target="_blank" rel="noreferrer">Developer Documentation</a><a href="https://zkas.io" target="_blank" rel="noreferrer">ZKAS.io</a></>}
            </div>
          </details>)}
          <a className="discord-nav-link" href="https://discord.gg/jysMS4XNFT" target="_blank" rel="noreferrer" onClick={() => setMenuOpen(false)}><MessageCircle size={17} /> Join Discord</a>
          <a className="telegram-nav-link" href="https://t.me/zkasofficial" target="_blank" rel="noreferrer" onClick={() => setMenuOpen(false)}><Send size={17} /> Join Telegram</a>
          <a className="x-nav-link" href="https://x.com/zkas_x" target="_blank" rel="noreferrer" onClick={() => setMenuOpen(false)}><span className="x-mark" aria-hidden="true">X</span> Follow @zkas_x</a>
        </nav>

        <div className="header-actions">
          <LanguagePicker />
          <span className="public-pill"><Globe2 size={14} /> PUBLIC ONLY</span>
          <span className={`live-pill ${status}`}><i />{status === 'live' ? 'MAINNET LIVE' : status === 'stale' ? 'LIVE · RETRYING' : 'CONNECTING'}</span>
          <a className="icon-btn header-discord" href="https://discord.gg/jysMS4XNFT" target="_blank" rel="noreferrer" aria-label="Join ZKAS Discord" title="Join ZKAS Discord"><MessageCircle size={19} /></a>
          <a className="icon-btn header-telegram" href="https://t.me/zkasofficial" target="_blank" rel="noreferrer" aria-label="Join ZKAS Telegram" title="Join ZKAS Telegram"><Send size={18} /></a>
          <a className="icon-btn header-x" href="https://x.com/zkas_x" target="_blank" rel="noreferrer" aria-label="Follow ZKAS on X" title="Follow @zkas_x on X"><span className="x-mark" aria-hidden="true">X</span></a>
          <button className="icon-btn" onClick={() => setDark((v) => !v)} aria-label="Toggle theme">{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button className="icon-btn mobile-menu" onClick={() => setMenuOpen((v) => !v)} aria-label="Open navigation">{menuOpen ? <X size={20} /> : <Menu size={20} />}</button>
        </div>
      </header>
      <TranslationNote />

      <main className={featurePage?'v2-feature-main':undefined}>
        {tab === 'obsidian' ? <ObsidianPage /> : <>
        <section className="hero-strip">
          <div>
            <div className="eyebrow"><span className="pulse-dot" /> ZKas public network intelligence</div>
            <h1>{heroTitles[tab]}</h1>
            <p>{heroDescriptions[tab]}</p>
          </div>
          <div className="hero-tools">
            <div className="desktop-social-links" aria-label="ZKAS social media links">
              <a href="https://discord.gg/jysMS4XNFT" target="_blank" rel="noreferrer" aria-label="Join ZKAS Discord"><MessageCircle size={17} /><span>Discord</span></a>
              <a href="https://t.me/zkasofficial" target="_blank" rel="noreferrer" aria-label="Join ZKAS Telegram"><Send size={17} /><span>Telegram</span></a>
              <a href="https://x.com/zkas_x" target="_blank" rel="noreferrer" aria-label="Follow ZKAS on X"><span className="x-mark" aria-hidden="true">X</span><span>@zkas_x</span></a>
              <details className="desktop-resources">
                <summary><Link2 size={17} /><span>Resources</span><ChevronDown size={14} className="resources-chevron" /></summary>
                <div className="desktop-resources-menu">
                  <a href="https://zkas.info" target="_blank" rel="noreferrer"><span>ZKAS website</span><small>zkas.info</small></a>
                  <a href="https://services.zkas.info" target="_blank" rel="noreferrer"><span>Services index</span><small>services.zkas.info</small></a>
                  <a href="https://zkas.io" target="_blank" rel="noreferrer"><span>ZKAS.io</span><small>Community education website</small></a>
                  <a href="https://github.com/firecash/zkas-btcpay-plugin/releases" target="_blank" rel="noreferrer"><span>BTCPay Plugin</span><small>Merchant payment integration</small></a>
                  <a href="https://docs.zkas.info" target="_blank" rel="noreferrer"><span>Developer Documentation</span><small>Official technical guides</small></a>
                  <a href="https://zkas.info/wallet" target="_blank" rel="noreferrer"><span>Wallets</span><small>Available wallets</small></a>
                  <a href="https://explorer.zkas.info" target="_blank" rel="noreferrer"><span>Block explorer</span><small>explorer.zkas.info</small></a>
                  <a href="https://zkas.info/code" target="_blank" rel="noreferrer"><span>Source code</span><small>Official Radicle repositories</small></a>
                  <a href="https://zkas.info/whitepaper.html" target="_blank" rel="noreferrer"><span>Whitepaper</span><small>Project documentation</small></a>
                </div>
              </details>
            </div>
            {tab !== 'otc' && tab !== 'otcPreview' && tab !== 'exchanges' && tab !== 'importer' && tab !== 'supporters' && <div className="sync-box">
              <span>Network</span><b>{data.network}</b>
              <span>Updated</span><b>{new Date(data.updatedAt).toLocaleTimeString()}</b>
            </div>}
          </div>
        </section>

        {tab !== 'otc' && tab !== 'otcPreview' && tab !== 'exchanges' && tab !== 'importer' && tab !== 'supporters' && <>
          <form className="searchbar" onSubmit={onSearch}>
            <Search size={21} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search public block hash or transaction ID" aria-label="Search public block hash or transaction ID" />
            <button disabled={searching}>{searching ? 'Searching…' : 'Search'}</button>
          </form>
          {searchError && <div className="inline-error">{searchError}</div>}
        </>}
        {tab !== 'otc' && tab !== 'otcPreview' && tab !== 'exchanges' && tab !== 'importer' && tab !== 'supporters' && status === 'stale' && <div className="demo-banner"><b>Live refresh delayed.</b> Showing the last good public mainnet snapshot while the API retries. {error && <span>{error}</span>}</div>}
        {tab !== 'otc' && tab !== 'otcPreview' && tab !== 'exchanges' && tab !== 'importer' && tab !== 'supporters' && status === 'connecting' && <div className="demo-banner"><b>Connecting to ZKas mainnet.</b> Waiting for the first public API snapshot. {error && <span>{error}</span>}</div>}

        </>}
        {tab === 'reference' && (
          <section className="panel" aria-label="Merchant payments">
            <div className="panel-head">
              <div><span className="panel-icon"><CircleDollarSign size={20} /></span><h2>Accept ZKAS payments</h2></div>
              <a className="secondary-link" href="https://docs.zkas.info/docs/integrate/#btcpay" target="_blank" rel="noreferrer">Official integration guide ↗</a>
            </div>
            <p className="feature-intro">Merchants can accept ZKAS through the payment gateway, WooCommerce or BTCPay Server. The gateway tracks invoices and sends payment notifications; BTCPay does not hold spending keys. Each invoice can have its own private address. See the official setup guide for watch-only walletd, gateway and store configuration.</p>
            <p><a href="https://github.com/firecash/zkas-btcpay-plugin/releases" target="_blank" rel="noreferrer">BTCPay Server · GitHub ↗</a> · <a href="https://zkas.info/code/btcpay" target="_blank" rel="noreferrer">BTCPay plugin source directory ↗</a></p>
            <details>
              <summary>Network upgrade history</summary>
              <p>At mainnet DAA 6,983,500, ZKrise ended the 5% development share. Miners now receive the entire block subsidy. The issuance schedule was unchanged.</p>
              <a href="https://github.com/firecash/zkas-rusty/releases/tag/zkas-v1.0.11" target="_blank" rel="noreferrer">Historical release notes ↗</a>
            </details>
          </section>
        )}

        {tab === 'live3d' && <LiveDag musicRef={dagMusicRef} data={data} status={status} onInspect={value=>void doSearch(value)} expanded onExpand={()=>navigateToTab('live3d')}/>}

        {tab === 'intelligence' && (
          <V2Home data={data} onNavigate={navigateToTab}>
            <IntelligenceHome data={data} txValues={txValues} pulseTimes={pulseTimes} onReference={() => navigateToTab('reference')} />
          </V2Home>
        )}

        {tab === 'merged' && <><div style={{display:'flex',gap:14,alignItems:'center',flexWrap:'wrap',margin:'16px 0'}}><a className="primary-link" style={{background:'#00694f',color:'white',padding:'12px 18px',borderRadius:10,fontWeight:700}} href="/community-mining-triple#register">Start Triple Mining</a><a href="/community-mining-triple">Live statistics and fees</a><small>Public beta · 31 connections maximum</small></div><MergedIntelligencePage data={data} /></>}
        {tab === 'health' && <NetworkHealthPage data={data} diffValues={diffValues} txValues={txValues} pulseTimes={pulseTimes} onOpenNodes={() => navigateToTab('nodes')} />}
        {tab === 'nodes' && <NodesPage data={data} />}
        {tab === 'events' && <EventsPage data={data} history={history} />}
        {tab === 'explorer' && <ExplorerPage data={data} txs={txs} onSelect={(value) => void doSearch(value)} />}
        {tab === 'otc' && <OtcMarketPage circulatingSupply={data.supply} mode="shared-preview" />}
        {tab === 'otcPreview' && <OtcMarketPage circulatingSupply={data.supply} mode="shared-preview" previewNotice />}
        {tab === 'exchanges' && <ExchangesPage circulatingSupply={exchangeSupply ?? data.supply} />}
        {tab === 'importer' && <OtcScreenshotImporter />}
        {tab === 'history' && <HistoryPage data={data} history={history} range={historyRange} onRange={setHistoryRange} />}
        {tab === 'supply' && <SupplyPrivacyPage data={data} history={history} range={historyRange} onRange={setHistoryRange} />}
        {tab === 'reference' && <ReferencePage data={data} txs={txs} onSelect={(value) => void doSearch(value)} />}
        {tab === 'supporters' && <GenesisSupportersPage />}
      </main>


      <footer>
        <div className="footer-brand"><ShieldCheck size={17} /> ZKAS Stream <span>v2.0</span></div>
        <div>Merged-mining, network & exchange intelligence • Public display • Private API credentials remain server-side</div>
        <VisitorCounter />
        <div className="footer-socials" aria-label="Official ZKAS contacts">
          <a className="footer-social" href="https://zkas.info" target="_blank" rel="noreferrer"><Globe2 size={15} /> Official site</a>
          <a className="footer-social" href="https://zkas.io" target="_blank" rel="noreferrer"><Globe2 size={15} /> ZKAS.io</a>
          <a className="footer-social" href="mailto:support@zkas.info"><Mail size={15} /> support@zkas.info</a>
          <a className="footer-social" href="https://x.com/ZKas_X" target="_blank" rel="noreferrer"><span className="x-mark" aria-hidden="true">X</span> @ZKas_X</a>
          <a className="footer-social" href="https://x.com/ZKas_Stream" target="_blank" rel="noreferrer"><span className="x-mark" aria-hidden="true">X</span> @ZKas_Stream</a>
          <a className="footer-social" href="https://discord.gg/jysMS4XNFT" target="_blank" rel="noreferrer"><MessageCircle size={15} /> Discord</a>
          <a className="footer-social" href="https://t.me/zkasofficial" target="_blank" rel="noreferrer"><Send size={15} /> Telegram</a>
        </div>
      </footer>

      {detail && <DetailDrawer detail={detail} onClose={() => setDetail(null)} onSelect={(value) => void doSearch(value)} />}
    </div>
  );
}

function VisitorCounter() {
  const [visitors, setVisitors] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/visitors', {
      // Only the official production domain records a visit; all previews are read-only.
      method: ['zkas.stream','www.zkas.stream'].includes(window.location.hostname) ? 'POST' : 'GET',
      credentials: 'same-origin',
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error('Visitor counter unavailable');
        return response.json() as Promise<{ value?: number }>;
      })
      .then((result) => {
        if (Number.isFinite(result.value)) setVisitors(result.value ?? null);
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, []);

  return (
    <div className="desktop-visitor-count" title="Approximate browser visits, including a manually initialized baseline of 5,000">
      <UsersRound size={15} />
      <span>Visitors (est.)</span>
      <b>{visitors === null ? '—' : visitors.toLocaleString()}</b>
    </div>
  );
}

function pct(part: number | null, total: number | null) {
  if (part === null || total === null || total <= 0) return null;
  return Math.min(100, Math.max(0, (part / total) * 100));
}

function scanAge(ts: number | null) {
  if (!ts) return 'Scanner warming up';
  return age(ts < 10_000_000_000 ? ts * 1000 : ts);
}

function fractionPercent(value: number | null) {
  if (value === null || !Number.isFinite(value)) return null;
  return value <= 1.5 ? value * 100 : value;
}

type AttributionGroup = {
  key: string;
  addresses: string[];
  blocks: number;
  share: number | null;
  confidence: number | null;
  countries: string[];
  networks: string[];
  peerRecords: number;
};

function attributionGroups(data: DashboardData): AttributionGroup[] {
  const groups = new Map<string, AttributionGroup>();
  for (const node of data.merged.nodes) {
    if (!node.attributed) continue;
    const addresses = (node.attributionAddresses ?? []).map((a) => a.address).filter(Boolean).sort();
    const fallback = `${node.attributedBlocks ?? 'x'}|${node.attributionShare ?? 'x'}|${node.attributionConfidence ?? 'x'}`;
    const key = addresses.length ? addresses.join('|') : fallback;
    const country = node.countryName || node.countryCode || 'Unknown';
    const network = node.network || 'Unknown';
    const existing = groups.get(key);
    if (existing) {
      existing.peerRecords += 1;
      if (!existing.countries.includes(country)) existing.countries.push(country);
      if (!existing.networks.includes(network)) existing.networks.push(network);
      existing.blocks = Math.max(existing.blocks, node.attributedBlocks ?? 0);
      if (node.attributionShare !== null) existing.share = Math.max(existing.share ?? 0, node.attributionShare);
      if (node.attributionConfidence !== null) existing.confidence = Math.max(existing.confidence ?? 0, node.attributionConfidence);
    } else {
      groups.set(key, {
        key,
        addresses,
        blocks: node.attributedBlocks ?? 0,
        share: node.attributionShare,
        confidence: node.attributionConfidence,
        countries: [country],
        networks: [network],
        peerRecords: 1,
      });
    }
  }
  return [...groups.values()].sort((a, b) => (b.share ?? 0) - (a.share ?? 0) || b.blocks - a.blocks);
}

function weightedAttributionConfidence(groups: AttributionGroup[]) {
  const rows = groups.filter((g) => g.blocks > 0 && g.confidence !== null);
  const total = rows.reduce((sum, g) => sum + g.blocks, 0);
  if (!total) return null;
  return rows.reduce((sum, g) => sum + g.blocks * (g.confidence ?? 0), 0) / total;
}

function attributionLabel(group: AttributionGroup, index: number) {
  const country = group.countries.length === 1 ? group.countries[0] : `${group.countries.length} locations`;
  return `${country} · Source ${index + 1}`;
}

function IntelligenceHome({ data, txValues, pulseTimes, onReference }: { data: DashboardData; txValues: Array<number | null>; pulseTimes: number[]; onReference: () => void }) {
  const groups = attributionGroups(data);
  const attributedBlocks = data.merged.attributionMatched ?? (groups.reduce((sum, g) => sum + g.blocks, 0) || null);
  const mergeRate = pct(data.merged.found, data.merged.checked);
  const attributionSummaryActive = (attributedBlocks ?? 0) > 0;
  const attributionDetailed = attributionSummaryActive && groups.length > 0;
  const attributionTimestamp = data.merged.attributionUpdatedAt;
  const attributionAgeMs = attributionTimestamp && attributionTimestamp > 0 ? Date.now() - (attributionTimestamp < 10_000_000_000 ? attributionTimestamp * 1000 : attributionTimestamp) : null;
  // One hour is a UI freshness threshold, not an official scanner SLA.
  const attributionFresh = attributionSummaryActive && attributionAgeMs !== null && attributionAgeMs >= 0 && attributionAgeMs <= 3600000;
  return (
    <>
      <section className="intel-hero-grid attribution-only">
        <section className="panel intelligence-primary attribution-primary">
          <div className="panel-head">
            <div><span className="panel-icon"><GitMerge size={22} /></span><h2>Observed merged-mining attribution</h2></div>
            <span className={`security-chip ${attributionFresh ? 'good' : ''}`}><i />{attributionFresh ? (attributionDetailed ? 'BLOCK ATTRIBUTION ACTIVE' : 'ATTRIBUTION SUMMARY ACTIVE') : attributionSummaryActive ? 'LAST AVAILABLE SUMMARY' : 'ATTRIBUTION UNAVAILABLE'}</span>
          </div>
          <div className="attribution-flow">
            <div className="chain kas"><span>KASPA</span><b>Parent proof-of-work</b></div>
            <div className="merge-arrow"><Zap size={25} /><span>AuxPoW</span></div>
            <div className="chain zkas"><span>ZKAS</span><b>Observed child blocks</b></div>
            <div className="attribution-arrow">→</div>
            <div className="chain attribution"><span>PUBLIC PIPELINE</span><b>{groups.length ? 'Attribution groups' : 'Attribution summary'}</b></div>
          </div>
          <div className="intel-stat-row attribution-stat-row attribution-summary-only">
            <div><span>Attributed blocks</span><b>{displayNumber(attributedBlocks, true)}</b></div>
          </div>
          <div className="attribution-mini-list">
            {groups.slice(0, 4).map((group, index) => {
              const share = fractionPercent(group.share) ?? 0;
              const confidence = fractionPercent(group.confidence);
              return <div className="attribution-mini" key={group.key}>
                <div><span>{attributionLabel(group, index)}</span><b>{fmt.format(share)}%</b></div>
                <i><span style={{ width: `${Math.max(1, Math.min(100, share))}%` }} /></i>
                <small>{displayNumber(group.blocks, true)} blocks · {confidence === null ? 'confidence unavailable' : `${fmt.format(confidence)}% confidence`}</small>
              </div>;
            })}
            {!groups.length && <div className="empty-mini">{attributionSummaryActive ? `The public summary currently reports ${displayNumber(attributedBlocks, true)} matched block.` : 'No public attribution summary is currently available. Network statistics are separate; missing attribution does not mean mining has stopped.'}</div>}
          </div>
          <p className="source-note"><ShieldCheck size={15} /> Attributed blocks are deduplicated by public Kaspa payout attribution so duplicate peer rows are not counted twice.</p>
        </section>

      </section>

      <div className="converter-grid">
        <KasUsdConverter />
        <ZkasUsdConverter />
      </div>

      <section className="metric-grid intel-metrics">
        <MetricCard icon={<GitMerge size={19} />} label="Co-located peers" value={displayNumber(data.merged.found)} sub="Last completed probe" accent />
        <MetricCard icon={<Network size={19} />} label="Peers checked" value={displayNumber(data.merged.checked)} sub="Co-location probe" />
        <MetricCard icon={<Zap size={19} />} label="Observable co-location" value={mergeRate === null ? '—' : `${fmt.format(mergeRate)}%`} sub="Probe signal, not mining share" />
        <MetricCard icon={<Clock3 size={19} />} label="Last probe" value={scanAge(data.merged.scannedAt)} sub="Public co-location scanner" />
      </section>

      <AttributionBreakdown data={data} limit={8} />

      <section className="two-col intel-charts">
        <div className="panel"><div className="panel-head"><div><span className="panel-icon"><Waves size={20} /></span><h2>Transaction activity</h2></div><span className="range-chip">15M</span></div><SparkChart values={txValues} labels={pulseTimes} /></div>
        <MergedCountryBreakdown data={data} />
      </section>

      <section className="panel feature-panel">
        <div className="panel-head">
          <div><span className="panel-icon"><ShieldCheck size={20} /></span><h2>Why ZKAS</h2></div>
          <a className="secondary-link" href="https://zkas.info/whitepaper.html" target="_blank" rel="noreferrer">Official whitepaper ↗</a>
        </div>
        <div className="feature-facts">
          <div><span>Privacy</span><b>Mandatory shielded payments</b><small>Orchard-based transfers are private by default.</small></div>
          <div><span>Speed</span><b>~1 second block target</b><small>Block time is not a guarantee of payment finality.</small></div>
          <div><span>Proof system</span><b>No trusted setup</b><small>Halo 2 removes the need for a trusted ceremony.</small></div>
          <div><span>Security</span><b>Kaspa merged mining</b><small>The same kHeavyHash work can secure both networks.</small></div>
        </div>
      </section>

      <section className="panel reference-strip"><div><span className="eyebrow">NETWORK UPGRADE</span><h2>Obsidian is not activated</h2><p>Today’s Orchard payments are private but not quantum-resistant. Obsidian is a proposed hash-based payment upgrade. No confirmed activation date.</p></div><div className="reference-actions"><a className="primary-link" href="#obsidian">Explore Obsidian →</a><a className="secondary-link" href="https://zkas.info/obsidian" target="_blank" rel="noreferrer">Official status ↗</a></div></section>
      <section className="panel latest-video-strip wallet-download-strip">
        <div className="latest-video-icon"><Download size={24} /></div>
        <div>
          <span className="eyebrow">STREAM WALLET</span>
          <h2>Android community test</h2>
          <p>Install the public Android test build directly, or review the open-source wallet on GitHub. Use only 1–2 ZKAS during the pilot.</p>
        </div>
        <div className="wallet-download-actions">
          <a className="primary-link" href="https://github.com/KASignDag/stream-wallet/releases/download/v0.3.11-android-beta/Stream-Wallet-Android-Community-Test.apk"><Download size={15} /> Download Android APK</a>
          <a className="secondary-link" href="https://github.com/KASignDag/stream-wallet" target="_blank" rel="noreferrer"><CodeXml size={15} /> View on GitHub</a>
        </div>
        <WalletFeedbackForm />
      </section>

      <section className="panel reference-strip">
        <div>
          <span className="eyebrow">ALL-IN-ONE REFERENCE</span>
          <h2>Need chain details too?</h2>
          <p>Supply, reward schedule, shielded activity, latest blocks and transactions stay here as supporting information. For deep block-by-block exploration, the official ZKas explorer remains the specialist tool.</p>
        </div>
        <div className="reference-actions">
          <button className="primary-link" onClick={onReference}>Open quick reference →</button>
          <a className="secondary-link" href="https://explorer.zkas.info" target="_blank" rel="noreferrer">Official explorer ↗</a>
        </div>
      </section>
    </>
  );
}

function WalletFeedbackForm() {
  const [feedbackStatus, setFeedbackStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [feedbackMessage, setFeedbackMessage] = useState('');

  async function submitFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setFeedbackStatus('sending');
    setFeedbackMessage('');
    try {
      const response = await fetch('/api/wallet-feedback', { method: 'POST', body: new FormData(form) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result?.message || 'Feedback could not be sent.');
      form.reset();
      setFeedbackStatus('sent');
      setFeedbackMessage('Thank you—your report was sent to the Stream Wallet testing channel.');
    } catch (error) {
      setFeedbackStatus('error');
      setFeedbackMessage(error instanceof Error ? error.message : 'Feedback could not be sent.');
    }
  }

  return (
    <details className="wallet-feedback">
      <summary><MessageCircle size={16} /> Send feedback or screenshots</summary>
      <form onSubmit={submitFeedback}>
        <div className="wallet-feedback-grid">
          <label><span>Name or Discord username <small>optional</small></span><input name="name" maxLength={80} autoComplete="nickname" /></label>
          <label><span>Android phone and version</span><input name="device" maxLength={120} placeholder="Example: Pixel 8 · Android 15" required /></label>
        </div>
        <label><span>What happened?</span><textarea name="message" maxLength={1500} rows={4} placeholder="Tell us what you tested and what went wrong." required /></label>
        <label className="wallet-feedback-files"><span>Attach screenshots <small>optional · up to 3 images, 6 MB total</small></span><input name="screenshots" type="file" accept="image/png,image/jpeg,image/webp" multiple /></label>
        <label className="feedback-honeypot" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
        <p className="feedback-safety"><ShieldCheck size={14} /> Never attach or type your recovery phrase, private key or wallet password.</p>
        <div className="wallet-feedback-submit">
          <button className="primary-link" disabled={feedbackStatus === 'sending'}>{feedbackStatus === 'sending' ? 'Sending…' : 'Send feedback'}</button>
          {feedbackMessage && <span className={feedbackStatus === 'sent' ? 'feedback-success' : 'feedback-error'} role="status">{feedbackMessage}</span>}
        </div>
      </form>
    </details>
  );
}

function AttributionBreakdown({ data, limit }: { data: DashboardData; limit?: number }) {
  const groups = attributionGroups(data);
  if (!groups.length) return null;
  const visible = typeof limit === 'number' ? groups.slice(0, limit) : groups;
  const matched = data.merged.attributionMatched ?? (groups.reduce((sum, g) => sum + g.blocks, 0) || null);
  return (
    <section className="panel attribution-breakdown">
      <div className="panel-head">
        <div><span className="panel-icon"><GitMerge size={20} /></span><h2>Observed mining-share attribution</h2></div>
        <span className="range-chip">{matched === null ? 'WAITING' : `${compact.format(matched)} BLOCKS`}</span>
      </div>
      <div className="attribution-bars">
        {visible.map((group, index) => {
          const share = fractionPercent(group.share) ?? 0;
          const confidence = fractionPercent(group.confidence);
          const address = group.addresses[0];
          return <div className="attribution-row" key={group.key}>
            <div className="attribution-row-head">
              <div><b>{attributionLabel(group, index)}</b><span>{address ? short(address, 9) : 'Payout address unavailable'}</span></div>
              <div className="attribution-numbers"><b>{fmt.format(share)}%</b><span>{displayNumber(group.blocks, true)} blocks</span></div>
            </div>
            <div className="attribution-track"><i style={{ width: `${Math.max(0.5, Math.min(100, share))}%` }} /></div>
            <div className="attribution-meta"><span>Confidence {confidence === null ? '—' : `${fmt.format(confidence)}%`}</span><span>{group.peerRecords > 1 ? `${group.peerRecords} peer records deduplicated` : '1 peer record'}</span><span>{group.networks[0] || 'Masked network unavailable'}</span></div>
          </div>;
        })}
        {!visible.length && <div className="empty-mini">No public block-attribution groups are currently available.</div>}
      </div>
      <p className="source-note"><ShieldCheck size={15} /> “Share” is the public attribution pipeline’s observed share of matched merge-mined blocks, not total ZKas network hashrate. Duplicate peer rows with the same payout attribution are deduplicated here.</p>
    </section>
  );
}

function MergedCountryBreakdown({ data }: { data: DashboardData }) {
  const counts = new Map<string, number>();
  data.merged.nodes.filter((n) => n.kaspaDetected).forEach((n) => {
    const name = n.countryName || n.countryCode || 'Unknown';
    counts.set(name, (counts.get(name) || 0) + 1);
  });
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const total = rows.reduce((sum, [, count]) => sum + count, 0);
  return (
    <section className="panel merged-country">
      <div className="panel-head"><div><span className="panel-icon"><Globe2 size={20} /></span><h2>Kaspa co-location geography</h2></div><span className="range-chip">OBSERVED</span></div>
      <div className="country-bars">
        {rows.map(([name, count]) => <div className="country-bar" key={name}><div><span>{name}</span><b>{count}</b></div><i style={{ width: total ? `${Math.max(5, count / total * 100)}%` : '0%' }} /></div>)}
        {!rows.length && <div className="empty-mini">Waiting for the next completed public co-location scan.</div>}
      </div>
    </section>
  );
}

type SoloHashUnit = 'GH/s' | 'TH/s' | 'PH/s';

const SOLO_HASH_SCALES: Record<SoloHashUnit, number> = {
  'GH/s': 1e9,
  'TH/s': 1e12,
  'PH/s': 1e15,
};

const KASPA_BLOCKS_PER_SECOND = 10;

type KaspaMiningSnapshot = {
  hashrateHps: number | null;
  blockRewardKas: number | null;
  priceUsd: number | null;
  status: 'loading' | 'live' | 'unavailable';
  source: string | null;
};

function NativeMergedVisibility() {
  return (
    <section className="panel mining-visibility-panel">
      <div className="panel-head">
        <div><span className="panel-icon"><GitMerge size={20} /></span><h2>Native vs merged visibility</h2></div>
        <span className="range-chip">PUBLIC LIMITS</span>
      </div>
      <div className="mining-visibility-grid">
        <div><span>Native ZKas mining</span><b>Supported</b><small>Native kHeavyHash remains consensus-valid.</small></div>
        <div><span>AuxPoW merged mining</span><b>Supported</b><small>Kaspa parent proof-of-work can secure ZKas.</small></div>
        <div><span>Solo miner count</span><b>Not public</b><small>Unique native miners cannot be enumerated reliably.</small></div>
      </div>
      <p className="source-note"><ShieldCheck size={15} /> The current public explorer API does not expose an authoritative per-block native-vs-AuxPoW classification, so ZKAS.stream does not invent a native block share or a solo-miner count.</p>
    </section>
  );
}


type MiningDistributionWindow = '1h' | '6h' | '12h';

function producerLabel(row: MiningDistributionData['producers'][number]) {
  if (row.name) return row.name;
  if (row.address) return short(row.address, 10);
  return 'Unidentified producer';
}

function MiningDistributionPanel({ data }: { data: DashboardData }) {
  const [windowRange, setWindowRange] = useState<MiningDistributionWindow>('1h');
  const [distribution, setDistribution] = useState<MiningDistributionData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    let stopped = false;
    const load = async () => {
      try {
        const next = await fetchMiningDistribution(windowRange, controller.signal);
        if (!stopped) setDistribution(next);
      } catch {
        if (!stopped) setDistribution(null);
      } finally {
        if (!stopped) setLoading(false);
      }
    };
    setLoading(true);
    load();
    const timer = window.setInterval(load, 30_000);
    return () => { stopped = true; controller.abort(); window.clearInterval(timer); };
  }, [windowRange]);

  const official = distribution?.source === 'official' && distribution.producers.length > 0;
  const rows = official ? distribution.producers : [];
  const networkHashrate = distribution?.networkHashrate ?? data.hashrate;
  const windowText = distribution?.windowSeconds !== null && distribution?.windowSeconds !== undefined
    ? duration(distribution.windowSeconds)
    : windowRange === '1h' ? '60 min' : windowRange === '6h' ? '6 hours' : '12 hours';

  return (
    <section className="panel mining-distribution-panel">
      <div className="panel-head mining-distribution-head">
        <div><span className="panel-icon"><Network size={20} /></span><h2>Mining producer & hashrate distribution</h2></div>
        <div className="distribution-range-tabs" role="group" aria-label="Hashrate distribution range">
          {(['1h', '6h', '12h'] as MiningDistributionWindow[]).map((range) => (
            <button key={range} type="button" className={windowRange === range ? 'active' : ''} onClick={() => setWindowRange(range)}>{range}</button>
          ))}
        </div>
      </div>
      <p className="distribution-intro">Observed block-producer share from public coinbase attribution. Named pools remain named; unidentified payout addresses remain unidentified.</p>

      {official ? <>
        <div className="distribution-summary-grid">
          <div><span>Blocks measured</span><b>{displayNumber(distribution.blocksMeasured, true)}</b><small>whole DAG, not just the chain</small></div>
          <div><span>Producers</span><b>{displayNumber(distribution.producerCount)}</b><small>{distribution.distinctAddresses ?? distribution.producerCount} payout addresses</small></div>
          <div><span>Largest</span><b>{displayMiningPercent(distribution.largestSharePercent)}</b><small>{producerLabel(distribution.producers[0])}</small></div>
          <div><span>Network hashrate</span><b>{displayHashrate(networkHashrate)}</b><small>consensus work estimate</small></div>
          <div><span>Window</span><b>{windowText}</b><small>{distribution.majorityCount === null ? 'majority unavailable' : `${distribution.majorityCount} producer${distribution.majorityCount === 1 ? '' : 's'} to majority`}</small></div>
        </div>
        <div className="distribution-bars">
          {rows.map((row, index) => {
            const share = row.sharePercent ?? 0;
            return <div className="distribution-row" key={row.key}>
              <div className="distribution-row-label">
                <span className="distribution-rank">{index + 1}</span>
                <div><b>{producerLabel(row)}</b><small>{row.source === 'tag' ? 'named itself in its coinbase' : row.source === 'known' ? 'published payout address' : row.source === 'derived' ? 'linked via merge-mining proof' : 'no self-declared name'}{row.addresses && row.addresses > 1 ? ` · ${row.addresses} addresses` : ''}</small></div>
              </div>
              <div className="distribution-row-value"><b>{displayMiningPercent(row.sharePercent)}</b><small>{row.blocks === null ? 'block count unavailable' : `${displayNumber(row.blocks, true)} blocks`}</small></div>
              <i className="distribution-track"><span style={{ width: `${Math.max(1.5, Math.min(100, share))}%` }} /></i>
            </div>;
          })}
        </div>
        <p className="source-note"><ShieldCheck size={15} /> Distribution is inferred from the producer/payout identity each observed block publicly names in its coinbase. This measures block-production share over the selected window; it does not enumerate individual ASICs or prove how many people operate behind a pool.</p>
      </> : <div className="distribution-unavailable">
        <Network size={24} />
        <div><b>{loading ? 'Loading public producer distribution…' : 'Official miner-distribution feed is temporarily unavailable'}</b><span>ZKAS.stream keeps the rest of the merged-mining and solo intelligence live while the explorer feed retries.</span></div>
      </div>}
    </section>
  );
}

function SoloMiningIntelligence({ data }: { data: DashboardData }) {
  const [minerHashrate, setMinerHashrate] = useState('1');
  const [hashUnit, setHashUnit] = useState<SoloHashUnit>('TH/s');
  const [zkasFallbackPrice, setZkasFallbackPrice] = useState<number | null>(null);
  const [kaspa, setKaspa] = useState<KaspaMiningSnapshot>({
    hashrateHps: null,
    blockRewardKas: null,
    priceUsd: null,
    status: 'loading',
    source: null,
  });

  useEffect(() => {
    const controller = new AbortController();

    const readJson = async (path: string) => {
      const response = await fetch(path, { signal: controller.signal });
      if (!response.ok) throw new Error(`${path} returned ${response.status}`);
      return await response.json() as Record<string, unknown>;
    };

    Promise.all([
      readJson('/api/kas-mining'),
      readJson('/api/kas-price').catch(() => null),
      readJson('/api/zkas-price').catch(() => null),
    ])
      .then(([mining, quote, zkasQuote]) => {
        const hashrateHps = Number(mining.hashrateHps);
        const blockRewardKas = Number(mining.blockRewardKas);
        const priceUsd = Number(quote?.priceUsd);
        const zkasPriceUsd = Number(zkasQuote?.priceUsd);
        if (Number.isFinite(zkasPriceUsd) && zkasPriceUsd > 0) setZkasFallbackPrice(zkasPriceUsd);
        const hasMiningInputs = Number.isFinite(hashrateHps) && hashrateHps > 0
          && Number.isFinite(blockRewardKas) && blockRewardKas > 0;
        setKaspa({
          hashrateHps: hasMiningInputs ? hashrateHps : null,
          blockRewardKas: hasMiningInputs ? blockRewardKas : null,
          priceUsd: Number.isFinite(priceUsd) && priceUsd > 0 ? priceUsd : null,
          status: hasMiningInputs ? 'live' : 'unavailable',
          source: typeof mining.source === 'string' ? mining.source : null,
        });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setKaspa((current) => ({ ...current, status: 'unavailable' }));
      });

    return () => controller.abort();
  }, []);

  const entered = Number(minerHashrate);
  const minerHps = Number.isFinite(entered) && entered > 0 ? entered * SOLO_HASH_SCALES[hashUnit] : null;
  const networkHps = data.hashrate !== null && data.hashrate > 0 ? data.hashrate : null;
  const liveBps = data.bps !== null && data.bps > 0 ? data.bps : null;
  const grossReward = validNumber(data.reward);
  const payout = minerPayout(grossReward);
  const nextPayout = minerPayout(validNumber(data.nextReward));

  const shareFraction = minerHps !== null && networkHps !== null ? Math.min(1, minerHps / networkHps) : null;
  const sharePct = shareFraction === null ? null : shareFraction * 100;
  const expectedBlocksDay = shareFraction !== null && liveBps !== null ? shareFraction * liveBps * 86400 : null;
  const expectedSeconds = expectedBlocksDay !== null && expectedBlocksDay > 0 ? 86400 / expectedBlocksDay : null;
  const chance24h = expectedBlocksDay === null ? null : (1 - Math.exp(-expectedBlocksDay)) * 100;
  const chance7d = expectedBlocksDay === null ? null : (1 - Math.exp(-expectedBlocksDay * 7)) * 100;
  const expectedPayoutDay = expectedBlocksDay !== null && payout !== null ? expectedBlocksDay * payout : null;
  const zkasPriceUsd = data.priceUsd ?? zkasFallbackPrice;
  const expectedZkasUsdDay = expectedPayoutDay !== null && zkasPriceUsd !== null ? expectedPayoutDay * zkasPriceUsd : null;

  const kaspaShareFraction = minerHps !== null && kaspa.hashrateHps !== null && kaspa.hashrateHps > 0
    ? Math.min(1, minerHps / kaspa.hashrateHps)
    : null;
  const kaspaBlocksDay = kaspaShareFraction === null ? null : kaspaShareFraction * KASPA_BLOCKS_PER_SECOND * 86400;
  const expectedKasDay = kaspaBlocksDay !== null && kaspa.blockRewardKas !== null
    ? kaspaBlocksDay * kaspa.blockRewardKas
    : null;
  const expectedKasUsdDay = expectedKasDay !== null && kaspa.priceUsd !== null ? expectedKasDay * kaspa.priceUsd : null;
  const combinedUsdDay = expectedZkasUsdDay !== null && expectedKasUsdDay !== null
    ? expectedZkasUsdDay + expectedKasUsdDay
    : null;

  return (
    <section className="solo-mining-section">
      <section className="panel solo-mining-panel">
        <div className="panel-head">
          <div><span className="panel-icon"><Gauge size={20} /></span><h2>Solo mining intelligence</h2></div>
          <span className="range-chip">LOCAL CALCULATOR</span>
        </div>
        <p className="solo-intro">Estimate ZKAS solo-mining odds and potential merge-mined KAS rewards from live public network conditions. The calculator runs in this browser and does not connect to a wallet, worker or miner.</p>

        <label className="solo-hashrate-control">
          <span>Your hashrate</span>
          <div className="solo-input-wrap">
            <input inputMode="decimal" type="number" min="0" step="any" value={minerHashrate} onChange={(e) => setMinerHashrate(e.target.value)} aria-label="Your mining hashrate" />
            <select value={hashUnit} onChange={(e) => setHashUnit(e.target.value as SoloHashUnit)} aria-label="Hashrate unit">
              <option>GH/s</option><option>TH/s</option><option>PH/s</option>
            </select>
          </div>
        </label>

        <div className="solo-section-label">Estimated daily rewards</div>
        <div className="solo-earnings-grid">
          <div className="solo-earnings-card zkas">
            <span><i /> ZKAS · NATIVE</span>
            <b>{displayMiningEstimate(expectedPayoutDay, ' ZKAS')}</b>
            <strong>{displayUsd(expectedZkasUsdDay)} / day</strong>
            <small>Probability-weighted solo estimate, not a guaranteed daily payout.</small>
          </div>
          <div className="solo-earnings-card kas">
            <span><i /> KAS · THEORETICAL MERGE-MINED</span>
            <b>{kaspa.status === 'loading' ? 'Loading…' : displayMiningEstimate(expectedKasDay, ' KAS')}</b>
            <strong>{kaspa.status === 'loading' ? 'Live Kaspa inputs' : `${displayUsd(expectedKasUsdDay)} / day`}</strong>
            <small>Theoretical potential gross reward. Requires active KAS mining and a configured Kaspa payout address; pool fees may apply.</small>
          </div>
          <div className="solo-combined-value">
            <span>Estimated combined value</span>
            <b>{displayUsd(combinedUsdDay)} / day</b>
            <small>Statistical ZKAS + theoretical KAS value at currently reported USD prices—not guaranteed income.</small>
          </div>
        </div>

        <div className="solo-section-label">ZKAS block odds</div>
        <div className="solo-result-grid">
          <div><span>Average time to a block</span><b>{expectedSeconds === null ? '—' : duration(expectedSeconds)}</b><small>statistical average, not a countdown</small></div>
          <div><span>Chance ≥1 block in 24h</span><b>{displayMiningPercent(chance24h)}</b><small>Poisson estimate</small></div>
          <div><span>Expected blocks / day</span><b>{displayMiningEstimate(expectedBlocksDay)}</b><small>long-run expectation</small></div>
          <div><span>Estimated network share</span><b>{displayMiningPercent(sharePct)}</b><small>chosen hashrate ÷ ZKAS network estimate</small></div>
          <div><span>Chance ≥1 block in 7d</span><b>{displayMiningPercent(chance7d)}</b><small>Poisson estimate</small></div>
        </div>

        <div className="solo-section-label solo-supporting-label">Live calculation inputs</div>
        <div className="solo-controls solo-live-inputs">
          <div className="solo-live-condition"><span>ZKAS network hashrate</span><b>{displayHashrate(networkHps)}</b><small>public consensus work estimate</small></div>
          <div className="solo-live-condition"><span>ZKAS block flow</span><b>{liveBps === null ? '—' : `${fmt.format(liveBps)} BPS`}</b><small>observed public rate</small></div>
          <div className="solo-live-condition"><span>ZKAS difficulty</span><b>{displayNumber(data.difficulty, true)}</b><small>current consensus target difficulty</small></div>
          <div className="solo-live-condition"><span>ZKAS miner payout</span><b>{payout === null ? '—' : `${fmt.format(payout)} ZKAS`}</b><small>100% of gross block emission</small></div>
          <div className="solo-live-condition"><span>Kaspa network hashrate</span><b>{displayHashrate(kaspa.hashrateHps)}</b><small>{kaspa.status === 'unavailable' ? 'live Kaspa input unavailable' : (kaspa.source ?? 'public Kaspa network estimate')}</small></div>
          <div className="solo-live-condition"><span>Kaspa block reward</span><b>{kaspa.blockRewardKas === null ? '—' : `${displayMiningEstimate(kaspa.blockRewardKas)} KAS`}</b><small>current public reward per block</small></div>
          <div className="solo-live-condition"><span>Kaspa price</span><b>{displayUsd(kaspa.priceUsd)}</b><small>current public USD price</small></div>
        </div>

        <div className="solo-reward-strip">
          <div><span>ZKAS gross block emission</span><b>{grossReward === null ? '—' : `${fmt.format(grossReward)} ZKAS`}</b></div>
          <div><span>Miner payout (100%)</span><b>{payout === null ? '—' : `${fmt.format(payout)} ZKAS`}</b></div>
          <div><span>Development allocation (0%)</span><b>{grossReward === null ? '—' : `${fmt.format(developmentAllocation(grossReward) ?? 0)} ZKAS`}</b></div>
          <div><span>Next miner payout</span><b>{nextPayout === null ? '—' : `${fmt.format(nextPayout)} ZKAS`}</b><small>{data.nextReductionSeconds === null ? 'schedule unavailable' : `in ${countdown(data.nextReductionSeconds)}`}</small></div>
        </div>

        <p className="source-note"><ShieldCheck size={15} /> Estimates use live public ZKAS and Kaspa network inputs. Solo and merge-mining rewards remain statistical estimates: luck, uptime, rejected shares, pool rules and fees can change actual payouts.</p>
      </section>

      <section className="two-col solo-info-row">
        <section className="panel solo-mode-panel">
          <div className="panel-head"><div><span className="panel-icon"><GitMerge size={20} /></span><h2>Solo, solo-merged and pool mining</h2></div></div>
          <div className="solo-mode-grid">
            <div><b>Solo ZKas</b><span>Your own node/Stratum stack submits work. You receive the miner payout only when your own hashrate finds a valid ZKas block.</span></div>
            <div><b>Solo merged mining</b><span>Your own stack also uses Kaspa parent proof-of-work for ZKas AuxPoW. The same hashing work can participate in both chains while each chain still has its own validity target and reward event.</span></div>
            <div><b>Pool mining</b><span>A pool aggregates many miners and usually pays smaller, smoother rewards according to its payout method, fees and thresholds.</span></div>
          </div>
          <p className="source-note"><ShieldCheck size={15} /> Public payout attribution does not reliably identify whether a source is a solo miner, private group or public pool unless that identity is independently known.</p>
        </section>

        <section className="panel solo-checklist-panel">
          <div className="panel-head"><div><span className="panel-icon"><Server size={20} /></span><h2>Solo-mining readiness</h2></div><span className="range-chip">CHECKLIST</span></div>
          <div className="solo-checklist">
            <div><i>1</i><span><b>Synced ZKas node</b><small>Consensus and RPC must stay current before work is served or blocks are submitted.</small></span></div>
            <div><i>2</i><span><b>Kaspa parent-work source</b><small>Required when you want the merged-mining / AuxPoW path rather than ZKas-only work.</small></span></div>
            <div><i>3</i><span><b>Stratum bridge or solo gateway</b><small>ASICs need a mining endpoint that converts node work into the protocol the miner understands.</small></span></div>
            <div><i>4</i><span><b>Payout addresses configured</b><small>Verify both ZKas and Kaspa destinations before leaving a solo stack unattended.</small></span></div>
            <div><i>5</i><span><b>Healthy share flow</b><small>Accepted shares should continue increasing; invalid and stale shares should stay low.</small></span></div>
            <div><i>6</i><span><b>Block submission + uptime monitoring</b><small>Watch submission errors, node sync, bridge health and miner connectivity—not just displayed hashrate.</small></span></div>
          </div>
        </section>
      </section>
    </section>
  );
}
function MergedIntelligencePage({ data }: { data: DashboardData }) {
  return (
    <section className="page-stack">
      <section className="community-mining-tool">
        <div>
          <span className="community-tool-label">Community tool</span>
          <b>Kaspa + ZKAS mining calculator</b>
          <span>Estimate how much more you could earn by mining $KAS and $ZKAS together.</span>
        </div>
        <a href="https://zkas-mining.web.app" target="_blank" rel="noreferrer">Open calculator <ExternalLink size={16} /></a>
      </section>
      <div className="privacy-callout"><Gauge size={21} /><div><b>Mining estimates use live public inputs</b><span>The solo calculator uses the hashrate you enter and live public network estimates—it does not identify or monitor any specific miner.</span></div></div>

      <NativeMergedVisibility />
      <MiningDistributionPanel data={data} />
      <SoloMiningIntelligence data={data} />
      <section className="panel feature-panel"><div className="panel-head"><div><span className="panel-icon"><Server size={20} /></span><h2>Mining resources</h2></div><a className="secondary-link" href="https://services.zkas.info/earn/" target="_blank" rel="noreferrer">Official pool directory ↗</a></div><p className="feature-intro">Check each operator’s live status, pool fees, payout rules and connection instructions before mining.</p><div className="get-started-grid"><a href="https://mining-pool.zkas.info/" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Official ZKAS mining pool</b><small>Pool information and connection details.</small></a><a href="https://rkstratum.rustykaspa.org/bridges?mode=multicoin" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>RK-Stratum</b><small>Multicoin bridge directory.</small></a><a href="https://k1pool.com/pool/kaspa" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>K1Pool</b><small>Kaspa pool and merged-mining options.</small></a><a href="https://kekpool.com" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>KekPool</b><small>Pool setup and payout information.</small></a><a href="https://nushypool.com/zkas/stats" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>NushyPool</b><small>ZKAS pool statistics.</small></a><a href="/community-mining.html" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Community Solo & Rabid Mining</b><small>Existing Stream community pool telemetry.</small></a><a href="https://docs.zkas.info/docs/mining/" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Mining documentation</b><small>Official node and mining instructions.</small></a><a href="https://miningpoolstats.stream/zkas" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>MiningPoolStats</b><small>Independent pool tracking.</small></a><a href="https://www.hashrate.no/coins/zkas" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>hashrate.no</b><small>Mining estimates.</small></a><a href="https://whattomine.com/coins/482-zkas-kheavyhash" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>WhatToMine</b><small>Independent profitability estimates.</small></a><a href="https://minerstat.com/coin/ZKAS" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>minerstat</b><small>Mining statistics and estimates.</small></a></div></section>
    </section>
  );
}

function MergedClientSummary({ nodes }: { nodes: DashboardData['merged']['nodes'] }) {
  const groups = new Map<string, number>();
  nodes.forEach((n) => groups.set(n.userAgent || 'Unknown client', (groups.get(n.userAgent || 'Unknown client') || 0) + 1));
  const rows = [...groups.entries()].sort((a, b) => b[1] - a[1]);
  return (
    <section className="panel table-panel">
      <div className="panel-head"><div><span className="panel-icon"><Server size={20} /></span><h2>Co-located peer clients</h2></div><span className="range-chip">PUBLIC</span></div>
      <div className="table-scroll"><table><thead><tr><th>Client</th><th>Detected peers</th></tr></thead><tbody>
        {rows.map(([client, count]) => <tr key={client}><td><code className="soft-code">{client}</code></td><td>{count}</td></tr>)}
        {!rows.length && <tr><td colSpan={2} className="empty-cell">No client attribution available yet.</td></tr>}
      </tbody></table></div>
    </section>
  );
}

function MergedPeersTable({ nodes, ports, aggregateFound }: { nodes: DashboardData['merged']['nodes']; ports: number[]; aggregateFound: number | null }) {
  return (
    <section className="panel table-panel expanded">
      <div className="panel-head"><div><span className="panel-icon"><GitMerge size={20} /></span><h2>Visible co-location signals</h2></div><span className="privacy-chip"><ShieldCheck size={14} /> MASKED</span></div>
      <div className="table-scroll"><table><thead><tr><th>Peer</th><th>Country</th><th>Masked net</th><th>Probe</th><th>Kaspa co-location</th><th>Attributed blocks</th><th>Share</th><th>Confidence</th><th>Payout attribution</th></tr></thead><tbody>
        {nodes.map((n, i) => {
          const share = fractionPercent(n.attributionShare);
          const confidence = fractionPercent(n.attributionConfidence);
          const payout = (n.attributionAddresses ?? [])[0]?.address;
          return <tr key={`${n.id}-${i}`}><td><code className="soft-code">{short(n.id, 6)}</code></td><td>{n.countryName || n.countryCode || 'Unknown'}</td><td><code className="soft-code">{n.network || '—'}</code></td><td><span className="pill">{n.checked === null ? 'Waiting' : n.checked ? 'Checked' : 'Pending'}</span></td><td><span className={`pill ${n.kaspaDetected ? 'positive-pill' : ''}`}>{n.kaspaDetected ? 'Observed' : '—'}</span></td><td>{displayNumber(n.attributedBlocks, true)}</td><td>{share === null ? '—' : `${fmt.format(share)}%`}</td><td>{confidence === null ? '—' : `${fmt.format(confidence)}%`}</td><td><code className="soft-code">{payout ? short(payout, 8) : '—'}</code></td></tr>;
        })}
        {!nodes.length && <tr><td colSpan={9} className="empty-cell">{(aggregateFound ?? 0) > 0 ? `Aggregate scan reports ${displayNumber(aggregateFound)} co-located peers; per-peer match details are not published in this snapshot.` : 'Waiting for public merged-mining data.'}</td></tr>}
      </tbody></table></div>
      <p className="table-footnote">Kaspa ports scanned by the peer-probe backend: {ports.length ? ports.join(', ') : 'not reported'}. Attribution values come from the separate public block-observation pipeline; identical payout attributions can appear on multiple peer rows and are deduplicated in the share charts above.</p>
    </section>
  );
}

function NetworkHealthPage({ data, diffValues, txValues, pulseTimes, onOpenNodes }: { data: DashboardData; diffValues: Array<number | null>; txValues: Array<number | null>; pulseTimes: number[]; onOpenNodes: () => void }) {
  return (
    <section className="page-stack">
      <div className="privacy-callout"><Activity size={21} /><div><b>Observed health signals, not an authoritative global score</b><span>These metrics come from the public explorer vantage point and consensus data. They are intended to show changes and anomalies without claiming to see every node on the network.</span></div></div>
      <NetworkMap data={data.publicNodes} onOpenNodes={onOpenNodes} />
      <div className="metric-grid nodes-metrics health-metrics">
        <MetricCard icon={<Activity size={19} />} label="BPS" value={displayNumber(data.bps)} sub="15m block flow" accent />
        <MetricCard icon={<Gauge size={19} />} label="Hashrate" value={displayHashrate(data.hashrate)} sub="Consensus work estimate" />
        <MetricCard icon={<Gauge size={19} />} label="Difficulty" value={displayNumber(data.difficulty, true)} sub="Current difficulty" />
        <MetricCard icon={<Server size={19} />} label="Explorer-connected peers" value={displayNumber(data.relay.activePeers ?? data.nodes)} sub="Connected to the explorer node" />
        <MetricCard icon={<Boxes size={19} />} label="Tip hashes" value={displayNumber(data.relay.tipHashes)} sub="Consensus tips" />
        <MetricCard icon={<Database size={19} />} label="Mempool" value={displayNumber(data.mempool)} sub="Transactions waiting" />
      </div>
      <section className="two-col">
        <div className="panel"><div className="panel-head"><div><span className="panel-icon"><Gauge size={20} /></span><h2>Difficulty signal</h2></div><span className="range-chip">15M</span></div><SparkChart values={diffValues} labels={pulseTimes} height={240} /></div>
        <div className="panel"><div className="panel-head"><div><span className="panel-icon"><Waves size={20} /></span><h2>Transaction signal</h2></div><span className="range-chip">15M</span></div><SparkChart values={txValues} labels={pulseTimes} height={240} /></div>
      </section>
      <PublicNodeSummary data={data} onOpen={onOpenNodes} />
      <section className="two-col"><CountriesTable data={data} /><NodeClientSummary nodes={data.publicNodes.nodes} /></section>
    </section>
  );
}


type NetworkEvent = {
  key: string;
  title: string;
  detail: string;
  tone: 'info' | 'positive' | 'watch';
};

function percentMove(current: number | null, baseline: number | null) {
  if (current === null || baseline === null || baseline === 0) return null;
  return ((current - baseline) / baseline) * 100;
}

function signedPercent(value: number | null) {
  if (value === null) return '—';
  return `${value >= 0 ? '+' : ''}${fmt.format(value)}%`;
}

function buildNetworkEvents(data: DashboardData, history: HistorySnapshot[]): NetworkEvent[] {
  const now = Date.now();
  const lastHour = history.filter((row) => row.t >= now - 60 * 60 * 1000).sort((a, b) => a.t - b.t);
  const baseline = lastHour[0] ?? null;
  const groups = attributionGroups(data);
  const attributedNow = data.merged.attributionMatched ?? (groups.reduce((sum, row) => sum + row.blocks, 0) || null);
  const topShareNow = fractionPercent(groups[0]?.share ?? null);
  const currentNodes = validNumber(data.publicNodes.totals.nodes ?? data.nodes);
  const hashrateMove = percentMove(validNumber(data.hashrate), baseline?.hashrate ?? null);
  const nodeMove = baseline?.visibleNodes !== null && baseline?.visibleNodes !== undefined && currentNodes !== null
    ? currentNodes - baseline.visibleNodes
    : null;
  const attributedMove = baseline?.attributedBlocks !== null && baseline?.attributedBlocks !== undefined && attributedNow !== null
    ? attributedNow - baseline.attributedBlocks
    : null;
  const shareMove = baseline?.largestSharePct !== null && baseline?.largestSharePct !== undefined && topShareNow !== null
    ? topShareNow - baseline.largestSharePct
    : null;
  const events: NetworkEvent[] = [];

  if (data.nextReductionSeconds !== null && data.nextReductionSeconds <= 48 * 60 * 60) {
    const nextMiner = minerPayout(data.nextReward);
    events.push({
      key: 'reward-step',
      title: 'Emission step approaching',
      detail: `${countdown(data.nextReductionSeconds)} until the next gross reward of ${data.nextReward === null ? '—' : `${fmt.format(data.nextReward)} ZKAS`}${nextMiner === null ? '' : ` (${fmt.format(nextMiner)} ZKAS miner payout)`}.`,
      tone: data.nextReductionSeconds <= 6 * 60 * 60 ? 'watch' : 'info',
    });
  }

  if (hashrateMove !== null) {
    events.push({
      key: 'hashrate',
      title: `Network work ${Math.abs(hashrateMove) < 1 ? 'holding steady' : hashrateMove > 0 ? 'increased' : 'decreased'}`,
      detail: `${signedPercent(hashrateMove)} versus the earliest ZKAS.stream observer snapshot available in the last hour. Current estimate: ${displayHashrate(data.hashrate)}.`,
      tone: Math.abs(hashrateMove) >= 10 ? 'watch' : Math.abs(hashrateMove) < 1 ? 'positive' : 'info',
    });
  }

  if (nodeMove !== null) {
    events.push({
      key: 'nodes',
      title: nodeMove === 0 ? 'Visible peer set unchanged' : `Visible nodes ${nodeMove > 0 ? 'increased' : 'decreased'}`,
      detail: `${nodeMove > 0 ? '+' : ''}${nodeMove} from the earliest observer snapshot in the last hour; ${displayNumber(currentNodes)} visible now from the explorer vantage point.`,
      tone: Math.abs(nodeMove) >= 6 ? 'watch' : nodeMove === 0 ? 'positive' : 'info',
    });
  }

  if (attributedMove !== null) {
    events.push({
      key: 'attribution',
      title: attributedMove > 0 ? 'New merge-mining attribution observed' : 'Attribution total unchanged',
      detail: `${attributedMove > 0 ? '+' : ''}${displayNumber(attributedMove, true)} attributed blocks since the earliest observer snapshot in the last hour; ${displayNumber(attributedNow, true)} currently matched.`,
      tone: attributedMove > 0 ? 'positive' : 'info',
    });
  }

  if (shareMove !== null) {
    events.push({
      key: 'share',
      title: 'Largest observed attribution share moved',
      detail: `${shareMove >= 0 ? '+' : ''}${fmt.format(shareMove)} percentage points over the available last-hour observer window; largest observed share is ${topShareNow === null ? '—' : `${fmt.format(topShareNow)}%`}.`,
      tone: Math.abs(shareMove) >= 5 ? 'watch' : 'info',
    });
  }

  const scanSeconds = data.merged.scannedAt
    ? Math.max(0, Math.floor(Date.now() / 1000) - (data.merged.scannedAt > 10_000_000_000 ? Math.floor(data.merged.scannedAt / 1000) : data.merged.scannedAt))
    : null;
  if (scanSeconds !== null) {
    events.push({
      key: 'co-location',
      title: scanSeconds > 20 * 60 ? 'Peer co-location scan is aging' : 'Peer co-location scan current',
      detail: `${scanAge(data.merged.scannedAt)} · ${displayNumber(data.merged.found)} Kaspa co-located peers observed from ${displayNumber(data.merged.checked)} checked.`,
      tone: scanSeconds > 20 * 60 ? 'watch' : 'positive',
    });
  }

  const tipCount = data.relay.tipHashes;
  if (tipCount !== null) {
    events.push({
      key: 'tips',
      title: `${displayNumber(tipCount)} consensus tip${tipCount === 1 ? '' : 's'} visible`,
      detail: 'BlockDAG tips are a live consensus metric; multiple tips are normal on a DAG and are not automatically an error.',
      tone: 'info',
    });
  }

  if (data.mempool !== null) {
    events.push({
      key: 'mempool',
      title: data.mempool > 0 ? 'Transactions waiting in mempool' : 'Mempool currently clear',
      detail: `${displayNumber(data.mempool)} transaction${data.mempool === 1 ? '' : 's'} waiting at the public explorer node.`,
      tone: data.mempool > 25 ? 'watch' : 'info',
    });
  }

  return events.slice(0, 8);
}

function EventsPage({ data, history }: { data: DashboardData; history: HistorySnapshot[] }) {
  const events = useMemo(() => buildNetworkEvents(data, history), [data, history]);
  const recentBlocks = data.blocks.slice(0, 8);

  return (
    <section className="page-stack">
      <div className="privacy-callout">
        <Activity size={21} />
        <div>
          <b>Live event intelligence — stable public signals only</b>
          <span>
            This page tracks consensus, block flow, peer changes, merged-mining attribution and ZKAS.stream observer events.
            It intentionally does not reconstruct an animated live BlockDAG from intermittent block-relationship endpoints.
          </span>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div><span className="panel-icon"><Activity size={20} /></span><h2>Event intelligence</h2></div>
          <span className="range-chip">LIVE + OBSERVED</span>
        </div>
        <p className="source-note" style={{ marginTop: 0 }}>
          <ShieldCheck size={15} /> Events combine current consensus/public-API data with ZKAS.stream observer snapshots.
          They describe observed changes, not authoritative network-wide incidents.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginTop: 16 }}>
          {events.map((event) => <EventCard key={event.key} event={event} />)}
          {!events.length && <div className="empty-mini">Collecting enough observer data to describe network changes.</div>}
        </div>
      </section>

      <CoinGeckoZkasChart />

      <div className="metric-grid nodes-metrics">
        <MetricCard icon={<Boxes size={19} />} label="Recent public blocks" value={displayNumber(data.blocks.length)} sub="Latest explorer snapshot" accent />
        <MetricCard icon={<Network size={19} />} label="Consensus tips" value={displayNumber(data.relay.tipHashes)} sub="Current public node metric" />
        <MetricCard icon={<Activity size={19} />} label="BPS" value={displayNumber(data.bps)} sub="15m observed block flow" />
        <MetricCard icon={<Database size={19} />} label="Mempool" value={displayNumber(data.mempool)} sub="Transactions waiting" />
      </div>

      <section className="panel table-panel">
        <div className="panel-head">
          <div><span className="panel-icon"><Boxes size={20} /></span><h2>Recent public block activity</h2></div>
          <span className="live-mini"><i /> LIVE SNAPSHOT</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Hash</th><th>Age</th><th>DAA</th><th>Blue score</th><th>Txs</th><th>Difficulty</th></tr></thead>
            <tbody>
              {recentBlocks.map((block, index) => (
                <tr key={`${block.hash}-${index}`}>
                  <td><code className="soft-code">{short(block.hash, 8)}</code></td>
                  <td>{age(block.timestamp)}</td>
                  <td>{displayNumber(block.daaScore, true)}</td>
                  <td>{displayNumber(block.blueScore, true)}</td>
                  <td><span className="pill">{block.txCount}</span></td>
                  <td>{displayNumber(block.difficulty, true)}</td>
                </tr>
              ))}
              {!recentBlocks.length && <tr><td colSpan={6} className="empty-cell">Waiting for recent public block data.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="table-footnote">
          This is a stable recent-block snapshot, not a reconstructed live DAG. Parent relationships are intentionally omitted.
        </p>
      </section>
    </section>
  );
}

function EventCard({ event }: { event: NetworkEvent }) {
  const tone = event.tone === 'watch'
    ? { border: 'rgba(202, 139, 20, .35)', bg: 'rgba(202, 139, 20, .07)', dot: '#c58b18' }
    : event.tone === 'positive'
      ? { border: 'rgba(11, 158, 130, .35)', bg: 'rgba(11, 158, 130, .07)', dot: '#0b9e82' }
      : { border: 'rgba(105, 92, 255, .28)', bg: 'rgba(105, 92, 255, .05)', dot: '#6d5dfc' };
  return (
    <div style={{ border: `1px solid ${tone.border}`, background: tone.bg, borderRadius: 16, padding: '15px 16px', minHeight: 112 }}>
      <div style={{ display: 'flex', gap: 9, alignItems: 'center', marginBottom: 8 }}><i style={{ width: 8, height: 8, borderRadius: 999, background: tone.dot, display: 'block' }} /><b>{event.title}</b></div>
      <span style={{ display: 'block', opacity: .72, lineHeight: 1.45, fontSize: 13 }}>{event.detail}</span>
    </div>
  );
}

function HistoryPage({ data, history, range, onRange }: { data: DashboardData; history: HistorySnapshot[]; range: HistoryRange; onRange: (range: HistoryRange) => void }) {
  const genesis = useGenesisArchive();
  const genesisDays = genesis?.history?.daily ?? [];
  const cutoff = Date.now() - rangeMs(range);
  const rows = history.filter((row) => row.t >= cutoff);
  const first = rows[0] ?? null;
  const last = rows.at(-1) ?? null;
  const oldest = history[0]?.t ?? null;
  const sampleSpan = first && last ? Math.max(0, last.t - first.t) : 0;
  const pointsExpected = Math.max(1, Math.floor(rangeMs(range) / HISTORY_SAMPLE_MS));
  const coverage = Math.min(100, (rows.length / pointsExpected) * 100);
  const ranges: HistoryRange[] = ['1h', '24h', '7d', '30d'];

  const chainWork = (data.chainWorkHistory ?? []).filter((point) => point.time >= cutoff);
  const hashrateSeries = combinedChainSeries(
    rows.map((row) => ({ time: row.t, value: row.hashrate })),
    chainWork.map((point) => ({ time: point.time, value: point.hashrate })),
    cutoff,
  );
  const difficultySeries = combinedChainSeries(
    rows.map((row) => ({ time: row.t, value: row.difficulty })),
    chainWork.map((point) => ({ time: point.time, value: point.difficulty })),
    cutoff,
  );

  const hashrateDelta = seriesDelta(hashrateSeries);
  const difficultyDelta = seriesDelta(difficultySeries);
  const nodesDelta = deltaAbsolute(first?.visibleNodes ?? null, last?.visibleNodes ?? null);
  const attributedDelta = deltaAbsolute(first?.attributedBlocks ?? null, last?.attributedBlocks ?? null);
  const shareDelta = deltaAbsolute(first?.largestSharePct ?? null, last?.largestSharePct ?? null);
  const coLocationDelta = deltaAbsolute(first?.coLocationPct ?? null, last?.coLocationPct ?? null);
  const chainSpan = Math.max(seriesSpan(hashrateSeries), seriesSpan(difficultySeries));
  const chainSamples = Math.max(hashrateSeries.length, difficultySeries.length);
  const latestHashrate = hashrateSeries.at(-1)?.value ?? last?.hashrate ?? null;
  const latestDifficulty = difficultySeries.at(-1)?.value ?? last?.difficulty ?? null;
  const observerStarted = oldest ? dateStamp(oldest) : 'Not started';

  return (
    <section className="page-stack history-page">
      <div className="privacy-callout"><History size={21} /><div><b>Historical intelligence, with source boundaries</b><span>Chain-reconstructable work data and observer-only network data are kept separate. ZKAS.stream never invents peer, geography, attribution or co-location history from before it was actually observed.</span></div></div>

      <section className="two-col">
        <div className="privacy-callout">
          <TrendingUp size={21} />
          <div><b>CHAIN-WORK BACKFILL · HASHRATE + DIFFICULTY</b><span>The public explorer provides roughly 24 hours of selected-parent work data. The verified node archive separately covers public mining payouts and shielded activity from genesis; it does not contain historical difficulty or hashrate.</span></div>
        </div>
        <div className="privacy-callout">
          <Network size={21} />
          <div><b>OBSERVER HISTORY · TRACKING BEGAN {observerStarted.toUpperCase()}</b><span>Visible nodes, countries, mining attribution, confidence and Kaspa co-location are observations from an explorer vantage point. Their history begins when ZKAS.stream recorded them and is not retroactively fabricated.</span></div>
        </div>
      </section>

      <section className="panel genesis-archive-panel">
        <div className="panel-head">
          <div><span className="panel-icon"><Database size={20} /></span><h2>Verified genesis archive</h2></div>
          <span className={`range-chip ${genesis?.source.historyComplete ? 'genesis-verified' : ''}`}>{genesis?.source.historyComplete ? '100% COVERAGE' : 'AWAITING DATA'}</span>
        </div>
        <div className="merge-stats node-stats">
          <div><span>Selected-chain blocks</span><b>{displayNumber(genesis?.totals.blocks ?? null, true)}</b></div>
          <div><span>Payout destinations</span><b>{displayNumber(genesis?.totals.addresses ?? null, true)}</b></div>
          <div><span>Public mining payouts</span><b>{genesis ? `${displayNumber(genesis.totals.zkasMined, true)} ZKAS` : '—'}</b></div>
          <div><span>Indexed through DAA</span><b>{displayNumber(genesis?.indexedThroughDaaScore ?? null, true)}</b></div>
        </div>
        {genesisDays.length > 0 ? <section className="two-col history-charts genesis-charts single-chart">
          <HistoryChart title="Selected-chain blocks · daily" chip="GENESIS ARCHIVE" values={genesisDays.map((day) => day.blocks)} labels={genesisDays.map((day) => day.time)} />
        </section> : <p className="genesis-awaiting">The current ranking remains available. Genesis charts will appear after the upgraded Windows indexer completes its next verified upload.</p>}
        <p className="source-note"><ShieldCheck size={15} /> Reconstructed from the node’s verified selected-chain shielded scan archive from DAA 0 through a frozen checkpoint. Only aggregate public consensus data is uploaded; the node RPC remains private.</p>
      </section>

      <MiningPayoutRanking />

      <section className="panel history-toolbar">
        <div>
          <span className="eyebrow">TIME RANGE</span>
          <h2>{range.toUpperCase()} intelligence</h2>
          <p>
            {rows.length >= 2 ? `${rows.length} observer snapshots · ${duration(sampleSpan / 1000)} observed span` : 'Observer history is still collecting.'}
            {chainSamples >= 2 ? ` · ${chainSamples} chain-work samples · ${duration(chainSpan / 1000)} chain span` : ''}
          </p>
        </div>
        <div className="history-range-tabs">
          {ranges.map((value) => <button key={value} className={range === value ? 'active' : ''} onClick={() => onRange(value)}>{value.toUpperCase()}</button>)}
        </div>
      </section>

      <div className="metric-grid history-metrics">
        <HistoryMetric icon={<Gauge size={19} />} label="Hashrate" value={displayHashrate(latestHashrate)} delta={hashrateDelta === null ? 'Chain history loading' : `${signed(hashrateDelta)} · chain-derived`} />
        <HistoryMetric icon={<Gauge size={19} />} label="Difficulty" value={displayNumber(latestDifficulty, true)} delta={difficultyDelta === null ? 'Chain history loading' : `${signed(difficultyDelta)} · chain-derived`} />
        <HistoryMetric icon={<Network size={19} />} label="Visible nodes" value={displayNumber(last?.visibleNodes ?? null)} delta={signed(nodesDelta, '')} />
        <HistoryMetric icon={<GitMerge size={19} />} label="Attributed blocks" value={displayNumber(last?.attributedBlocks ?? null, true)} delta={signed(attributedDelta, '')} />
        <HistoryMetric icon={<Zap size={19} />} label="Observable co-location" value={last?.coLocationPct === null || last?.coLocationPct === undefined ? '—' : `${fmt.format(last.coLocationPct)}%`} delta={coLocationDelta === null ? 'Collecting observer history' : `${signed(coLocationDelta, '')} pts`} />
        <HistoryMetric icon={<Server size={19} />} label="Co-located peers" value={displayNumber(last?.coLocatedPeers ?? null)} delta={last?.peersChecked ? `${displayNumber(last.coLocatedPeers)} of ${displayNumber(last.peersChecked)} checked · observer history` : 'Observer history'} />
      </div>

      <section className="two-col history-charts">
        <HistoryChart title="Network hashrate · chain backfill" chip={range.toUpperCase()} values={hashrateSeries.map((point) => point.value)} labels={hashrateSeries.map((point) => point.time)} />
        <HistoryChart title="Difficulty · chain backfill" chip={range.toUpperCase()} values={difficultySeries.map((point) => point.value)} labels={difficultySeries.map((point) => point.time)} />
        <HistoryChart title="Visible nodes · observer history" chip={range.toUpperCase()} values={rows.map((row) => row.visibleNodes)} labels={rows.map((row) => row.t)} />
        <HistoryChart title="Largest attributed share · observer history" chip={range.toUpperCase()} values={rows.map((row) => row.largestSharePct)} labels={rows.map((row) => row.t)} />
        <HistoryChart title="Observable co-location · observer history" chip={range.toUpperCase()} values={rows.map((row) => row.coLocationPct)} labels={rows.map((row) => row.t)} />
        <HistoryChart title="Attributed blocks · observer history" chip={range.toUpperCase()} values={rows.map((row) => row.attributedBlocks)} labels={rows.map((row) => row.t)} />
      </section>

      <section className="panel history-storage">
        <div className="panel-head"><div><span className="panel-icon"><Database size={20} /></span><h2>History source status</h2></div><span className="range-chip">HYBRID</span></div>
        <div className="merge-stats node-stats">
          <div><span>Observer snapshots</span><b>{displayNumber(history.length)}</b></div>
          <div><span>Observer tracking since</span><b>{oldest ? dateStamp(oldest) : 'Just started'}</b></div>
          <div><span>Chain-work samples</span><b>{displayNumber((data.chainWorkHistory ?? []).length)}</b></div>
          <div><span>Chain backfill span</span><b>{chainSpan > 0 ? duration(chainSpan / 1000) : 'Loading'}</b></div>
          <div><span>Genesis archive</span><b>{genesis?.source.historyComplete ? 'Verified' : 'Awaiting upload'}</b></div>
          <div><span>Genesis archive blocks</span><b>{displayNumber(genesis?.totals.blocks ?? null, true)}</b></div>
          <div><span>Observer coverage</span><b>{rows.length ? `${fmt.format(coverage)}%` : '0%'}</b></div>
          <div><span>Local retention</span><b>30 days</b></div>
        </div>
        <p className="source-note"><ShieldCheck size={15} /> Coverage differs by source: payout and aggregate shielded history can be verified from genesis; difficulty and hashrate backfill currently cover roughly 24 hours; observer-only peer, geography and attribution metrics begin when ZKAS.stream recorded them.</p>
      </section>
    </section>
  );
}

function HistoryMetric({ icon, label, value, delta }: { icon: ReactNode; label: string; value: string; delta: string }) {
  return (
    <section className="panel history-metric">
      <div className="history-metric-label"><span>{icon}</span><b>{label}</b></div>
      <strong>{value}</strong>
      <small>{delta}</small>
    </section>
  );
}

function HistoryChart({ title, chip, values, labels }: { title: string; chip: string; values: Array<number | null>; labels: number[] }) {
  return (
    <section className="panel">
      <div className="panel-head"><div><span className="panel-icon"><TrendingUp size={20} /></span><h2>{title}</h2></div><span className="range-chip">{chip}</span></div>
      <SparkChart values={values} labels={labels} height={230} />
    </section>
  );
}

function SupplyPrivacyPage({ data, history, range, onRange }: { data: DashboardData; history: HistorySnapshot[]; range: HistoryRange; onRange: (range: HistoryRange) => void }) {
  const genesis = useGenesisArchive();
  const genesisDays = genesis?.history?.daily ?? [];
  const genesisTotals = genesis?.history?.totals ?? null;
  const cutoff = Date.now() - rangeMs(range);
  const rows = history.filter((row) => row.t >= cutoff);
  const first = rows[0];
  const last = rows.at(-1);
  const ranges: HistoryRange[] = ['1h', '24h', '7d', '30d'];

  const supplyDelta = first?.supply != null && last?.supply != null ? last.supply - first.supply : null;
  const notesDelta = first?.shieldedNotes != null && last?.shieldedNotes != null && last.shieldedNotes >= first.shieldedNotes ? last.shieldedNotes - first.shieldedNotes : null;
  const nullifierReset = first?.nullifiers != null && last?.nullifiers != null && last.nullifiers < first.nullifiers;
  const nullifierDelta = first?.nullifiers != null && last?.nullifiers != null && !nullifierReset ? last.nullifiers - first.nullifiers : null;

  return (
    <section className="page-stack">
      <div className="privacy-callout"><ShieldCheck size={21} /><div><b>Supply intelligence without a rich list</b><span>ZKas is shielded by design. This page reports public consensus supply, reward schedule and aggregate shielded-pool activity without claiming to identify holders, balances, senders, recipients or transfer amounts.</span></div></div>

      <div className="history-range-tabs">
        {ranges.map((item) => <button key={item} className={range === item ? 'on' : ''} onClick={() => onRange(item)}>{item.toUpperCase()}</button>)}
      </div>

      <div className="metric-grid nodes-metrics">
        <MetricCard icon={<Coins size={19} />} label="Circulating supply" value={displayNumber(data.supply, true)} sub={supplyDelta === null ? 'Consensus-derived issued supply' : `${signed(supplyDelta, ' ZKAS')} in selected observer window`} />
        <MetricCard icon={<LockKeyhole size={19} />} label="Shielded notes" value={displayNumber(data.shieldedNotes, true)} sub={notesDelta === null ? 'Backend-observed aggregate' : `+${displayNumber(notesDelta, true)} in selected window`} />
        <MetricCard icon={<LockKeyhole size={19} />} label="Nullifiers / spends" value={displayNumber(data.nullifiers, true)} sub={nullifierReset ? 'Backend counter reset observed' : nullifierDelta === null ? 'Backend-observed aggregate' : `+${displayNumber(nullifierDelta, true)} in selected window`} />
        <MetricCard icon={<Database size={19} />} label="Cumulative shielded issuance" value={displayNumber(data.shieldedValue ?? data.supply, true)} sub="Consensus-derived aggregate · not wallet balances" />
      </div>

      <section className="panel genesis-archive-panel">
        <div className="panel-head">
          <div><span className="panel-icon"><Database size={20} /></span><h2>All-time aggregate shielded history</h2></div>
          <span className={`range-chip ${genesis?.source.historyComplete ? 'genesis-verified' : ''}`}>{genesis?.source.historyComplete ? 'GENESIS VERIFIED' : 'AWAITING DATA'}</span>
        </div>
        <div className="merge-stats node-stats">
          <div><span>Public coinbase issuance</span><b>{genesisTotals ? `${displayNumber(genesisTotals.coinbaseZkas, true)} ZKAS` : '—'}</b></div>
          <div><span>Note commitments</span><b>{displayNumber(genesisTotals?.noteCommitments ?? null, true)}</b></div>
          <div><span>Nullifiers</span><b>{displayNumber(genesisTotals?.nullifiers ?? null, true)}</b></div>
          <div><span>Shielded transactions</span><b>{displayNumber(genesisTotals?.shieldedTransactions ?? null, true)}</b></div>
        </div>
        {genesisDays.length > 0 ? <section className="two-col history-charts genesis-charts">
          <HistoryChart title="Public coinbase issuance · cumulative" chip="ALL TIME" values={genesisDays.map((day) => day.cumulativeCoinbaseZkas)} labels={genesisDays.map((day) => day.time)} />
          <HistoryChart title="Shielded actions · daily" chip="ALL TIME" values={genesisDays.map((day) => day.shieldedActions)} labels={genesisDays.map((day) => day.time)} />
          <HistoryChart title="Note commitments · daily" chip="ALL TIME" values={genesisDays.map((day) => day.noteCommitments)} labels={genesisDays.map((day) => day.time)} />
          <HistoryChart title="Payout destinations · cumulative" chip="ALL TIME" values={genesisDays.map((day) => day.payoutAddresses)} labels={genesisDays.map((day) => day.time)} />
        </section> : <p className="genesis-awaiting">All-time charts will appear after the upgraded Windows indexer completes its first schema-v2 upload.</p>}
        <p className="source-note"><ShieldCheck size={15} /> These are network aggregates reconstructed from public compact history. They do not reveal senders, recipients, transfer amounts, wallet balances, or current holders.</p>
      </section>

      <section className="two-col">
        <div className="panel">
          <div className="panel-head"><div><span className="panel-icon"><TrendingUp size={20} /></span><h2>Supply growth · observer history</h2></div><span className="range-chip">{range.toUpperCase()}</span></div>
          <HistoryChart title="Circulating ZKAS" chip="CONSENSUS SUPPLY" values={rows.map((row) => row.supply ?? null)} labels={rows.map((row) => row.t)} />
        </div>
        <div className="panel">
          <div className="panel-head"><div><span className="panel-icon"><LockKeyhole size={20} /></span><h2>Shielded activity · observer history</h2></div><span className="range-chip">{range.toUpperCase()}</span></div>
          <HistoryChart title="Shielded notes" chip="AGGREGATE" values={rows.map((row) => row.shieldedNotes ?? null)} labels={rows.map((row) => row.t)} />
          <HistoryChart title="Nullifiers / spends" chip="AGGREGATE" values={rows.map((row) => row.nullifiers ?? null)} labels={rows.map((row) => row.t)} />
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><div><span className="panel-icon"><TimerReset size={20} /></span><h2>Emission schedule</h2></div><span className="range-chip">CONSENSUS</span></div>
        <div className="merge-stats node-stats">
          <div><span>Gross block emission</span><b>{data.reward === null ? '—' : `${displayNumber(data.reward)} ZKAS`}</b></div>
          <div><span>Miner payout (100%)</span><b>{minerPayout(data.reward) === null ? '—' : `${displayNumber(minerPayout(data.reward))} ZKAS`}</b></div>
          <div><span>Development allocation (0%)</span><b>{developmentAllocation(data.reward) === null ? '—' : `${displayNumber(developmentAllocation(data.reward))} ZKAS`}</b></div>
          <div><span>Next gross emission</span><b>{data.nextReward === null ? '—' : `${displayNumber(data.nextReward)} ZKAS`}</b></div>
          <div><span>Next miner payout</span><b>{minerPayout(data.nextReward) === null ? '—' : `${displayNumber(minerPayout(data.nextReward))} ZKAS`}</b></div>
          <div><span>Next reduction</span><b>{countdown(data.nextReductionSeconds)}</b></div>
          <div><span>DAA score</span><b>{displayNumber(data.daaScore, true)}</b></div>
          <div><span>Archive coverage</span><b>{genesis?.source.historyComplete && genesis.source.historyFromDaaScore === 0 ? 'Genesis → checkpoint' : 'Awaiting verified upload'}</b></div>
        </div>
        <p className="source-note"><ShieldCheck size={15} /> Rewards decline smoothly, approximately halving every three months until a 6 ZKAS floor around month 10, followed by a 0.6 ZKAS perpetual tail around month 24. Live reward and reduction values come from the public ZKAS consensus/explorer API. No fixed maximum supply.</p>
      </section>

      <section className="panel feature-panel">
        <div className="panel-head">
          <div><span className="panel-icon"><LockKeyhole size={20} /></span><h2>Selective disclosure</h2></div>
          <a className="secondary-link" href="https://zkas.info/whitepaper.html" target="_blank" rel="noreferrer">Privacy design ↗</a>
        </div>
        <p className="feature-intro">ZKAS keeps payments private by default while viewing keys allow an owner to reveal only the access needed for accounting, auditing or compliance.</p>
        <div className="key-grid">
          <div><span>Spending key</span><b>Controls funds</b><small>Keep private. This is the authority that can spend.</small></div>
          <div><span>Full viewing key</span><b>Broad wallet visibility</b><small>Can disclose wallet activity without granting spend authority.</small></div>
          <div><span>Incoming viewing key</span><b>Incoming visibility</b><small>Provides narrower access to received-payment information.</small></div>
          <div><span>Outgoing viewing key</span><b>Outgoing visibility</b><small>Provides narrower access to sent-payment information.</small></div>
        </div>
        <p className="source-note"><ShieldCheck size={15} /> Viewing keys do not authorize spending, but they can reveal private financial information. Share them only intentionally. A single-payment disclosure is a narrower alternative when supported; do not share your recovery phrase.</p>
      </section>

      <div className="reference-callout">
        <div><span className="eyebrow">PRIVACY BOUNDARY</span><h2>What this page intentionally cannot show</h2><p>Top holders, richest wallets, wallet concentration and individual address balances are not inferred. The public explorer backend does not expose a transparent rich-list dataset for the shielded-by-default chain.</p></div>
      </div>
    </section>
  );
}

function ReferencePage({ data, txs, onSelect }: { data: DashboardData; txs: Array<TxRow & { blockHash: string; timestamp: number }>; onSelect: (value: string) => void }) {
  const hasShielded = data.shieldedNotes !== null || data.nullifiers !== null || data.stateRoot !== null;
  return (
    <section className="page-stack">
      <div className="reference-callout">
        <div><span className="eyebrow">SUPPORTING REFERENCE</span><h2>Chain information in one place</h2><p>Useful ZKas chain facts stay here for convenience. ZKAS.stream does not try to duplicate every explorer feature.</p></div>
        <a className="secondary-link" href="https://explorer.zkas.info" target="_blank" rel="noreferrer">Open official ZKas Explorer ↗</a>
      </div>

      <section className="panel feature-panel">
        <div className="panel-head">
          <div><span className="panel-icon"><ShieldCheck size={20} /></span><h2>Fair-launch proof</h2></div>
          <a className="secondary-link" href="https://zkas.info/fair-launch/" target="_blank" rel="noreferrer">Verify fair launch ↗</a>
        </div>
        <div className="proof-grid">
          <div><span>NO PREMINE</span><b>Genesis coinbase is provably unspendable</b><small>The nominal 1 ZKAS genesis output was sent to a one-byte <code>OP_FALSE</code> script, so it cannot be spent.</small></div>
          <div><span>PUBLIC ANCHOR</span><b>Genesis anchored to Bitcoin</b><small>The genesis construction commits to Bitcoin block 959,713, providing a public timestamp reference.</small></div>
        </div>
      </section>

      <section className="panel feature-panel">
        <div className="panel-head">
          <div><span className="panel-icon"><TimerReset size={20} /></span><h2>ZKAS tokenomics timeline</h2></div>
          <a className="secondary-link" href="https://zkas.info/whitepaper.html" target="_blank" rel="noreferrer">Verify in whitepaper ↗</a>
        </div>
        <p className="feature-intro">ZKAS launched with a front-loaded proof-of-work schedule. The reward declines smoothly from genesis, approximately halving every three months, until it reaches the two-step tail. These are illustrative milestones; live reward and next reduction are consensus-derived.</p>
        <div className="tokenomics-timeline">
          <div><span>Launch</span><b>60 ZKAS / block</b><small>Historical launch split: 57 miner · 3 development; ended with ZKrise</small></div>
          <div><span>Month 3</span><b>30 ZKAS / block</b><small>Approximate three-month milestone</small></div>
          <div><span>Month 6</span><b>15 ZKAS / block</b><small>Approximate six-month milestone</small></div>
          <div><span>About month 10</span><b>6 ZKAS / block</b><small>First tail-emission floor begins</small></div>
          <div><span>Month 24 onward</span><b>0.6 ZKAS / block</b><small>Permanent tail · about 18.9M ZKAS yearly</small></div>
        </div>
        <p className="source-note"><ShieldCheck size={15} /> ZKAS has no fixed maximum supply. The permanent tail emission is designed to continue funding proof-of-work security.</p>
      </section>

      <section className="panel feature-panel">
        <div className="panel-head">
          <div><span className="panel-icon"><Link2 size={20} /></span><h2>Get started with ZKAS</h2></div>
          <a className="secondary-link" href="https://services.zkas.info" target="_blank" rel="noreferrer">All official services ↗</a>
        </div>
        <div className="get-started-grid">
          <a href="https://zkas.info/downloads/" target="_blank" rel="noreferrer"><span className="status-badge live">OFFICIAL DOWNLOAD</span><b>ZKAS Wallet</b><small>Download the current self-custody wallet from the official downloads page.</small></a>
          <a href="https://zkas.info/paper-wallet.html" target="_blank" rel="noreferrer"><span className="status-badge live">OFFLINE OPTION</span><b>Paper Wallet</b><small>Generate a shielded address and seed locally for offline storage.</small></a>
          <a href="https://services.zkas.info" target="_blank" rel="noreferrer"><span className="status-badge live">LIVE OPTIONS</span><b>Mining Pools</b><small>Compare the official directory of ZKAS-compatible pools and payout options.</small></a>
          <a href="https://nushypool.com/zkas/stats" target="_blank" rel="noreferrer"><span className="status-badge live">LIVE OPTIONS</span><b>NushyPool</b><small>Mining Pools</small></a>
          <a href="https://docs.zkas.info" target="_blank" rel="noreferrer"><span className="status-badge live">SELF-HOSTED</span><b>Node & Solo Mining</b><small>Use the official node, wallet-daemon and solo-mining instructions.</small></a>
          <a href="https://docs.zkas.info" target="_blank" rel="noreferrer"><span className="status-badge live">OFFICIAL DOCS</span><b>Developer Tools</b><small>Find the SDK, protocol reference and merchant integration guides.</small></a>
          <a href="https://zkas.info/legal/zkas-legal-position-draft-v2.pdf" target="_blank" rel="noreferrer"><span className="status-badge roadmap">DRAFT V2</span><b>Legal Position Memorandum</b><small>Read the project’s August 29, 2026 draft—not final legal advice.</small></a>
        </div>
      </section>

<section className="panel feature-panel"><div className="panel-head"><div><span className="panel-icon"><Download size={20} /></span><h2>Official software &amp; checksums</h2></div><a className="secondary-link" href="https://zkas.info/downloads/" target="_blank" rel="noreferrer">All downloads ↗</a></div><p className="feature-intro">Latest releases verified December 18, 2026. Check the official page for newer versions and verify the SHA-256 checksum before installing. These are separate from Stream Wallet’s community beta.</p><div className="get-started-grid"><a href="https://zkas.info/downloads/wallet/" target="_blank" rel="noreferrer"><span className="status-badge live">OFFICIAL</span><b>ZKAS Wallet v1.0.54</b><small>Android, Windows, macOS and Linux; browser wallet separately available.</small></a><a href="https://zkas.info/downloads/node/" target="_blank" rel="noreferrer"><span className="status-badge live">OFFICIAL</span><b>ZKAS Node v1.0.14</b><small>Mainnet requires v1.0.11 or newer. Use the newest supported release.</small></a><a href="https://zkas.info/downloads/bridge/" target="_blank" rel="noreferrer"><span className="status-badge live">OFFICIAL</span><b>Mining bridge v1.0.12</b><small>Linux, Windows and macOS; official checksums.</small></a><a href="https://wallet.zkas.info/" target="_blank" rel="noreferrer"><span className="status-badge live">OFFICIAL</span><b>Official browser wallet</b><small>Browser-based wallet, including iPhone access.</small></a><a href="https://zkas.info/wallet" target="_blank" rel="noreferrer"><span className="status-badge live">OFFICIAL</span><b>Verify wallet downloads</b><small>Local file fingerprint comparison without upload.</small></a><a href="https://zkas.info/downloads/node/1.0.14/CHANGELOG.md" target="_blank" rel="noreferrer"><span className="status-badge live">OFFICIAL</span><b>Node release notes</b><small>Official changelog for v1.0.14.</small></a></div></section>
<section className="panel feature-panel"><div className="panel-head"><div><span className="panel-icon"><CodeXml size={20} /></span><h2>Developer &amp; merchant resources</h2></div><a className="secondary-link" href="https://zkas.info/code" target="_blank" rel="noreferrer">Official Radicle source ↗</a></div><div className="get-started-grid"><a href="https://zkas.info/code/rusty" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Node and wallet daemon</b><small>Canonical node source and wallet service.</small></a><a href="https://zkas.info/code/wallet" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Wallet source</b><small>Official reference wallet.</small></a><a href="https://zkas.info/code/signer" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Signer</b><small>Device-local signing code.</small></a><a href="https://zkas.info/code/sdk" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>SDK</b><small>TypeScript integration library.</small></a><a href="https://docs.zkas.info/docs/integrate/" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Integration guides</b><small>Wallet, exchange, merchant and authenticated app-data integration.</small></a><a href="https://zkas.info/code/gateway" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Payment gateway</b><small>Invoices, webhooks and WooCommerce.</small></a><a href="https://zkas.info/code/btcpay" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>BTCPay Server</b><small>Official plugin source.</small></a><a href="https://ai-uncensored.online/" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>AI Uncensored</b><small>Third-party service listed as accepting ZKAS by the project.</small></a><a href="https://zkas.info/verify/" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Asset verification</b><small>Native Layer-1 coin, 8 decimals; no token contract.</small></a><a href="https://zkas.info/blogs" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Project blog</b><small>Official releases and updates.</small></a><a href="https://docs.zkas.info/docs/limits/" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>Protocol capabilities and limits</b><small>No base-layer VM or native second asset; several new primitives are not released.</small></a><a href="https://zkas.io/#obsidian" target="_blank" rel="noreferrer"><span className="status-badge live">RESOURCE</span><b>ZKAS.io Obsidian learning guide</b><small>Community beginner-oriented explanation.</small></a></div></section>
<section className="panel feature-panel"><div className="panel-head"><div><span className="panel-icon"><History size={20} /></span><h2>Network upgrade timeline</h2></div></div><div className="roadmap-grid"><div><span className="status-badge live">LIVE</span><b>Mainnet · July 26, 2026</b><ul><li>Mandatory Orchard payments and merged mining.</li><li>ZKrise · DAA 6,983,500: development share ended; 100% subsidy to miners.</li></ul></div><div><span className="status-badge roadmap">NOT ACTIVATED</span><b>Obsidian</b><ul><li>Hash-based payment proofs and signatures; no confirmed activation date.</li><li>Ledger Summary is planned separately after activation.</li></ul></div></div><p className="source-note"><a href="https://zkas.info/obsidian" target="_blank" rel="noreferrer">Official Obsidian status ↗</a> · <a href="https://zkas.info/fair-launch/" target="_blank" rel="noreferrer">Fair-launch and ZKrise history ↗</a></p></section>
      <section className="panel feature-panel">
        <div className="panel-head">
          <div><span className="panel-icon"><Activity size={20} /></span><h2>Development & security status</h2></div>
          <span className="range-chip">OFFICIAL ROADMAP</span>
        </div>
        <div className="roadmap-grid">
          <div><span className="status-badge live">LIVE</span><b>Available today</b><ul><li>Mandatory Orchard shielded transfers (not post-quantum)</li><li>Native and Kaspa merged mining</li><li>Wallet, explorer, merchant integrations and payment disclosure</li><li>ZKrise: miners receive the entire subsidy</li></ul></div>
          <div><span className="status-badge roadmap">ROADMAP · NOT LIVE</span><b>Still in development</b><ul><li>Obsidian hash-based payment upgrade: built, not activated</li><li>Ledger Summary: optional, planned after Obsidian</li><li>Independent security audit and expanded light-client infrastructure</li><li>Threshold signing, swaps and private programmability remain development work</li></ul></div>
        </div>
        <p className="source-note"><ShieldCheck size={15} /> Roadmap items are shown as future work, not as completed capabilities. Status follows the official whitepapers and services directory. <a href="https://docs.zkas.info/docs/limits/" target="_blank" rel="noreferrer">Status &amp; limits ↗</a> · <a href="#obsidian">Obsidian technical guide →</a></p>
      </section>

      <div className="metric-grid nodes-metrics">
        {data.supply !== null && <MetricCard icon={<Coins size={19} />} label="Circulating" value={displayNumber(data.supply, true)} sub="ZKAS issued" />}
        {data.reward !== null && <MetricCard icon={<CircleDollarSign size={19} />} label="Gross emission" value={`${displayNumber(data.reward)} ZKAS`} sub="Per block" />}
        {data.reward !== null && <MetricCard icon={<Coins size={19} />} label="Miner payout" value={`${displayNumber(minerPayout(data.reward))} ZKAS`} sub="100% of gross block emission" />}
        {data.nextReductionSeconds !== null && <MetricCard icon={<TimerReset size={19} />} label="Next reduction" value={countdown(data.nextReductionSeconds)} sub={data.nextReward === null ? 'Consensus schedule' : `Next gross ${displayNumber(data.nextReward)} · miner ${displayNumber(minerPayout(data.nextReward))} ZKAS`} />}
        {data.blockCount !== null && <MetricCard icon={<Boxes size={19} />} label="Blocks" value={displayNumber(data.blockCount, true)} sub="Observed chain total" />}
        {data.txCount !== null && <MetricCard icon={<Activity size={19} />} label="Transactions" value={displayNumber(data.txCount, true)} sub="Public aggregate" />}
        {data.shieldedNotes !== null && <MetricCard icon={<LockKeyhole size={19} />} label="Shielded notes" value={displayNumber(data.shieldedNotes, true)} sub="Notes minted" />}
        {data.nullifiers !== null && <MetricCard icon={<LockKeyhole size={19} />} label="Nullifiers" value={displayNumber(data.nullifiers, true)} sub="Shielded spends" />}
        {data.daaScore !== null && <MetricCard icon={<Boxes size={19} />} label="DAA score" value={displayNumber(data.daaScore, true)} sub="Consensus progress" />}
      </div>
      <p className="source-note"><ShieldCheck size={15} /> Reference cards appear only when the public API reports that field. Last good values are retained across short endpoint misses instead of flashing unavailable data.</p>
      <section className="two-col tables-row"><BlocksTable blocks={data.blocks.slice(0, 10)} onSelect={onSelect} /><TransactionsTable txs={txs.slice(0, 10)} onSelect={onSelect} /></section>
      {hasShielded && <ShieldedPanel data={data} />}
    </section>
  );
}

function PublicNodeSummary({ data, onOpen }: { data: DashboardData; onOpen?: () => void }) {
  const t = data.publicNodes.totals;
  return (
    <section className="panel node-summary">
      <div className="panel-head">
        <div><span className="panel-icon"><Globe2 size={20} /></span><h2>Connection direction</h2></div>
        {onOpen && <button className="text-btn" onClick={onOpen}>View nodes →</button>}
      </div>
      <div className="merge-stats node-stats connection-stats">
        <div><span>Inbound</span><b>{displayNumber(t.inbound)}</b></div>
        <div><span>Outbound</span><b>{displayNumber(t.outbound)}</b></div>
      </div>
      <p className="source-note"><ShieldCheck size={15} /> Node data is privacy-preserving: the ZKas API reports country and masked network information rather than publicizing exact peer addresses.</p>
    </section>
  );
}

function ShieldedPanel({ data }: { data: DashboardData }) {
  return (
    <div className="panel privacy-panel">
      <div className="panel-head"><div><span className="panel-icon"><LockKeyhole size={20} /></span><h2>Shielded pool</h2></div><span className="privacy-chip"><ShieldCheck size={14} /> PRIVATE</span></div>
      <div className="privacy-grid">
        <div><span>Notes minted</span><b>{displayNumber(data.shieldedNotes, true)}</b></div>
        <div><span>Nullifiers spent</span><b>{displayNumber(data.nullifiers, true)}</b></div>
      </div>
      <div className="state-root"><span>Shielded state root</span><code>{data.stateRoot ? short(data.stateRoot, 16) : '—'}</code></div>
      <p className="privacy-note"><ShieldCheck size={17} /> Sender, recipient and transfer amounts remain shielded by design. The explorer reports public consensus activity instead.</p>
    </div>
  );
}

function MergedPanel({ data }: { data: DashboardData }) {
  const ratio = data.merged.checked && data.merged.found !== null ? Math.min(100, (data.merged.found / data.merged.checked) * 100) : null;
  return (
    <section className="panel merged-panel">
      <div className="panel-head"><div><span className="panel-icon"><GitMerge size={20} /></span><h2>Peer co-location probe</h2></div><span className="range-chip">SUPPORTING SIGNAL</span></div>
      <div className="merged-layout">
        <div className="merge-visual"><div className="chain kas"><span>KASPA</span><b>Parent PoW</b></div><div className="merge-arrow"><Zap size={22} /><span>AuxPoW</span></div><div className="chain zkas"><span>ZKAS</span><b>Child block</b></div></div>
        <div className="merge-stats">
          <div><span>Peers checked</span><b>{displayNumber(data.merged.checked)}</b></div>
          <div><span>Probe-reachable</span><b>{displayNumber(data.merged.reachable)}</b></div>
          <div><span>Kaspa co-located</span><b>{displayNumber(data.merged.found)}</b></div>
          <div><span>Observable co-location</span><b>{ratio === null ? '—' : `${fmt.format(ratio)}%`}</b></div>
        </div>
      </div>
      <p className="source-note">This peer probe is separate from block attribution. A failed probe is not proof of non-merged mining because firewalls and inbound-only peers can be unprobeable.</p>
    </section>
  );
}

type ExplorerView = 'dag' | 'blocks' | 'transactions';

type HashrateComparisonPoint = {
  time: number;
  kaspa: number | null;
  zkas: number | null;
};

type RustyKaspaPoolData = {
  source: string;
  sourceUrl: string;
  fetchedAt: number;
  status: string;
  scheme: string;
  activeMiners: number | null;
  poolHashrateHps: number | null;
  blocksMatured: number | null;
  blocksOrphaned: number | null;
  totalPaidKas: number | null;
  totalOwedKas: number | null;
  sharesLastHour: number | null;
  lastBlockFoundAt: number | null;
  poolFeePercent: number | null;
  totalDistributedKas: number | null;
  pendingSweepKas: number | null;
  feeAllocation: Array<{
    key: string;
    label: string;
    percent: number | null;
    sweptKas: number | null;
    pendingKas: number | null;
  }>;
  stale?: boolean;
};

type RustyKaspaMinerData = {
  found: true;
  fetchedAt: number;
  status: 'online' | 'offline';
  currentHashrateHps: number | null;
  oneHourHashrateHps: number | null;
  sharesLastHour: number | null;
  unpaidKas: number | null;
  totalPaidKas: number | null;
  totalEarnedKas: number | null;
  mergeMiningEnabled: boolean;
  workerCount: number;
  updatedAt: number | null;
  recentPayments: Array<{
    txId: string | null;
    amountKas: number | null;
    paidAt: number | null;
    status: string | null;
  }>;
};

type RustyKaspaSoloData = {
  found: true;
  fetchedAt: number;
  findCount: number;
  findsLast24h: number | null;
  findsLast7d: number | null;
  returned: number;
  hasMore: boolean;
  finds: Array<{
    blockHash: string;
    acceptedAt: number | null;
    role: string;
  }>;
};

const KASPA_HASHRATE_HISTORY_URL = 'https://api.kaspa.org/info/hashrate/history';
const ZKAS_LAUNCH_TIME = Date.parse('2026-07-26T00:00:00Z');
const HASHRATE_HISTORY_START = Date.parse('2026-07-20T00:00:00Z');

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function finiteNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function timeNumber(value: unknown) {
  const numeric = finiteNumber(value);
  if (numeric !== null) return numeric < 10_000_000_000 ? numeric * 1000 : numeric;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function utcDate(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

function dailyAverage(rows: Array<{ time: number; value: number }>) {
  const days = new Map<string, { sum: number; count: number }>();
  rows.forEach(({ time, value }) => {
    if (!Number.isFinite(time) || !Number.isFinite(value) || value <= 0) return;
    const day = utcDate(time);
    const current = days.get(day) ?? { sum: 0, count: 0 };
    current.sum += value;
    current.count += 1;
    days.set(day, current);
  });
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, value]) => ({ day, time: Date.parse(`${day}T12:00:00Z`), value: value.sum / value.count }));
}

function compactTerahash(value: number) {
  if (value >= 1_000_000) return `${fmt.format(value / 1_000_000)}M T`;
  if (value >= 1_000) return `${fmt.format(value / 1_000)}K T`;
  return `${fmt.format(value)} T`;
}

const dagRelationshipCache = new Map<string, BlockRelationships>();

function ExplorerPage({ data, txs, onSelect }: {
  data: DashboardData;
  txs: Array<TxRow & { blockHash: string; timestamp: number }>;
  onSelect: (value: string) => void;
}) {
  const [view, setView] = useState<ExplorerView>('dag');
  const recentBlocks = data.blocks.slice(0, 48);
  const recentTxs = txs.slice(0, 100);

  return (
    <section className="page-stack explorer-page">
      <div className="privacy-callout">
        <LockKeyhole size={21} />
        <div>
          <b>Explore the public chain without weakening ZKas privacy</b>
          <span>Block hashes, transaction IDs and consensus relationships are public. Wallet balances, sender and recipient identities, and transferred amounts remain shielded.</span>
        </div>
      </div>

      <div className="metric-grid explorer-metrics">
        <MetricCard icon={<Boxes size={19} />} label="Recent blocks" value={displayNumber(recentBlocks.length)} sub="Current explorer window" accent />
        <MetricCard icon={<LockKeyhole size={19} />} label="Recent transactions" value={displayNumber(recentTxs.length)} sub="Public transaction IDs" />
        <MetricCard icon={<Activity size={19} />} label="Block flow" value={data.bps === null ? '—' : `${fmt.format(data.bps)} BPS`} sub="15m observed" />
        <MetricCard icon={<Gauge size={19} />} label="DAA tip" value={displayNumber(data.daaScore, true)} sub="Current consensus score" />
      </div>

      <div className="explorer-switcher" role="tablist" aria-label="Explorer views">
        <button role="tab" aria-selected={view === 'dag'} className={view === 'dag' ? 'on' : ''} onClick={() => setView('dag')}><GitMerge size={16} /> DAG snapshot</button>
        <button role="tab" aria-selected={view === 'blocks'} className={view === 'blocks' ? 'on' : ''} onClick={() => setView('blocks')}><Boxes size={16} /> Blocks</button>
        <button role="tab" aria-selected={view === 'transactions'} className={view === 'transactions' ? 'on' : ''} onClick={() => setView('transactions')}><LockKeyhole size={16} /> Transactions</button>
      </div>

      {view === 'dag' && <>
        <DagSnapshot blocks={recentBlocks} onSelect={onSelect} />
        <HashrateComparison />
        {SHOW_LEGACY_RK_STRATUM_POOL && <RustyKaspaPoolMonitor />}
      </>}
      {view === 'blocks' && <BlocksPage blocks={recentBlocks} onSelect={onSelect} />}
      {view === 'transactions' && <TransactionsPage txs={recentTxs} onSelect={onSelect} />}
    </section>
  );
}

// The operator retired the legacy KAS + ZKAS PPLNS pool. Preserve its monitor
// for historical/restoration purposes, but do not mount it or poll retired APIs.
const SHOW_LEGACY_RK_STRATUM_POOL = false;

function RustyKaspaPoolMonitor() {
  const [snapshot, setSnapshot] = useState<RustyKaspaPoolData | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [minerAddress, setMinerAddress] = useState('');
  const [minerResult, setMinerResult] = useState<RustyKaspaMinerData | null>(null);
  const [minerLoading, setMinerLoading] = useState(false);
  const [minerError, setMinerError] = useState('');
  const [soloAddress, setSoloAddress] = useState('');
  const [soloResult, setSoloResult] = useState<RustyKaspaSoloData | null>(null);
  const [soloLoading, setSoloLoading] = useState(false);
  const [soloError, setSoloError] = useState('');

  useEffect(() => {
    let active = true;
    let controller = new AbortController();

    const load = () => {
      controller.abort();
      controller = new AbortController();
      fetch('/api/rustykaspa-pool', { headers: { Accept: 'application/json' }, signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error('RustyKaspa pool data unavailable');
          return response.json() as Promise<RustyKaspaPoolData>;
        })
        .then((data) => {
          if (!active) return;
          setSnapshot(data);
          setFailed(false);
        })
        .catch(() => {
          if (active && !controller.signal.aborted) setFailed(true);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };

    load();
    const interval = window.setInterval(load, 300_000);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(interval);
    };
  }, []);

  if (!loading && failed && !snapshot) return null;

  const sourceUrl = snapshot?.sourceUrl || 'https://rkstratum.rustykaspa.org/bridges/rkstratum-pool';
  const statusLabel = snapshot?.stale ? 'STALE SNAPSHOT' : snapshot?.status === 'online' ? 'ONLINE' : failed ? 'UNAVAILABLE' : 'LOADING';
  const stats = snapshot ? [
    { label: 'Active miners', value: displayNumber(snapshot.activeMiners), icon: <UsersRound size={18} /> },
    { label: 'Pool hashrate', value: displayHashrate(snapshot.poolHashrateHps), icon: <Gauge size={18} /> },
    { label: 'Blocks matured', value: displayNumber(snapshot.blocksMatured), icon: <Boxes size={18} /> },
    { label: 'Total paid', value: `${displayNumber(snapshot.totalPaidKas)} KAS`, icon: <CircleDollarSign size={18} /> },
    { label: 'KAS owed', value: `${displayNumber(snapshot.totalOwedKas)} KAS`, icon: <Coins size={18} /> },
    { label: 'Pool fee', value: snapshot.poolFeePercent === null ? '—' : `${fmt.format(snapshot.poolFeePercent)}%`, icon: <Activity size={18} /> },
  ] : [];

  const lookupMiner = (event: FormEvent) => {
    event.preventDefault();
    const address = minerAddress.trim();
    if (!address) return;
    setMinerLoading(true);
    setMinerError('');
    setMinerResult(null);
    fetch('/api/rustykaspa-miner', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ address }),
    }).then(async (response) => {
      const data = await response.json() as RustyKaspaMinerData | { error?: string };
      if (!response.ok) {
        const code = 'error' in data ? data.error : '';
        if (code === 'invalid_kaspa_address') throw new Error('Enter a valid kaspa: payout address.');
        if (code === 'miner_not_found') throw new Error('No RustyKaspa PPLNS miner was found for that address.');
        throw new Error('Miner lookup is temporarily unavailable.');
      }
      setMinerResult(data as RustyKaspaMinerData);
    }).catch((error) => {
      setMinerError(error instanceof Error ? error.message : 'Miner lookup is temporarily unavailable.');
    }).finally(() => setMinerLoading(false));
  };

  const lookupSoloMiner = (event: FormEvent) => {
    event.preventDefault();
    const address = soloAddress.trim();
    if (!address) return;
    setSoloLoading(true);
    setSoloError('');
    setSoloResult(null);
    fetch('/api/rustykaspa-solo', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ address }),
    }).then(async (response) => {
      const data = await response.json() as RustyKaspaSoloData | { error?: string };
      if (!response.ok) {
        const code = 'error' in data ? data.error : '';
        if (code === 'invalid_zkas_address') throw new Error('Enter a valid mainnet zkas: payout address.');
        throw new Error('Solo-mining lookup is temporarily unavailable.');
      }
      setSoloResult(data as RustyKaspaSoloData);
    }).catch((error) => {
      setSoloError(error instanceof Error ? error.message : 'Solo-mining lookup is temporarily unavailable.');
    }).finally(() => setSoloLoading(false));
  };

  return (
    <section className="panel rustykaspa-pool-panel">
      <div className="panel-head rustykaspa-pool-head">
        <div><span className="panel-icon"><Server size={20} /></span><h2>RustyKaspa community pool</h2></div>
        <span className={`pool-status ${snapshot?.status === 'online' && !snapshot.stale ? 'online' : ''}`}><i /> {statusLabel}</span>
      </div>
      <p className="rustykaspa-pool-intro">Live aggregate statistics for the public KAS + ZKAS {snapshot?.scheme || 'PPLNS'} pool.</p>

      {loading && !snapshot ? <div className="hashrate-chart-loading">Loading public pool statistics…</div> : failed && !snapshot ? (
        <div className="hashrate-chart-loading error">RustyKaspa pool statistics are temporarily unavailable.</div>
      ) : snapshot && <>
        <div className="rustykaspa-stat-grid">
          {stats.map((stat) => <div key={stat.label}><span>{stat.icon}{stat.label}</span><b>{stat.value}</b></div>)}
        </div>

        <div className="rustykaspa-fee-card">
          <div className="rustykaspa-fee-title">
            <div><span>Pool-fee allocation</span><b>{snapshot.poolFeePercent === null ? '—' : `${fmt.format(snapshot.poolFeePercent)}% of block rewards`}</b></div>
            <div className="rustykaspa-fee-totals"><span>Distributed <b>{displayNumber(snapshot.totalDistributedKas)} KAS</b></span><span>Pending <b>{displayNumber(snapshot.pendingSweepKas)} KAS</b></span></div>
          </div>
          <div className="rustykaspa-allocation-bar" aria-label="Pool fee allocation">
            {snapshot.feeAllocation.map((item) => <i key={item.key} className={item.key} style={{ width: `${item.percent || 0}%` }} />)}
          </div>
          <div className="rustykaspa-allocation-list">
            {snapshot.feeAllocation.map((item) => <span key={item.key}><i className={item.key} /><b>{item.label}</b> {item.percent === null ? '—' : `${fmt.format(item.percent)}%`}</span>)}
          </div>
        </div>

        <div className="miner-lookup-card">
          <div className="miner-lookup-head">
            <div><span className="panel-icon"><Search size={19} /></span><div><h3>Look up my PPLNS miner</h3><p>Enter the Kaspa payout address used on the RustyKaspa PPLNS pool.</p></div></div>
            <span className="privacy-chip"><ShieldCheck size={14} /> PRIVATE LOOKUP</span>
          </div>
          <form className="miner-lookup-form" onSubmit={lookupMiner}>
            <input
              value={minerAddress}
              onChange={(event) => setMinerAddress(event.target.value)}
              placeholder="kaspa:your-payout-address"
              aria-label="Kaspa payout address"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
            <button type="submit" disabled={minerLoading || !minerAddress.trim()}>{minerLoading ? 'Looking up…' : 'Look up miner'}</button>
          </form>
          <p className="miner-lookup-privacy"><LockKeyhole size={14} /> The address is sent by POST, is not placed in the URL, and is not saved or cached by ZKAS.stream.</p>
          {minerError && <p className="miner-lookup-error">{minerError}</p>}

          {minerResult && <div className="miner-result">
            <div className="miner-result-head">
              <div><b>Miner found</b><span>Updated {minerResult.updatedAt ? age(minerResult.updatedAt) : 'just now'}</span></div>
              <div className="miner-result-badges"><span className={minerResult.status}>{minerResult.status}</span><span className={minerResult.mergeMiningEnabled ? 'merge-on' : ''}>{minerResult.mergeMiningEnabled ? 'KAS + ZKAS' : 'KAS only'}</span></div>
            </div>
            <div className="miner-result-grid">
              <div><span>Current hashrate</span><b>{displayHashrate(minerResult.currentHashrateHps)}</b></div>
              <div><span>1-hour hashrate</span><b>{displayHashrate(minerResult.oneHourHashrateHps)}</b></div>
              <div><span>Shares last hour</span><b>{displayNumber(minerResult.sharesLastHour)}</b></div>
              <div><span>Workers</span><b>{displayNumber(minerResult.workerCount)}</b></div>
              <div><span>Unpaid balance</span><b>{displayNumber(minerResult.unpaidKas)} KAS</b></div>
              <div><span>Total paid</span><b>{displayNumber(minerResult.totalPaidKas)} KAS</b></div>
              <div><span>Total earned</span><b>{displayNumber(minerResult.totalEarnedKas)} KAS</b></div>
            </div>
            <div className="miner-payments">
              <h4>Recent payments</h4>
              {minerResult.recentPayments.length ? minerResult.recentPayments.map((payment, index) => <div key={payment.txId || index}>
                <span>{payment.paidAt ? new Date(payment.paidAt).toLocaleString() : 'Time unavailable'}</span>
                <b>{displayNumber(payment.amountKas)} KAS</b>
                <code>{payment.txId ? short(payment.txId, 7) : payment.status || 'sent'}</code>
              </div>) : <p>No recent payment records were returned for this miner.</p>}
            </div>
          </div>}
        </div>

        <div className="miner-lookup-card solo-lookup-card">
          <div className="miner-lookup-head">
            <div><span className="panel-icon"><GitMerge size={19} /></span><div><h3>Verify my solo ZKAS finds</h3><p>Enter the ZKAS payout address used as the password on the KAS + ZKAS solo Stratum.</p></div></div>
            <span className="privacy-chip"><ShieldCheck size={14} /> PRIVATE LOOKUP</span>
          </div>
          <form className="miner-lookup-form" onSubmit={lookupSoloMiner}>
            <input
              type="password"
              value={soloAddress}
              onChange={(event) => setSoloAddress(event.target.value)}
              placeholder="zkas:your-payout-address"
              aria-label="ZKAS solo payout address"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
            />
            <button type="submit" disabled={soloLoading || !soloAddress.trim()}>{soloLoading ? 'Verifying…' : 'Verify solo finds'}</button>
          </form>
          <p className="miner-lookup-privacy"><LockKeyhole size={14} /> The address is sent by POST, is not placed in the URL, and is not saved, cached, or returned by ZKAS.stream.</p>

          <div className="solo-lookup-limits">
            <div><b>Can be shown</b><span>Accepted ZKAS block finds, find totals, recent activity, acceptance times, and ZKAS block hashes.</span></div>
            <div><b>Not included in the solo result</b><span>Hashrate, Kaspa wallet, worker name, and reward amounts cannot be derived from this ZKAS lookup. PPLNS balances and payments use the separate pool lookup.</span></div>
          </div>

          {soloError && <p className="miner-lookup-error">{soloError}</p>}
          {soloResult && <div className="miner-result solo-result">
            <div className="miner-result-head">
              <div><b>{soloResult.findCount ? 'Solo finds verified' : 'No solo finds recorded'}</b><span>Checked {age(soloResult.fetchedAt)}</span></div>
              <div className="miner-result-badges"><span className="merge-on">KAS + ZKAS SOLO</span></div>
            </div>
            <div className="miner-result-grid solo-finds-grid">
              <div><span>All recorded finds</span><b>{displayNumber(soloResult.findCount)}</b></div>
              <div><span>Last 24 hours</span><b>{displayNumber(soloResult.findsLast24h)}</b></div>
              <div><span>Last 7 days</span><b>{displayNumber(soloResult.findsLast7d)}</b></div>
              <div><span>Newest shown</span><b>{displayNumber(soloResult.returned)}</b></div>
            </div>
            <div className="miner-payments solo-finds-list">
              <h4>Accepted ZKAS blocks</h4>
              {soloResult.finds.length ? soloResult.finds.map((find) => <div key={find.blockHash}>
                <span>{find.acceptedAt ? new Date(find.acceptedAt).toLocaleString() : 'Time unavailable'}</span>
                <b>{find.role || 'miner'}</b>
                <code title={find.blockHash}>{short(find.blockHash, 10)}</code>
              </div>) : <p>No ZKAS blocks were returned for this solo payout address.</p>}
            </div>
          </div>}
        </div>

        <div className="rustykaspa-pool-foot">
          <p><ShieldCheck size={16} /> The public panel contains pool-wide totals only. Individual details appear only after a user enters the exact payout address and are not retained by ZKAS.stream. Pool totals update every five minutes{snapshot.fetchedAt ? ` · ${age(snapshot.fetchedAt)}` : ''}.</p>
          <a href={sourceUrl} target="_blank" rel="noreferrer">Open official pool dashboard <ExternalLink size={15} /></a>
        </div>
      </>}
    </section>
  );
}

function HashrateComparison() {
  const [points, setPoints] = useState<HashrateComparisonPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);

    void Promise.all([
      fetch(KASPA_HASHRATE_HISTORY_URL, { headers: { Accept: 'application/json' }, signal: controller.signal }).then((response) => {
        if (!response.ok) throw new Error('Kaspa hashrate history unavailable');
        return response.json() as Promise<unknown>;
      }),
      fetch(`${API_BASE}/info/work-history`, { headers: { Accept: 'application/json' }, signal: controller.signal }).then((response) => {
        if (!response.ok) throw new Error('ZKAS work history unavailable');
        return response.json() as Promise<unknown>;
      }),
    ]).then(([kaspaPayload, zkasPayload]) => {
      if (controller.signal.aborted) return;
      const kaspaRows = Array.isArray(kaspaPayload) ? kaspaPayload : [];
      const zkasRows = Array.isArray(zkasPayload) ? zkasPayload : [];
      const kaspa = dailyAverage(kaspaRows.flatMap((value) => {
        const row = record(value);
        const time = timeNumber(row.timestamp);
        const kh = finiteNumber(row.hashrate_kh ?? row.hashrateKh);
        return time !== null && time >= HASHRATE_HISTORY_START && kh !== null ? [{ time, value: kh / 1e9 }] : [];
      }));
      const zkas = dailyAverage(zkasRows.flatMap((value) => {
        const row = record(value);
        const time = timeNumber(row.timestamp);
        const difficulty = finiteNumber(row.difficulty);
        return time !== null && time >= ZKAS_LAUNCH_TIME && difficulty !== null ? [{ time, value: difficulty * 2 / 1e12 }] : [];
      }));
      const kaspaByDay = new Map(kaspa.map((point) => [point.day, point.value]));
      const zkasByDay = new Map(zkas.map((point) => [point.day, point.value]));
      const days = [...new Set([...kaspaByDay.keys(), ...zkasByDay.keys()])].sort();
      const merged = days.map((day) => ({
        time: Date.parse(`${day}T12:00:00Z`),
        kaspa: kaspaByDay.get(day) ?? null,
        zkas: zkasByDay.get(day) ?? null,
      }));
      setPoints(merged);
      setHovered(merged.length ? merged.length - 1 : null);
      setFailed(!merged.some((point) => point.kaspa !== null) || !merged.some((point) => point.zkas !== null));
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, []);

  const width = 1000;
  const height = 360;
  const pad = { left: 82, right: 28, top: 32, bottom: 48 };
  const chartWidth = width - pad.left - pad.right;
  const chartHeight = height - pad.top - pad.bottom;
  const allValues = points.flatMap((point) => [point.kaspa, point.zkas]).filter((value): value is number => value !== null && value > 0);
  const minTime = points[0]?.time ?? HASHRATE_HISTORY_START;
  const maxTime = points.at(-1)?.time ?? Date.now();
  const minValue = allValues.length ? Math.min(...allValues) : 1;
  const maxValue = allValues.length ? Math.max(...allValues) : 10;
  const logMin = Math.log10(Math.max(1, minValue * 0.72));
  const logMax = Math.log10(Math.max(minValue * 1.1, maxValue * 1.18));
  const x = (time: number) => pad.left + ((time - minTime) / Math.max(1, maxTime - minTime)) * chartWidth;
  const y = (value: number) => pad.top + (1 - (Math.log10(value) - logMin) / Math.max(0.001, logMax - logMin)) * chartHeight;
  const pathFor = (key: 'kaspa' | 'zkas') => points.reduce((path, point) => {
    const value = point[key];
    if (value === null || value <= 0) return path;
    return `${path}${path ? ' L' : 'M'} ${x(point.time).toFixed(2)} ${y(value).toFixed(2)}`;
  }, '');
  const yTicks = Array.from({ length: 5 }, (_, index) => 10 ** (logMin + ((logMax - logMin) * index) / 4));
  const xTicks = points.length ? Array.from(new Set([0, Math.floor((points.length - 1) / 4), Math.floor((points.length - 1) / 2), Math.floor(((points.length - 1) * 3) / 4), points.length - 1])) : [];
  const launchX = x(ZKAS_LAUNCH_TIME);
  const active = hovered === null ? null : points[hovered] ?? null;
  const latestKaspa = [...points].reverse().find((point) => point.kaspa !== null)?.kaspa ?? null;
  const latestZkas = [...points].reverse().find((point) => point.zkas !== null)?.zkas ?? null;
  const latestShare = latestKaspa && latestZkas ? (latestZkas / latestKaspa) * 100 : null;

  return (
    <section className="panel hashrate-comparison-panel">
      <div className="panel-head hashrate-comparison-head">
        <div><span className="panel-icon"><TrendingUp size={20} /></span><h2>Kaspa vs. ZKAS network hashrate</h2></div>
        <span className="live-mini"><i /> DAILY LIVE DATA</span>
      </div>
      <p className="hashrate-comparison-intro">Daily network hashrate averages since ZKAS launched. The logarithmic scale keeps both networks readable despite their different sizes.</p>

      {loading ? <div className="hashrate-chart-loading">Loading official network history…</div> : failed || points.length < 2 ? (
        <div className="hashrate-chart-loading error">Historical hashrate data is temporarily unavailable. The chart will retry when the page is reloaded.</div>
      ) : <>
        <div className="hashrate-summary-grid">
          <div><span>Kaspa latest daily average</span><b>{latestKaspa === null ? '—' : compactTerahash(latestKaspa)}</b><small>Official Kaspa REST history</small></div>
          <div><span>ZKAS latest daily average</span><b>{latestZkas === null ? '—' : compactTerahash(latestZkas)}</b><small>Consensus difficulty estimate</small></div>
          <div><span>ZKAS share of Kaspa</span><b>{latestShare === null ? '—' : `${fmt.format(latestShare)}%`}</b><small>Hashrate also securing ZKAS</small></div>
        </div>
        <div className="hashrate-chart-shell">
          <div className="hashrate-chart-legend"><span><i className="kaspa" /> Kaspa</span><span><i className="zkas" /> ZKAS</span></div>
          <svg
            className="hashrate-comparison-chart"
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label="Daily Kaspa and ZKAS network hashrate comparison since ZKAS launch"
            onPointerMove={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              const pointerX = ((event.clientX - bounds.left) / bounds.width) * width;
              const index = Math.round(((pointerX - pad.left) / chartWidth) * (points.length - 1));
              setHovered(Math.max(0, Math.min(points.length - 1, index)));
            }}
            onPointerLeave={() => setHovered(points.length - 1)}
          >
            {yTicks.map((tick) => <g key={tick}>
              <line x1={pad.left} y1={y(tick)} x2={width - pad.right} y2={y(tick)} className="hashrate-grid-line" />
              <text x={pad.left - 12} y={y(tick) + 5} textAnchor="end" className="hashrate-axis-label">{compactTerahash(tick)}</text>
            </g>)}
            {xTicks.map((index) => <text key={points[index].time} x={x(points[index].time)} y={height - 14} textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'} className="hashrate-axis-label">{new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(points[index].time)}</text>)}
            {launchX >= pad.left && launchX <= width - pad.right && <g>
              <line x1={launchX} y1={pad.top} x2={launchX} y2={height - pad.bottom} className="hashrate-launch-line" />
              <text x={launchX + 9} y={pad.top + 15} className="hashrate-launch-label">ZKAS launch</text>
            </g>}
            <path d={pathFor('kaspa')} className="hashrate-series kaspa" />
            <path d={pathFor('zkas')} className="hashrate-series zkas" />
            {active && <g className="hashrate-focus">
              <line x1={x(active.time)} y1={pad.top} x2={x(active.time)} y2={height - pad.bottom} />
              {active.kaspa !== null && <circle cx={x(active.time)} cy={y(active.kaspa)} r="5" className="kaspa" />}
              {active.zkas !== null && <circle cx={x(active.time)} cy={y(active.zkas)} r="5" className="zkas" />}
            </g>}
          </svg>
          {active && <div className="hashrate-chart-readout">
            <b>{new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(active.time)}</b>
            <span><i className="kaspa" /> Kaspa {active.kaspa === null ? '—' : compactTerahash(active.kaspa)}</span>
            <span><i className="zkas" /> ZKAS {active.zkas === null ? '—' : compactTerahash(active.zkas)}</span>
          </div>}
        </div>
        <p className="table-footnote">Kaspa data comes from its official hashrate-history REST endpoint. ZKAS hashrate is derived from accepted-block consensus difficulty. Missing ZKAS samples are omitted rather than displayed as zero.</p>
      </>}
    </section>
  );
}

function DagSnapshot({ blocks, onSelect }: { blocks: BlockRow[]; onSelect: (hash: string) => void }) {
  const [relationships, setRelationships] = useState<Map<string, BlockRelationships>>(() => new Map());
  const [pending, setPending] = useState(0);
  const [failed, setFailed] = useState(0);
  const [showAllParents, setShowAllParents] = useState(false);
  const [flow, setFlow] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pausedBlocks, setPausedBlocks] = useState<BlockRow[] | null>(null);

  const graphBlocks = useMemo(() => (pausedBlocks ?? blocks).slice(0, 18), [blocks, pausedBlocks]);
  const graphKey = graphBlocks.map((block) => block.hash).join('|');

  useEffect(() => {
    const controller = new AbortController();
    const missing = graphBlocks.map((block) => block.hash).filter((hash) => !dagRelationshipCache.has(hash));
    setRelationships(new Map(dagRelationshipCache));
    setPending(missing.length);
    setFailed(0);
    if (!missing.length) return () => controller.abort();

    let cursor = 0;
    const worker = async () => {
      while (!controller.signal.aborted && cursor < missing.length) {
        const hash = missing[cursor++];
        try {
          const relation = await fetchBlockRelationships(hash, controller.signal);
          dagRelationshipCache.set(hash, relation);
          setRelationships((current) => new Map(current).set(hash, relation));
        } catch {
          if (!controller.signal.aborted) setFailed((count) => count + 1);
        } finally {
          if (!controller.signal.aborted) setPending((count) => Math.max(0, count - 1));
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(5, missing.length) }, worker));
    return () => controller.abort();
  }, [graphKey]);

  const graph = useMemo(() => {
    const groups = new Map<string, BlockRow[]>();
    graphBlocks.forEach((block) => {
      const key = block.daaScore === null ? 'Unknown' : String(block.daaScore);
      groups.set(key, [...(groups.get(key) ?? []), block]);
    });
    const rows = [...groups.entries()].sort(([a], [b]) => {
      if (a === 'Unknown') return 1;
      if (b === 'Unknown') return -1;
      return Number(b) - Number(a);
    });
    const positions = new Map<string, { x: number; y: number; parallel: boolean }>();
    let visualRow = 0;

    rows.forEach(([, rowBlocks]) => {
      for (let start = 0; start < rowBlocks.length; start += 3) {
        const chunk = rowBlocks.slice(start, start + 3);
        const lanes = chunk.length === 1 ? [520] : chunk.length === 2 ? [335, 705] : [205, 520, 835];
        chunk.forEach((block, blockIndex) => {
          positions.set(block.hash, { x: lanes[blockIndex], y: 78 + visualRow * 116, parallel: rowBlocks.length > 1 });
        });
        visualRow += 1;
      }
    });
    const height = Math.max(230, visualRow * 116 + 36);

    const edges = graphBlocks.flatMap((block) => {
      const child = positions.get(block.hash);
      const relation = relationships.get(block.hash);
      if (!child || !relation) return [];
      return relation.parents.flatMap((parentHash) => {
        const parent = positions.get(parentHash);
        if (!parent) return [];
        return [{ childHash: block.hash, parentHash, child, parent, selected: relation.selectedParent === parentHash }];
      });
    });

    return { rows, height, positions, edges };
  }, [graphBlocks, relationships]);

  return (
    <section className="panel dag-panel">
      <div className="panel-head">
        <div><span className="panel-icon"><GitMerge size={20} /></span><h2>Recent BlockDAG snapshot</h2></div>
        <span className="live-mini"><i /> {pausedBlocks ? "PAUSED" : "LIVE SNAPSHOT"}</span>
      </div>
      <div className="dag-key">
        <span><i className="dag-key-line selected" /> Selected-parent link</span>
        <span><i className="dag-key-line parent" /> Direct parent link</span>
        <span><i className="dag-key-dot parallel" /> Parallel DAA score</span>
      </div>
      <div className="dag-link-filter" role="group" aria-label="Visible DAG links">
        <button className={!showAllParents ? 'on' : ''} aria-pressed={!showAllParents} onClick={() => setShowAllParents(false)}>Selected links</button>
        <button className={showAllParents ? 'on' : ''} aria-pressed={showAllParents} onClick={() => setShowAllParents(true)}>All parent links</button>
      </div>
      <div className="dag-link-filter" role="group" aria-label="DAG display controls">
        <button aria-pressed={flow} className={flow ? 'on' : ''} onClick={() => setFlow(true)}>Flow view</button>
        <button aria-pressed={!flow} className={!flow ? 'on' : ''} onClick={() => setFlow(false)}>Classic view</button>
        <button onClick={() => setPausedBlocks(pausedBlocks ? null : graphBlocks)}>{pausedBlocks ? 'Resume' : 'Pause'}</button>
        {flow && <><button disabled={zoom <= 0.75} onClick={() => setZoom(z => Math.max(0.75, z - 0.25))}>Zoom −</button><button disabled={zoom >= 2} onClick={() => setZoom(z => Math.min(2, z + 0.25))}>Zoom +</button><button onClick={() => setZoom(1)}>Reset zoom</button><button onClick={e => { const panel = e.currentTarget.closest('section'); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); else if (panel?.requestFullscreen) void panel.requestFullscreen().catch(() => {}); }}>Full screen</button></>}
      </div>
      {flow && graphBlocks.length ? (
        <div style={{overflowX:'auto', padding:'16px 0'}}>
          <svg role="group" aria-label="Horizontal BlockDAG with verified parent links" viewBox={`0 0 ${Math.max(720, graph.height)} 340`} style={{display:'block',width:`${Math.max(720, graph.height) * zoom}px`,maxWidth:'none',height:'340px',color:'inherit'}}>
            {graph.edges.filter(edge => showAllParents || edge.selected).map(edge => {
              const x1=graph.height-edge.child.y, x2=graph.height-edge.parent.y, y1=40+edge.child.x*0.26, y2=40+edge.parent.x*0.26;
              return <path key={edge.childHash+'-'+edge.parentHash} d={`M ${x1} ${y1} C ${(x1+x2)/2} ${y1}, ${(x1+x2)/2} ${y2}, ${x2} ${y2}`} fill="none" stroke={edge.selected?'#19bca5':'currentColor'} strokeOpacity={edge.selected?0.9:0.28} strokeWidth={edge.selected?2:1}/>;
            })}
            {graphBlocks.map((block,index) => { const p=graph.positions.get(block.hash); if(!p)return null; return <g key={block.hash} transform={`translate(${graph.height-p.y},${40+p.x*0.26})`} role="button" tabIndex={0} aria-label={`Inspect block ${block.hash}`} onClick={()=>onSelect(block.hash)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect(block.hash);}}} style={{cursor:'pointer'}}><title>{block.hash}</title><rect x={-13} y={-13} width={26} height={26} rx={5} fill={index===0?'#19bca5':'#244d50'} stroke={p.parallel?'#e7ad65':'#66d9c8'} strokeWidth={2}/><text y={28} textAnchor="middle" fill="currentColor" fontSize={10}>{short(block.hash,4)}</text></g>; })}
          </svg>
          <div className="dag-graph-status"><span>Older blocks → Newer blocks</span><b>{pausedBlocks?'Paused snapshot':pending?`Verifying ${pending} parent records…`:failed?`${failed} parent records unavailable`:'Parent links verified'}</b></div>
        </div>
      ) : graphBlocks.length ? (
        <div className="dag-graph-scroll">
          <div className="dag-graph-status">
            <span><i /> Newest</span>
            <b>{pending ? `Verifying ${pending} parent record${pending === 1 ? '' : 's'}…` : failed ? `${failed} parent record${failed === 1 ? '' : 's'} unavailable` : 'Parent links verified'}</b>
          </div>
          <div className="dag-graph" style={{ height: graph.height }}>
            <svg viewBox={`0 0 1000 ${graph.height}`} preserveAspectRatio="none" aria-hidden="true">
              {graph.edges.filter((edge) => showAllParents || edge.selected).map((edge) => {
                const bend = (edge.child.y + edge.parent.y) / 2;
                return (
                  <path
                    key={`${edge.childHash}-${edge.parentHash}`}
                    className={edge.selected ? 'selected' : 'parent'}
                    d={`M ${edge.child.x} ${edge.child.y + 30} C ${edge.child.x} ${bend}, ${edge.parent.x} ${bend}, ${edge.parent.x} ${edge.parent.y - 30}`}
                  />
                );
              })}
            </svg>
            {[...graph.positions.entries()].map(([hash, position], index) => {
              const block = graphBlocks.find((candidate) => candidate.hash === hash)!;
              return (
                <button
                  key={hash}
                  className={`dag-graph-node ${position.parallel ? 'parallel' : ''} ${index === 0 ? 'tip' : ''}`}
                  style={{ left: `${position.x / 10}%`, top: position.y }}
                  onClick={() => onSelect(hash)}
                  title={`Inspect block ${hash}`}
                >
                  <span><Hash size={12} /> {short(hash, 5)}</span>
                  <b>DAA {block.daaScore === null ? '—' : fmt.format(block.daaScore)}</b>
                  <small>{block.txCount} tx{block.txCount === 1 ? '' : 's'}</small>
                </button>
              );
            })}
          </div>
        </div>
      ) : <div className="empty-cell dag-empty">Waiting for recent public BlockDAG data.</div>}
      <p className="table-footnote">Selected-parent links are shown by default for a clearer view. Choose “All parent links” to add every direct parent relationship reported by the ZKas explorer API. Select a block for its complete public consensus record.</p>
    </section>
  );
}

function BlocksPage({ blocks, onSelect }: { blocks: BlockRow[]; onSelect: (hash: string) => void }) {
  const [filter, setFilter] = useState('');
  const visible = blocks.filter((b) => b.hash.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <section className="page-stack">
      <div className="page-tools"><div><b>{visible.length}</b><span> recent public blocks</span></div><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter recent hashes" /></div>
      <BlocksTable blocks={visible} onSelect={onSelect} expanded />
    </section>
  );
}

function TransactionsPage({ txs, onSelect }: { txs: Array<TxRow & { blockHash: string; timestamp: number }>; onSelect: (id: string) => void }) {
  const [mode, setMode] = useState<'all' | 'shielded' | 'coinbase'>('all');
  const visible = txs.filter((t) => mode === 'all' || t.kind.toLowerCase() === mode);
  return (
    <section className="page-stack">
      <div className="privacy-callout"><LockKeyhole size={21} /><div><b>Privacy-aware transaction view</b><span>Transaction IDs and public confirmation data are visible; sender, recipient and transferred amount remain shielded.</span></div></div>
      <div className="page-tools"><div><b>{visible.length}</b><span> recent transactions</span></div><div className="segmented"><button className={mode === 'all' ? 'on' : ''} onClick={() => setMode('all')}>All</button><button className={mode === 'shielded' ? 'on' : ''} onClick={() => setMode('shielded')}>Shielded</button><button className={mode === 'coinbase' ? 'on' : ''} onClick={() => setMode('coinbase')}>Coinbase</button></div></div>
      <TransactionsTable txs={visible} onSelect={onSelect} expanded />
    </section>
  );
}

function NodesPage({ data }: { data: DashboardData }) {
  const t = data.publicNodes.totals;
  const locatedPct = t.nodes && t.located !== null ? (t.located / t.nodes) * 100 : null;
  return (
    <section className="page-stack">
      <div className="privacy-callout"><Globe2 size={21} /><div><b>Public network view, not a global crawler</b><span>This is the public peer view exposed by the ZKas explorer backend. Exact peer addresses are not displayed; country and masked network labels preserve operator privacy.</span></div></div>
      <div className="metric-grid nodes-metrics">
        <MetricCard icon={<Server size={19} />} label="Visible nodes" value={displayNumber(t.nodes ?? data.nodes)} sub="Explorer vantage point" accent />
        <MetricCard icon={<Globe2 size={19} />} label="Countries" value={displayNumber(t.countries)} sub={locatedPct === null ? 'Location aggregate' : `${fmt.format(locatedPct)}% located`} />
        <MetricCard icon={<Network size={19} />} label="Inbound" value={displayNumber(t.inbound)} sub="Observed connections" />
        <MetricCard icon={<Network size={19} />} label="Outbound" value={displayNumber(t.outbound)} sub="Observed connections" />
        <MetricCard icon={<Activity size={19} />} label="IPv4" value={displayNumber(t.ipv4)} sub="Visible peers" />
        <MetricCard icon={<Activity size={19} />} label="IPv6" value={displayNumber(t.ipv6)} sub="Visible peers" />
        <MetricCard icon={<Boxes size={19} />} label="Blocks relayed" value={displayNumber(t.blocksRelayed, true)} sub="First-delivered to vantage node" />
        <MetricCard icon={<Clock3 size={19} />} label="Peer records" value={displayNumber(data.publicNodes.nodes.length)} sub="Privacy-safe rows" />
      </div>
      <section className="two-col node-columns">
        <CountriesTable data={data} />
        <NodeClientSummary nodes={data.publicNodes.nodes} />
      </section>
      <NodesTable nodes={data.publicNodes.nodes} />
    </section>
  );
}

function CountriesTable({ data }: { data: DashboardData }) {
  const totals = data.publicNodes.totals.nodes;
  const total = totals !== null && totals > 0 ? totals : null;
  return (
    <section className="panel table-panel">
      <div className="panel-head"><div><span className="panel-icon"><Globe2 size={20} /></span><h2>Country distribution</h2></div><span className="range-chip">PUBLIC</span></div>
      <div className="table-scroll"><table><thead><tr><th>Country</th><th>Code</th><th>Nodes</th><th>Share of visible nodes</th></tr></thead><tbody>
        {data.publicNodes.countries.map((c) => <tr key={`${c.code}-${c.name}`}><td>{c.name}</td><td><span className="pill">{c.code}</span></td><td>{c.count}</td><td>{total === null ? '—' : `${fmt.format(c.count / total * 100)}%`}</td></tr>)}
        {!data.publicNodes.countries.length && <tr><td colSpan={4} className="empty-cell">Country aggregates are not available from this API response.</td></tr>}
      </tbody></table></div>
    </section>
  );
}

function NodeClientSummary({ nodes }: { nodes: PublicNodeRow[] }) {
  const groups = new Map<string, number>();
  nodes.forEach((n) => groups.set(n.userAgent || 'Unknown client', (groups.get(n.userAgent || 'Unknown client') || 0) + 1));
  const rows = [...groups.entries()].sort((a, b) => b[1] - a[1]);
  return (
    <section className="panel table-panel">
      <div className="panel-head"><div><span className="panel-icon"><Server size={20} /></span><h2>Client versions</h2></div><span className="range-chip">PUBLIC</span></div>
      <div className="table-scroll"><table><thead><tr><th>Client / user agent</th><th>Count</th></tr></thead><tbody>
        {rows.map(([client, count]) => <tr key={client}><td><code className="soft-code">{client}</code></td><td>{count}</td></tr>)}
        {!rows.length && <tr><td colSpan={2} className="empty-cell">Client-version aggregates are not available.</td></tr>}
      </tbody></table></div>
    </section>
  );
}

function NodesTable({ nodes }: { nodes: PublicNodeRow[] }) {
  return (
    <section className="panel table-panel expanded">
      <div className="panel-head"><div><span className="panel-icon"><Network size={20} /></span><h2>Visible public peers</h2></div><span className="privacy-chip"><ShieldCheck size={14} /> MASKED</span></div>
      <div className="table-scroll"><table><thead><tr><th>Peer</th><th>Country</th><th>Network</th><th>Client</th><th>Direction</th><th>Protocol</th><th>Ping</th><th>Connected</th><th>Relayed</th></tr></thead><tbody>
        {nodes.map((n, i) => <tr key={`${n.id}-${i}`}><td><code className="soft-code">{short(n.id, 6)}</code></td><td>{n.countryName || n.countryCode || 'Unknown'}</td><td><code className="soft-code">{n.network || '—'}</code></td><td>{n.userAgent || '—'}</td><td><span className="pill">{n.outbound === null ? '—' : n.outbound ? 'Outbound' : 'Inbound'}</span></td><td>{displayNumber(n.protocolVersion)}</td><td>{n.pingMs === null ? '—' : `${displayNumber(n.pingMs)} ms`}</td><td>{duration(n.connectedForSec)}</td><td>{displayNumber(n.blocksRelayed)}</td></tr>)}
        {!nodes.length && <tr><td colSpan={9} className="empty-cell">No privacy-safe peer rows were returned.</td></tr>}
      </tbody></table></div>
      <p className="table-footnote">“Relayed” means the peer was first to deliver a block to the explorer vantage node; it does not identify the miner that found that block.</p>
    </section>
  );
}

function MiningPage({ data, diffValues, pulseTimes }: { data: DashboardData; diffValues: Array<number | null>; pulseTimes: number[] }) {
  return (
    <section className="mining-layout page-stack">
      <div className="privacy-callout"><GitMerge size={21} /><div><b>Public network mining only</b><span>This page has no connection to any personal miner, bridge, worker name, wallet, local node or Prometheus endpoint.</span></div></div>
      <div className="metric-grid mining-metrics">
        <MetricCard icon={<Gauge size={19} />} label="Network hashrate" value={displayHashrate(data.hashrate)} sub="Public network estimate" accent />
        <MetricCard icon={<Activity size={19} />} label="BPS" value={displayNumber(data.bps)} sub="Block production" />
        <MetricCard icon={<CircleDollarSign size={19} />} label="Miner payout" value={`${displayNumber(minerPayout(data.reward))} ZKAS`} sub="100% of gross block emission" />
        <MetricCard icon={<GitMerge size={19} />} label="Co-located peers" value={displayNumber(data.merged.found)} sub="Kaspa node detected" />
      </div>
      <div className="panel"><div className="panel-head"><div><span className="panel-icon"><Gauge size={20} /></span><h2>Network difficulty</h2></div><span className="range-chip">15M</span></div><SparkChart values={diffValues} labels={pulseTimes} height={240} /></div>
      <MergedPanel data={data} />
    </section>
  );
}

function BlocksTable({ blocks, onSelect, expanded = false }: { blocks: BlockRow[]; onSelect: (hash: string) => void; expanded?: boolean }) {
  return (
    <section className={`panel table-panel ${expanded ? 'expanded' : ''}`}>
      <div className="panel-head"><div><span className="panel-icon"><Boxes size={20} /></span><h2>Blocks</h2></div><span className="live-mini"><i /> LIVE</span></div>
      <div className="table-scroll"><table><thead><tr><th>Hash</th><th>Age</th><th>DAA</th><th>Blue score</th><th>Txs</th><th>Difficulty</th></tr></thead><tbody>
        {blocks.map((b, i) => <tr key={`${b.hash}-${i}`}><td><button className="hash-link" onClick={() => onSelect(b.hash)}><Hash size={14} />{short(b.hash, 8)}</button></td><td>{age(b.timestamp)}</td><td>{displayNumber(b.daaScore, true)}</td><td>{displayNumber(b.blueScore, true)}</td><td><span className="pill">{b.txCount}</span></td><td>{displayNumber(b.difficulty, true)}</td></tr>)}
        {!blocks.length && <tr><td colSpan={6} className="empty-cell">No recent public block data.</td></tr>}
      </tbody></table></div>
    </section>
  );
}

function TransactionsTable({ txs, onSelect, expanded = false }: { txs: Array<TxRow & { blockHash: string; timestamp: number }>; onSelect: (id: string) => void; expanded?: boolean }) {
  return (
    <section className={`panel table-panel ${expanded ? 'expanded' : ''}`}>
      <div className="panel-head"><div><span className="panel-icon"><LockKeyhole size={20} /></span><h2>Transactions</h2></div><span className="privacy-chip"><ShieldCheck size={14} /> PRIVACY-AWARE</span></div>
      <div className="table-scroll"><table><thead><tr><th>Tx ID</th><th>Age</th><th>Type</th><th>Actions</th><th>Block</th></tr></thead><tbody>
        {txs.map((tx, i) => <tr key={`${tx.id}-${i}`}><td><button className="hash-link" onClick={() => onSelect(tx.id)}><LockKeyhole size={14} />{short(tx.id, 8)}</button></td><td>{age(tx.timestamp)}</td><td><span className="shield-pill">{tx.kind}</span></td><td>{tx.shieldedActions ?? '—'}</td><td><code className="soft-code">{short(tx.blockHash, 6)}</code></td></tr>)}
        {!txs.length && <tr><td colSpan={5} className="empty-cell">No recent public transaction data.</td></tr>}
      </tbody></table></div>
    </section>
  );
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function blockRelationships(data: unknown) {
  const root = recordValue(data);
  const header = recordValue(root.header);
  const verbose = recordValue(root.verboseData);
  const parentGroups = Array.isArray(header.parents) ? header.parents : [];
  const parents = [...new Set(parentGroups.flatMap((group) => stringList(recordValue(group).parentHashes)))];
  return {
    header,
    verbose,
    parents,
    selectedParent: typeof verbose.selectedParentHash === 'string' ? verbose.selectedParentHash : null,
    mergeBlues: stringList(verbose.mergeSetBluesHashes),
    mergeReds: stringList(verbose.mergeSetRedsHashes),
    children: stringList(verbose.childrenHashes),
  };
}

function RelationshipHashes({ label, values, onSelect }: { label: string; values: string[]; onSelect: (value: string) => void }) {
  return (
    <div className="relationship-group">
      <span>{label}</span>
      <div>
        {values.slice(0, 16).map((value) => <button key={value} onClick={() => onSelect(value)}><Hash size={12} />{short(value, 7)}</button>)}
        {!values.length && <em>None reported</em>}
      </div>
    </div>
  );
}

function BlockDetailContent({ data, onSelect }: { data: unknown; onSelect: (value: string) => void }) {
  const relationships = blockRelationships(data);
  const { header, verbose } = relationships;
  const txs = Array.isArray(recordValue(data).transactions) ? recordValue(data).transactions as unknown[] : [];
  const timestamp = typeof header.timestamp === 'number' || typeof header.timestamp === 'string'
    ? new Date(normalizeDetailTimestamp(header.timestamp)).toLocaleString()
    : '—';

  return (
    <div className="block-detail-content">
      <div className="detail-summary-grid">
        <div><span>DAA score</span><b>{String(header.daaScore ?? '—')}</b></div>
        <div><span>Blue score</span><b>{String(header.blueScore ?? '—')}</b></div>
        <div><span>Transactions</span><b>{txs.length}</b></div>
        <div><span>Timestamp</span><b>{timestamp}</b></div>
      </div>
      {relationships.selectedParent && <div className="selected-parent"><span>Selected parent</span><button onClick={() => onSelect(relationships.selectedParent!)}><GitMerge size={14} />{short(relationships.selectedParent, 10)}</button></div>}
      <RelationshipHashes label="Unique parents" values={relationships.parents} onSelect={onSelect} />
      <RelationshipHashes label="Merge-set blues" values={relationships.mergeBlues} onSelect={onSelect} />
      <RelationshipHashes label="Merge-set reds" values={relationships.mergeReds} onSelect={onSelect} />
      <RelationshipHashes label="Children" values={relationships.children} onSelect={onSelect} />
      <p className="privacy-note"><ShieldCheck size={16} /> These are public consensus relationships. Shielded wallet identities, balances and transferred amounts are not shown.</p>
    </div>
  );
}

function normalizeDetailTimestamp(value: string | number) {
  const n = Number(value);
  if (Number.isFinite(n)) return n < 10_000_000_000 ? n * 1000 : n;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function DetailDrawer({ detail, onClose, onSelect }: { detail: Detail; onClose: () => void; onSelect: (value: string) => void }) {
  return (
    <div className="drawer-backdrop" onMouseDown={(e) => { if (e.currentTarget === e.target) onClose(); }}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Search result">
        <div className="drawer-head"><div><span className="eyebrow">{detail.type === 'privacy' ? 'Privacy notice' : `${detail.type} result`}</span><h2>{short(detail.query, 14)}</h2></div><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button></div>
        {detail.type === 'privacy'
          ? <div className="privacy-result"><ShieldCheck size={34} /><h3>Address activity stays private</h3><p>{String((detail.data as { message?: string }).message || '')}</p></div>
          : detail.type === 'block'
            ? <BlockDetailContent data={detail.data} onSelect={onSelect} />
            : <div className="detail-list">{objectEntries(detail.data).map(([key, value]) => <div key={key}><span>{key}</span><code>{value}</code></div>)}</div>}
      </aside>
    </div>
  );
}

export default App;
