import { computeNlInfectieradarData, convertRivmRecords, mergeNlInfectieradarRows, parseSemicolonCsv } from './nl_infectieradar';
import type { TimeseriesData, Datapoint } from '../utils';

describe('parseSemicolonCsv Tests', () => {
    test('parses semicolon-separated CSV correctly', () => {
        const csv = `WEEK;SAMPLES_N;PATHOGEN;PERC;WEEK_LABEL
2022-09-26;57;Adenovirus;0,00;26 sep t/m 2 okt '22
2022-09-26;57;Influenza A;3,51;26 sep t/m 2 okt '22`;

        const result = parseSemicolonCsv(csv);
        expect(result.length).toBe(2);
        expect(result[0]["WEEK"]).toBe("2022-09-26");
        expect(result[0]["SAMPLES_N"]).toBe("57");
        expect(result[0]["PATHOGEN"]).toBe("Adenovirus");
        expect(result[0]["PERC"]).toBe("0,00");
        expect(result[0]["WEEK_LABEL"]).toBe("26 sep t/m 2 okt '22");
        expect(result[1]["PATHOGEN"]).toBe("Influenza A");
        expect(result[1]["PERC"]).toBe("3,51");
    });

    test('handles empty input', () => {
        const csv = `WEEK;SAMPLES_N;PATHOGEN;PERC;WEEK_LABEL`;
        const result = parseSemicolonCsv(csv);
        expect(result.length).toBe(0);
    });
});

describe('computeNlInfectieradarData Tests', () => {
    test('processes NL pathogen data correctly', () => {
        const input = [
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'SARS-CoV-2', PERC: '10,00', WEEK_LABEL: '2 jan t/m 8 jan \'23' },
            { WEEK: '2023-01-09', SAMPLES_N: '120', PATHOGEN: 'SARS-CoV-2', PERC: '5,00', WEEK_LABEL: '9 jan t/m 15 jan \'23' },
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'RSV', PERC: '3,50', WEEK_LABEL: '2 jan t/m 8 jan \'23' },
        ];

        const result: TimeseriesData = computeNlInfectieradarData(input);

        expect(result.dates).toEqual(['2023-01-02', '2023-01-09']);

        // Check SARS-CoV-2 series
        const covid = result.series.find(s => s.name === 'SARS-CoV-2 Positivity');
        expect(covid).toBeDefined();
        expect(covid?.type).toBe('raw');
        expect(covid?.frequencyInDays).toBe(7);
        expect((covid?.values[0] as Datapoint).tests).toBe(100);
        expect((covid?.values[0] as Datapoint).positive).toBe(10); // 10% of 100
        expect((covid?.values[1] as Datapoint).tests).toBe(120);
        expect((covid?.values[1] as Datapoint).positive).toBe(6); // 5% of 120

        // Check RSV series
        const rsv = result.series.find(s => s.name === 'RSV Positivity');
        expect(rsv).toBeDefined();
        expect((rsv?.values[0] as Datapoint).tests).toBe(100);
        expect((rsv?.values[0] as Datapoint).positive).toBe(4); // 3.5% of 100 = 3.5, rounded to 4
    });

    test('aggregates Influenza subtypes', () => {
        const input = [
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'Influenza A', PERC: '5,00', WEEK_LABEL: '' },
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'Influenza B', PERC: '2,00', WEEK_LABEL: '' },
        ];

        const result: TimeseriesData = computeNlInfectieradarData(input);

        // Should have a single "Influenza" series (not A and B separately)
        const influenza = result.series.find(s => s.name === 'Influenza Positivity');
        expect(influenza).toBeDefined();

        // Aggregated: the same 100 samples are tested for both, 5 + 2 = 7 positive
        expect((influenza?.values[0] as Datapoint).tests).toBe(100);
        expect((influenza?.values[0] as Datapoint).positive).toBe(7);

        // Should NOT have separate Influenza A or B series
        expect(result.series.find(s => s.name === 'Influenza A Positivity')).toBeUndefined();
        expect(result.series.find(s => s.name === 'Influenza B Positivity')).toBeUndefined();
    });

    test('does not aggregate Parainfluenza with Influenza', () => {
        const input = [
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'Influenza A', PERC: '5,00', WEEK_LABEL: '' },
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'Parainfluenzavirussen', PERC: '3,00', WEEK_LABEL: '' },
        ];

        const result: TimeseriesData = computeNlInfectieradarData(input);

        // Should have separate Influenza and Parainfluenza series
        const influenza = result.series.find(s => s.name === 'Influenza Positivity');
        const parainfluenza = result.series.find(s => s.name === 'Parainfluenza Positivity');
        expect(influenza).toBeDefined();
        expect(parainfluenza).toBeDefined();
        expect((influenza?.values[0] as Datapoint).tests).toBe(100);
        expect((parainfluenza?.values[0] as Datapoint).tests).toBe(100);
    });

    test('handles comma decimal separator in PERC', () => {
        const input = [
            { WEEK: '2023-01-02', SAMPLES_N: '200', PATHOGEN: 'Adenovirus', PERC: '3,51', WEEK_LABEL: '' },
        ];

        const result: TimeseriesData = computeNlInfectieradarData(input);

        const adeno = result.series.find(s => s.name === 'Adenovirus Positivity');
        expect(adeno).toBeDefined();
        expect((adeno?.values[0] as Datapoint).tests).toBe(200);
        // 3.51% of 200 = 7.02, rounded to 7
        expect((adeno?.values[0] as Datapoint).positive).toBe(7);
    });

    test('handles zero percentage correctly', () => {
        const input = [
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'SARS-CoV-2', PERC: '0,00', WEEK_LABEL: '' },
        ];

        const result: TimeseriesData = computeNlInfectieradarData(input);

        const covid = result.series.find(s => s.name === 'SARS-CoV-2 Positivity');
        expect(covid).toBeDefined();
        expect((covid?.values[0] as Datapoint).positive).toBe(0);
        expect((covid?.values[0] as Datapoint).tests).toBe(100);
    });

    test('handles empty input', () => {
        const input: Record<string, string>[] = [];
        const result: TimeseriesData = computeNlInfectieradarData(input);

        expect(result.dates).toEqual([]);
        expect(result.series).toEqual([]);
    });

    test('handles missing dates in some pathogens', () => {
        const input = [
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'SARS-CoV-2', PERC: '10,00', WEEK_LABEL: '' },
            { WEEK: '2023-01-09', SAMPLES_N: '100', PATHOGEN: 'SARS-CoV-2', PERC: '8,00', WEEK_LABEL: '' },
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'RSV', PERC: '5,00', WEEK_LABEL: '' },
            // RSV has no data for 2023-01-09
        ];

        const result: TimeseriesData = computeNlInfectieradarData(input);

        const rsv = result.series.find(s => s.name === 'RSV Positivity');
        expect(rsv).toBeDefined();
        // First date has data
        expect((rsv?.values[0] as Datapoint).tests).toBe(100);
        expect((rsv?.values[0] as Datapoint).positive).toBe(5);
        // Second date has no data (defaults to 0)
        expect((rsv?.values[1] as Datapoint).tests).toBe(0);
        expect((rsv?.values[1] as Datapoint).positive).toBe(0);
    });

    test('does not create series from invalid rows', () => {
        const input = [
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'SARS-CoV-2', PERC: '10,00', WEEK_LABEL: '' },
            // Invalid: missing date, should not create "Rhinovirus Positivity" series
            { WEEK: '', SAMPLES_N: '100', PATHOGEN: 'Rhinovirus', PERC: '5,00', WEEK_LABEL: '' },
            // Invalid: bad percent, should not create "Adenovirus Positivity" series
            { WEEK: '2023-01-02', SAMPLES_N: '100', PATHOGEN: 'Adenovirus', PERC: 'bad', WEEK_LABEL: '' },
        ];

        const result: TimeseriesData = computeNlInfectieradarData(input);

        expect(result.series.map(s => s.name)).toEqual(['SARS-CoV-2 Positivity']);
    });
});

describe('convertRivmRecords Tests', () => {
    const weeksOf = (weeks: number[], now: string) =>
        convertRivmRecords(weeks.map(week => ({ week, RSV: 1, samples_n: 100 })), new Date(now)).map(row => row["WEEK"]).reverse();

    test('converts records to dashboard CSV rows', () => {
        const rows = convertRivmRecords([{ _id: 52, week: 51, 'SARS-CoV-2': 27.54, RSV: null, samples_n: 69 }], new Date('2026-12-29T12:00:00Z'));

        expect(rows).toEqual([{ WEEK: '2026-12-14', SAMPLES_N: '69', PATHOGEN: 'SARS-CoV-2', PERC: '27.54' }]);
    });

    test('derives years across the turn of the year', () => {
        expect(weeksOf([52, 1, 51], '2026-12-29T12:00:00Z')).toEqual(['2025-12-22', '2025-12-29', '2026-12-14']);
        expect(weeksOf([51, 52, 53, 1], '2027-01-12T12:00:00Z')).toEqual(['2026-12-14', '2026-12-21', '2026-12-28', '2027-01-04']);
    });

    test('dates the last week to the previous year when it has not started this year', () => {
        expect(weeksOf([52, 53], '2027-01-05T12:00:00Z')).toEqual(['2026-12-21', '2026-12-28']);
    });

    test('dates week 1 correctly when it starts in the previous calendar year', () => {
        expect(weeksOf([52, 1], '2025-12-31T12:00:00Z')).toEqual(['2025-12-22', '2025-12-29']);
    });

    test('rejects invalid weeks', () => {
        expect(() => weeksOf([0], '2026-12-29T12:00:00Z')).toThrow('Invalid week');
    });
});

describe('mergeNlInfectieradarRows Tests', () => {
    test('keeps history, replaces overlapping weeks and adds newer weeks', () => {
        const row = (WEEK: string, PATHOGEN: string, PERC: string) => ({ WEEK, SAMPLES_N: '100', PATHOGEN, PERC });
        const merged = mergeNlInfectieradarRows(
            [row('2026-11-09', 'Influenza A', '1,00'), row('2026-11-16', 'Influenza A', '2,00'), row('2026-11-16', 'Influenza B', '1,00')],
            [row('2026-11-16', 'Influenza', '5'), row('2026-11-23', 'Influenza', '6')]
        );
        const result = computeNlInfectieradarData(merged);

        expect(result.dates).toEqual(['2026-11-09', '2026-11-16', '2026-11-23']);
        expect(result.series.map(s => s.name)).toEqual(['Influenza Positivity']);
        expect(result.series[0].values).toEqual([{ positive: 1, tests: 100 }, { positive: 5, tests: 100 }, { positive: 6, tests: 100 }]);
    });
});
