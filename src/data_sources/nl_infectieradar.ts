import { downloadAndSaveCsv, getAbsolutePath, isoWeekToDate, parseDelimited } from "./ioUtils";
import type { TimeseriesData, PositivitySeries } from "../utils";
import { promises as fs } from "fs";

// The dashboard CSV has the full history but its content can lag by many weeks. RIVM open data publishes
// the same results (dataset "res-ari-surveillance", table "tab_iles_virological_results_wk_general_website")
// weekly, but only for the last 52 weeks.
const RIVM_RECENT_URL = "https://data.rivm.nl/opendata/api/action/datastore_search?resource_id=fb0f331f-0a0e-41dc-a20a-7d579b158962&limit=32000";
const RIVM_RECENT_FILE = "nl_infectieradar_recent.json";
const RIVM_NON_PATHOGEN_FIELDS = ["_id", "week", "samples_n"];

export type RivmRecord = Record<string, number | string | null>;

export async function downloadNlInfectieradarData(filename: string = "data_pathogens.csv") {
    const filePath = getAbsolutePath(`./data/${filename}`);
    const url = `https://dashboard.infectieradar.nl/data/${filename}`;
    await downloadAndSaveCsv(url, filePath);
}

/**
 * Parse semicolon-separated CSV content (used by NL Infectieradar data).
 * The NL data uses semicolons as delimiters and commas as decimal separators.
 */
export function parseSemicolonCsv(csvContent: string): Record<string, string>[] {
    return parseDelimited(csvContent, ";", "semicolon-separated CSV");
}

/**
 * Loads the recent weeks from RIVM open data. The dashboard CSV is usable on its own, so a failure
 * here is only logged.
 */
export async function loadRecentNlInfectieradarRows(): Promise<Record<string, string>[]> {
    try {
        const filePath = getAbsolutePath(`./data/${RIVM_RECENT_FILE}`);
        await downloadAndSaveCsv(RIVM_RECENT_URL, filePath);
        const response = JSON.parse(await fs.readFile(filePath, "utf-8"));
        return convertRivmRecords(response.result.records);
    } catch (error) {
        console.warn(`Recent NL Infectieradar weeks unavailable, using dashboard CSV only: ${error instanceof Error ? error.message : String(error)}`);
        return [];
    }
}

/**
 * Converts RIVM records (one per week, one field per pathogen) to rows of the dashboard CSV format.
 *
 * Records are in chronological order and contain only ISO week numbers. The last one is dated to its
 * most recent occurrence that already started; going back, the year decreases when the week number increases.
 */
export function convertRivmRecords(records: RivmRecord[], now: Date = new Date()): Record<string, string>[] {
    const today = now.toISOString().split("T")[0];
    const rows: Record<string, string>[] = [];
    let year = now.getUTCFullYear() + 1;
    let nextWeek: number | undefined;

    for (const record of [...records].reverse()) {
        const week = Number(record["week"]);
        if (!Number.isInteger(week) || week < 1 || week > 53) {
            throw new Error(`Invalid week in RIVM Infectieradar data: ${record["week"]}`);
        }
        if (nextWeek === undefined) {
            while (isoWeekToDate(year, week) > today) year--;
        } else if (week > nextWeek) {
            year--;
        }
        nextWeek = week;

        for (const [field, value] of Object.entries(record)) {
            if (RIVM_NON_PATHOGEN_FIELDS.includes(field) || value === null || value === "") continue;
            rows.push({
                WEEK: isoWeekToDate(year, week),
                SAMPLES_N: String(record["samples_n"]),
                PATHOGEN: field,
                PERC: String(value),
            });
        }
    }
    return rows;
}

/** Merges both sources; recent rows replace whole weeks because they include late lab results. */
export function mergeNlInfectieradarRows(rows: Record<string, string>[], recentRows: Record<string, string>[]): Record<string, string>[] {
    const recentWeeks = new Set(recentRows.map(row => row["WEEK"]));
    return [...rows.filter(row => !recentWeeks.has(row["WEEK"])), ...recentRows];
}

/**
 * Compute positivity data from NL Infectieradar data_pathogens.csv.
 * 
 * CSV columns (semicolon-separated):
 * - WEEK: Start date of reporting week (YYYY-MM-DD)
 * - SAMPLES_N: Number of samples tested that week
 * - PATHOGEN: Name of detected pathogen (e.g., "SARS-CoV-2", "Influenza A")
 * - PERC: Percentage positive (comma as decimal separator, e.g., "3,51")
 * - WEEK_LABEL: Human-readable Dutch week label
 */
export function computeNlInfectieradarData(data: Record<string, string>[]): TimeseriesData {
    // Group by date and pathogen
    const groupedData = new Map<string, Map<string, { tests: number, positive: number }>>();
    const uniquePathogens = new Set<string>();

    data.forEach(row => {
        const datum = row["WEEK"] || "";
        const pathogen = normalizePathogenName(row["PATHOGEN"] || "");
        const samplesN = parseInt(row["SAMPLES_N"] || "0", 10);
        // PERC uses comma as decimal separator
        const perc = parseFloat((row["PERC"] || "0").replace(",", "."));

        if (!datum || !pathogen || isNaN(samplesN) || isNaN(perc)) {
            return;
        }
        uniquePathogens.add(pathogen);

        if (!groupedData.has(datum)) {
            groupedData.set(datum, new Map());
        }
        const dateGroup = groupedData.get(datum)!;

        if (!dateGroup.has(pathogen)) {
            dateGroup.set(pathogen, { tests: 0, positive: 0 });
        }
        const stats = dateGroup.get(pathogen)!;

        // For aggregated pathogens (e.g., Influenza A + B -> Influenza), positives are summed.
        // Every sample is tested for all pathogens, so the samples are shared and counted once.
        // positive count = perc/100 * samplesN (rounded to avoid floating point issues)
        const positiveCount = (perc / 100) * samplesN;
        stats.tests = Math.max(stats.tests, samplesN);
        stats.positive += positiveCount;
    });

    const dates = [...groupedData.keys()].sort();

    const allSeries: PositivitySeries[] = [...uniquePathogens].map(pathogen => ({
        name: `${pathogen} Positivity`,
        values: dates.map(date => {
            const stats = groupedData.get(date)?.get(pathogen);
            return {
                positive: stats ? Math.round(stats.positive) : 0,
                tests: stats ? stats.tests : 0
            };
        }),
        type: 'raw' as const,
        frequencyInDays: 7,
        dataType: 'positivity' as const
    }));

    return {
        dates,
        series: allSeries
    };
}

/**
 * Normalize pathogen names to aggregate subtypes.
 * E.g., "Influenza A" and "Influenza B" → "Influenza"
 */
function normalizePathogenName(name: string): string {
    if (name.includes("Parainfluenza")) return "Parainfluenza";
    if (name.includes("Influenza")) return "Influenza";
    return name;
}
