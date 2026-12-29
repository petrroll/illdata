import { datapointToPercentage, trendFromRatio, type Datapoint, type TimeseriesData, type PositivitySeries, type TrendSuffixMarker } from "./utils";

// Pure helpers for the prototype "Explore" screen (explore.html). Kept DOM-free so they
// can be unit-tested and reused once more (wastewater / non-European) sources are added.

export const EXPLORE_PATHOGENS = ['SARS-CoV-2', 'Influenza', 'RSV'] as const;
export type ExplorePathogen = typeof EXPLORE_PATHOGENS[number];
export type ExploreSurvtype = 'both' | 'primary care sentinel' | 'non-sentinel';

// Minimum number of tests in a window before positivity is considered meaningful.
export const MIN_TESTS_FOR_LEVEL = 10;
export const MIN_TESTS_FOR_TREND = 20;
export const TREND_WINDOW_WEEKS = 4;

export interface Tile {
    code: string;   // ISO 3166-1 alpha-2 (or a pseudo code such as "EU")
    name: string;   // Display name; for ERVISS countries this matches the ECDC `countryname`
    col: number;
    row: number;
}

// Square tile-grid cartogram of Europe. Every country gets the same visual weight, which
// keeps small countries (MT, LU, CY, LI) tappable on mobile — unlike a geographic map.
export const EUROPE_TILES: Tile[] = [
    { code: 'IS', name: 'Iceland', col: 0, row: 0 },
    { code: 'NO', name: 'Norway', col: 4, row: 0 },
    { code: 'SE', name: 'Sweden', col: 5, row: 0 },
    { code: 'FI', name: 'Finland', col: 6, row: 0 },
    { code: 'IE', name: 'Ireland', col: 1, row: 1 },
    { code: 'GB', name: 'United Kingdom', col: 2, row: 1 },
    { code: 'DK', name: 'Denmark', col: 4, row: 1 },
    { code: 'EE', name: 'Estonia', col: 6, row: 1 },
    { code: 'NL', name: 'Netherlands', col: 3, row: 2 },
    { code: 'DE', name: 'Germany', col: 4, row: 2 },
    { code: 'PL', name: 'Poland', col: 5, row: 2 },
    { code: 'LV', name: 'Latvia', col: 6, row: 2 },
    { code: 'BE', name: 'Belgium', col: 2, row: 3 },
    { code: 'LU', name: 'Luxembourg', col: 3, row: 3 },
    { code: 'CZ', name: 'Czechia', col: 4, row: 3 },
    { code: 'SK', name: 'Slovakia', col: 5, row: 3 },
    { code: 'LT', name: 'Lithuania', col: 6, row: 3 },
    { code: 'FR', name: 'France', col: 1, row: 4 },
    { code: 'CH', name: 'Switzerland', col: 2, row: 4 },
    { code: 'LI', name: 'Liechtenstein', col: 3, row: 4 },
    { code: 'AT', name: 'Austria', col: 4, row: 4 },
    { code: 'HU', name: 'Hungary', col: 5, row: 4 },
    { code: 'RO', name: 'Romania', col: 6, row: 4 },
    { code: 'PT', name: 'Portugal', col: 0, row: 5 },
    { code: 'ES', name: 'Spain', col: 1, row: 5 },
    { code: 'IT', name: 'Italy', col: 3, row: 5 },
    { code: 'SI', name: 'Slovenia', col: 4, row: 5 },
    { code: 'HR', name: 'Croatia', col: 5, row: 5 },
    { code: 'BG', name: 'Bulgaria', col: 6, row: 5 },
    { code: 'TR', name: 'Türkiye', col: 7, row: 5 },
    { code: 'MT', name: 'Malta', col: 3, row: 6 },
    { code: 'GR', name: 'Greece', col: 6, row: 6 },
    { code: 'CY', name: 'Cyprus', col: 7, row: 6 },
];

const EUROPE_WORLD_OFFSET = { col: 4, row: 0 };

// Coarse world tile grid: Europe (shifted) plus the non-European countries that appear in
// the data-source catalogue. Good enough for a "where do we have data" overview.
export const WORLD_TILES: Tile[] = [
    { code: 'CA', name: 'Canada', col: 0, row: 1 },
    { code: 'US', name: 'United States', col: 0, row: 2 },
    ...EUROPE_TILES.map(tile => ({ ...tile, col: tile.col + EUROPE_WORLD_OFFSET.col, row: tile.row + EUROPE_WORLD_OFFSET.row })),
    { code: 'ZA', name: 'South Africa', col: 9, row: 9 },
    { code: 'KR', name: 'Republic of Korea', col: 14, row: 3 },
    { code: 'AU', name: 'Australia', col: 14, row: 8 },
    { code: 'NZ', name: 'New Zealand', col: 15, row: 9 },
];

export function gridSize(tiles: Tile[]): { cols: number; rows: number } {
    return {
        cols: Math.max(...tiles.map(t => t.col)) + 1,
        rows: Math.max(...tiles.map(t => t.row)) + 1,
    };
}

export function tileByName(tiles: Tile[], name: string): Tile | undefined {
    return tiles.find(tile => tile.name === name);
}

// Weeks that report detections without a test count (common in ERVISS non-sentinel data)
// have no denominator, so they are skipped instead of inflating positivity above 100 %.
function addDatapoints(a: Datapoint, b: Datapoint | undefined): Datapoint {
    if (!b || !(b.tests > 0)) return a;
    return { positive: a.positive + b.positive, tests: a.tests + b.tests };
}

/**
 * Collapses ERVISS raw positivity series into one weekly (positive, tests) series per
 * country for the given pathogen and surveillance type ("both" sums sentinel and
 * non-sentinel). Averaged series are ignored; the aggregate is recomputed on demand.
 */
export function buildCountryWeekly(data: TimeseriesData, pathogen: ExplorePathogen, survtype: ExploreSurvtype): Map<string, Datapoint[]> {
    const result = new Map<string, Datapoint[]>();
    for (const series of data.series) {
        if (series.dataType !== 'positivity' || series.type !== 'raw' || !series.country) continue;
        if (!series.name.startsWith(`${pathogen} Positivity`)) continue;
        if (survtype !== 'both' && series.survtype !== survtype) continue;
        const values = (series as PositivitySeries).values;
        const existing = result.get(series.country);
        result.set(series.country, existing
            ? existing.map((value, i) => addDatapoints(value, values[i]))
            : values.map(value => addDatapoints({ positive: 0, tests: 0 }, value)));
    }
    return result;
}

function sumWindow(values: Datapoint[], start: number, endExclusive: number): Datapoint {
    let total: Datapoint = { positive: 0, tests: 0 };
    for (let i = Math.max(0, start); i < Math.min(values.length, endExclusive); i++) {
        total = addDatapoints(total, values[i]);
    }
    return total;
}

/** Positivity (%) over the `windowWeeks` weeks ending at `index`, or null when too few tests. */
export function positivityAt(values: Datapoint[], index: number, windowWeeks: number = 1, minTests: number = MIN_TESTS_FOR_LEVEL): number | null {
    if (index < 0 || index >= values.length) return null;
    const total = sumWindow(values, index - windowWeeks + 1, index + 1);
    if (total.tests < minTests) return null;
    return datapointToPercentage(total);
}

/**
 * Ratio of positivity in the `windowWeeks` ending at `index` vs. the `windowWeeks` before
 * that — the same "28-day ratio" the dashboard trends table uses, but evaluable at any week
 * so the map can be scrubbed through time.
 */
export function trendRatioAt(values: Datapoint[], index: number, windowWeeks: number = TREND_WINDOW_WEEKS, minTests: number = MIN_TESTS_FOR_TREND): number | null {
    if (index < 0 || index >= values.length) return null;
    const currentStart = index - windowWeeks + 1;
    const previousStart = currentStart - windowWeeks;
    if (previousStart < 0) return null;
    const current = sumWindow(values, currentStart, index + 1);
    const previous = sumWindow(values, previousStart, currentStart);
    if (current.tests < minTests || previous.tests < minTests) return null;
    const ratio = datapointToPercentage(current) / datapointToPercentage(previous);
    return Number.isFinite(ratio) ? ratio : null;
}

export function trendAt(values: Datapoint[], index: number): TrendSuffixMarker['trend'] {
    return trendFromRatio(trendRatioAt(values, index));
}

/** Index of the latest week (not after `today`) for which any country reported tests. */
export function latestIndexWithData(dates: string[], countries: Map<string, Datapoint[]>, today: string = new Date().toISOString().slice(0, 10)): number {
    for (let i = dates.length - 1; i >= 0; i--) {
        if (dates[i] > today) continue;
        for (const values of countries.values()) {
            if ((values[i]?.tests ?? 0) > 0) return i;
        }
    }
    return dates.length - 1;
}

/** Linear-interpolated quantile (0..1) of the finite values; null for an empty input. */
export function quantile(values: number[], q: number): number | null {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (sorted.length === 0) return null;
    const pos = (sorted.length - 1) * Math.min(1, Math.max(0, q));
    const lower = Math.floor(pos);
    const upper = Math.ceil(pos);
    return sorted[lower] + (sorted[upper] - sorted[lower]) * (pos - lower);
}

type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: Rgb, b: Rgb, t: number): string {
    const clamped = Math.min(1, Math.max(0, t));
    const channel = (i: number) => Math.round(a[i] + (b[i] - a[i]) * clamped).toString(16).padStart(2, '0');
    return `#${channel(0)}${channel(1)}${channel(2)}`;
}

// Same red/green as the dashboard trends table so the semantics carry over.
const TREND_RISING = hexToRgb('#c62828');
const TREND_FALLING = hexToRgb('#2e7d32');
const TREND_FLAT_HEX = '#eeeeee';
const TREND_FLAT = hexToRgb(TREND_FLAT_HEX);
const LEVEL_LOW = hexToRgb('#f3f7fb');
const LEVEL_HIGH = hexToRgb('#1f4e79');
export const NO_DATA_COLOR = '#ffffff';

/**
 * Diverging colour for a trend ratio. Uses log2 so a doubling and a halving are equally
 * saturated; the ±10 % neutral band of trendFromRatio maps to plain grey.
 */
export function trendColor(ratio: number | null): string {
    if (ratio === null || !Number.isFinite(ratio) || ratio <= 0) return NO_DATA_COLOR;
    if (trendFromRatio(ratio) === 'neutral') return TREND_FLAT_HEX;
    const intensity = Math.min(1, Math.abs(Math.log2(ratio)));
    return mix(TREND_FLAT, ratio > 1 ? TREND_RISING : TREND_FALLING, 0.25 + 0.75 * intensity);
}

/** Sequential colour for a positivity level relative to `max` (e.g. a high quantile). */
export function levelColor(value: number | null, max: number): string {
    if (value === null || !Number.isFinite(value)) return NO_DATA_COLOR;
    if (!(max > 0)) return mix(LEVEL_LOW, LEVEL_HIGH, 0);
    return mix(LEVEL_LOW, LEVEL_HIGH, value / max);
}

/** Black or white text, whichever reads better on the given background. */
export function textColorFor(background: string): string {
    const [r, g, b] = hexToRgb(background);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.6 ? '#222222' : '#ffffff';
}

export function trendArrow(ratio: number | null): string {
    switch (trendFromRatio(ratio)) {
        case 'negative': return '▲';
        case 'positive': return '▼';
        case 'neutral': return '▶';
        default: return '·';
    }
}

// ---------------------------------------------------------------- scalar signals
// Wastewater loads and hospitalisation incidences are not positivity: there is no
// denominator and absolute values are not comparable across countries. They are aligned
// to the ERVISS week axis and compared against each country's own history instead.

/** ISO 8601 week key ("2026-W51") for a YYYY-MM-DD date. */
export function isoWeekKey(date: string): string {
    const d = new Date(`${date}T00:00:00Z`);
    const day = (d.getUTCDay() + 6) % 7; // Monday = 0
    d.setUTCDate(d.getUTCDate() - day + 3); // Thursday decides the ISO year
    const year = d.getUTCFullYear();
    const firstThursday = new Date(Date.UTC(year, 0, 4));
    firstThursday.setUTCDate(firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3);
    const week = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 86400000));
    return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Re-indexes weekly `values` (on `sourceDates`) onto `targetDates` by ISO week; missing weeks become null. */
export function alignWeekly(targetDates: string[], sourceDates: string[], values: (number | null)[]): (number | null)[] {
    const byWeek = new Map<string, number | null>();
    sourceDates.forEach((date, i) => byWeek.set(isoWeekKey(date), values[i] ?? null));
    return targetDates.map(date => byWeek.get(isoWeekKey(date)) ?? null);
}

function windowMean(values: (number | null)[], start: number, endExclusive: number): number | null {
    const window: number[] = [];
    for (let i = Math.max(0, start); i < Math.min(values.length, endExclusive); i++) {
        const value = values[i];
        if (value !== null && Number.isFinite(value)) window.push(value);
    }
    // Require at least half of the window to be reported.
    if (window.length * 2 < endExclusive - start) return null;
    return window.reduce((a, b) => a + b, 0) / window.length;
}

/** Mean of the `windowWeeks` ending at `index` divided by the mean of the window before it. */
export function scalarTrendRatioAt(values: (number | null)[], index: number, windowWeeks: number = TREND_WINDOW_WEEKS): number | null {
    if (index < 0 || index >= values.length) return null;
    const currentStart = index - windowWeeks + 1;
    const previousStart = currentStart - windowWeeks;
    if (previousStart < 0) return null;
    const current = windowMean(values, currentStart, index + 1);
    const previous = windowMean(values, previousStart, currentStart);
    if (current === null || previous === null || !(previous > 0)) return null;
    return current / previous;
}

/** Value at `index` as a percentage of `reference` (e.g. the series' own 95th percentile). */
export function relativeLevelAt(values: (number | null)[], index: number, reference: number | null): number | null {
    const value = values[index];
    if (value === null || value === undefined || reference === null || !(reference > 0)) return null;
    return (value / reference) * 100;
}
