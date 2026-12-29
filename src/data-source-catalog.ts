// Catalogue of candidate data sources collected in issue #216 ("More data sources"),
// plus the sources illmeter already integrates. It drives the coverage map / backlog
// table on the prototype Explore screen (explore.html).
//
// `access` is a first-pass triage, to be verified before integrating a source:
//   - integrated: already processed by src/data_processor.ts
//   - open-data:  a machine-readable download / API is known to exist
//   - dashboard:  interactive dashboard only (would need scraping or an undocumented API)
//   - report:     periodic PDF/HTML reports (parseable like the SZÚ PDF, but brittle)
//   - info:       commentary, forecasts or link lists — context, not a time series

export type SourceRegion = 'global' | 'north-america' | 'europe' | 'oceania' | 'africa' | 'asia';
export type SourceKind = 'wastewater' | 'clinical' | 'forecast' | 'aggregator';
export type SourceAccess = 'integrated' | 'open-data' | 'dashboard' | 'report' | 'info';

export interface DataSourceEntry {
    name: string;
    url: string;
    region: SourceRegion;
    countries: string[]; // ISO 3166-1 alpha-2 codes; empty for global / supranational
    kind: SourceKind;
    access: SourceAccess;
    pathogens?: string[];
    note?: string;
}

export const ACCESS_RANK: Record<SourceAccess, number> = {
    integrated: 4,
    'open-data': 3,
    report: 2,
    dashboard: 1,
    info: 0,
};

export const ERVISS_SOURCE_NAME = 'ECDC ERVISS (sentinel + non-sentinel positivity)';

export const DATA_SOURCE_CATALOG: DataSourceEntry[] = [
    // Already integrated
    { name: ERVISS_SOURCE_NAME, url: 'https://github.com/EU-ECDC/Respiratory_viruses_weekly_data', region: 'europe', countries: ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IE', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'], kind: 'clinical', access: 'integrated', pathogens: ['SARS-CoV-2', 'Influenza', 'RSV'] },
    { name: 'MZČR COVID-19 PCR/antigen positivity', url: 'https://onemocneni-aktualne.mzcr.cz/', region: 'europe', countries: ['CZ'], kind: 'clinical', access: 'integrated', pathogens: ['SARS-CoV-2'] },
    { name: 'SZÚ laboratory virus surveillance', url: 'https://szu.gov.cz/publikace-szu/data/akutni-respiracni-infekce-chripka/', region: 'europe', countries: ['CZ'], kind: 'clinical', access: 'integrated', pathogens: ['SARS-CoV-2', 'Influenza', 'RSV', 'and more'] },
    { name: 'RKI AMELAG wastewater', url: 'https://github.com/robert-koch-institut/Abwassersurveillance_AMELAG', region: 'europe', countries: ['DE'], kind: 'wastewater', access: 'integrated', pathogens: ['SARS-CoV-2', 'Influenza', 'RSV'] },
    { name: 'RKI SARI hospitalisation incidence', url: 'https://github.com/robert-koch-institut/SARI-Hospitalisierungsinzidenz', region: 'europe', countries: ['DE'], kind: 'clinical', access: 'integrated' },
    { name: 'Infectieradar pathogens', url: 'https://dashboard.infectieradar.nl/', region: 'europe', countries: ['NL'], kind: 'clinical', access: 'integrated' },

    // Global
    { name: 'WHO COVID-19 wastewater dashboards', url: 'https://data.who.int/dashboards/covid19/wastewater', region: 'global', countries: [], kind: 'aggregator', access: 'info', note: 'Directory of national dashboards by region' },
    { name: 'covid-wastewater-dashboards (yoshuawuyts)', url: 'https://github.com/yoshuawuyts/covid-wastewater-dashboards', region: 'global', countries: [], kind: 'aggregator', access: 'info', note: 'Curated list of dashboards' },
    { name: 'COVIDPoops19 global map', url: 'https://ucmerced.maps.arcgis.com/apps/dashboards/c778145ea5bb4daeb58d31afee389082', region: 'global', countries: [], kind: 'aggregator', access: 'info' },
    { name: 'Our World in Data – weekly COVID-19 cases (WHO)', url: 'https://ourworldindata.org/grapher/weekly-covid-cases', region: 'global', countries: [], kind: 'clinical', access: 'open-data', pathogens: ['SARS-CoV-2'], note: 'CSV via OWID grapher / GitHub; case reporting is sparse since 2023' },
    { name: 'PHS wastewater surveillance outputs', url: 'https://publichealthscotland.scot/population-health/health-protection/respiratory-surveillance/respiratory-surveillance-systems/wastewater-surveillance/outputs/', region: 'europe', countries: ['GB'], kind: 'wastewater', access: 'open-data', pathogens: ['SARS-CoV-2'], note: 'Scotland; PHS publishes on opendata.nhs.scot' },

    // North America
    { name: 'WastewaterScan', url: 'https://data.wastewaterscan.org/', region: 'north-america', countries: ['US'], kind: 'wastewater', access: 'dashboard', pathogens: ['SARS-CoV-2', 'Influenza', 'RSV', 'Mpox', 'Measles', 'Norovirus'] },
    { name: 'CDC NWSS national wastewater data', url: 'https://www.cdc.gov/nwss/rv/COVID19-currentlevels.html', region: 'north-america', countries: ['US'], kind: 'wastewater', access: 'open-data', pathogens: ['SARS-CoV-2', 'Influenza', 'RSV'], note: 'Datasets published on data.cdc.gov' },
    { name: 'The Sick Times weekly report', url: 'https://thesicktimes.org/2025/06/03/national-covid-19-trends-june-3/', region: 'north-america', countries: ['US'], kind: 'aggregator', access: 'info' },
    { name: 'Biobot wastewater data', url: 'https://biobot.io/data/', region: 'north-america', countries: ['US'], kind: 'wastewater', access: 'open-data', pathogens: ['SARS-CoV-2', 'Mpox'], note: 'Historical CSVs on GitHub; check if still updated' },
    { name: 'State wastewater tracking (r/ZeroCovidCommunity)', url: 'https://www.reddit.com/r/ZeroCovidCommunity/comments/13cbtst/tracking_covid_wastewater_data_in_the_united/', region: 'north-america', countries: ['US'], kind: 'aggregator', access: 'info' },
    { name: 'Pandemic Mitigation Collaborative (Dr. Hoerger)', url: 'https://www.pmc19.com/', region: 'north-america', countries: ['US'], kind: 'forecast', access: 'info' },
    { name: 'JP Weiland (Bluesky)', url: 'https://bsky.app/profile/jpweiland.bsky.social', region: 'north-america', countries: ['US'], kind: 'forecast', access: 'info' },
    { name: 'COVID-19 Scenario Modeling Hub', url: 'https://covid19scenariomodelinghub.org/', region: 'north-america', countries: ['US'], kind: 'forecast', access: 'info' },
    { name: 'Government of Canada wastewater dashboard', url: 'https://health-infobase.canada.ca/wastewater/', region: 'north-america', countries: ['CA'], kind: 'wastewater', access: 'open-data', pathogens: ['SARS-CoV-2', 'Influenza', 'RSV'], note: 'Health Infobase offers CSV downloads' },
    { name: 'W-Water Canada', url: 'https://wwater.ca/', region: 'north-america', countries: ['CA'], kind: 'aggregator', access: 'info', note: 'Re-presents Government of Canada data' },
    { name: 'Newfoundland wastewater dashboard', url: 'https://www.arcgis.com/apps/dashboards/aa7f07e518b9461497b3ccc740ae4bb6', region: 'north-america', countries: ['CA'], kind: 'wastewater', access: 'dashboard' },
    { name: 'Ottawa infectious diseases data', url: 'https://www.ottawapublichealth.ca/en/reports-research-and-statistics/infectious-diseases-data-and-reports.aspx', region: 'north-america', countries: ['CA'], kind: 'wastewater', access: 'dashboard' },
    { name: 'COVID-19 Resources Canada forecast', url: 'https://lookerstudio.google.com/embed/reporting/42b886cf-d661-488e-b7d8-5c5836b55ab6/page/p_fkjfskfdwc', region: 'north-america', countries: ['CA'], kind: 'forecast', access: 'info' },
    { name: 'Canadian COVID Hazard Index', url: 'https://covid19resources.ca/covid-hazard-index/', region: 'north-america', countries: ['CA'], kind: 'forecast', access: 'info' },
    { name: 'Joe Vipond (Bluesky)', url: 'https://bsky.app/profile/jvipondmd.bsky.social/post/3ltpjmggw7c2d', region: 'north-america', countries: ['CA'], kind: 'forecast', access: 'info' },

    // Europe
    { name: 'EU wastewater surveillance dashboard (JRC)', url: 'https://arcgis.jrc.ec.europa.eu/portal/apps/dashboards/e296cdf0c0d042e6b60b07a351f2dc5c', region: 'europe', countries: [], kind: 'wastewater', access: 'dashboard', pathogens: ['SARS-CoV-2', 'Influenza', 'RSV'], note: '13 countries — potentially one source for many tiles' },
    { name: 'EU Wastewater Observatory for Public Health', url: 'https://wastewater-observatory.jrc.ec.europa.eu/#/dashboards', region: 'europe', countries: [], kind: 'aggregator', access: 'dashboard', note: 'Links supranational, national and regional dashboards' },
    { name: 'Abwassermonitoring Österreich', url: 'https://abwassermonitoring.at/dashboard/', region: 'europe', countries: ['AT'], kind: 'wastewater', access: 'dashboard' },
    { name: 'Abwassermonitoring Vorarlberg', url: 'https://dashboard.vorarlberg.at/public-dashboards/fce8dcf8b47d4b85a1a30df8d020c456?orgId=1', region: 'europe', countries: ['AT'], kind: 'wastewater', access: 'dashboard' },
    { name: 'Abwasser-Monitoring Wien', url: 'https://www.wien.gv.at/gesundheit/einrichtungen/abwassermonitoring/', region: 'europe', countries: ['AT'], kind: 'wastewater', access: 'dashboard' },
    { name: 'Sciensano wastewater surveillance', url: 'https://wastewater.sciensano.be/dashboard/covid19/en/', region: 'europe', countries: ['BE'], kind: 'wastewater', access: 'dashboard', pathogens: ['SARS-CoV-2', 'Influenza', 'RSV'] },
    { name: 'SARS-CoV-2 v odpadních vodách (ArcGIS)', url: 'https://experience.arcgis.com/experience/edf5d157c31741a3b28e9aaa99d21d93', region: 'europe', countries: ['CZ'], kind: 'wastewater', access: 'dashboard', pathogens: ['SARS-CoV-2'], note: 'ArcGIS feature services are often queryable as JSON' },
    { name: 'SSI spildevandsovervågning', url: 'https://www.ssi.dk/sygdomme-beredskab-og-forskning/sygdomsovervaagning/c/covid-19---spildevandsovervaagning', region: 'europe', countries: ['DK'], kind: 'wastewater', access: 'dashboard', pathogens: ['SARS-CoV-2'] },
    { name: 'BuDS Covid Information', url: 'https://budscovidinfo.substack.com/', region: 'europe', countries: ['GB'], kind: 'forecast', access: 'info' },
    { name: 'Koronatilastot – jätevesi', url: 'https://www.koronatilastot.fi/fi/jatevesi/', region: 'europe', countries: ['FI'], kind: 'wastewater', access: 'dashboard', pathogens: ['SARS-CoV-2'] },
    { name: 'SUM\'Eau (data.gouv.fr)', url: 'https://www.data.gouv.fr/datasets/surveillance-du-sars-cov-2-dans-les-eaux-usees-sumeau/reuses_and_dataservices/', region: 'europe', countries: ['FR'], kind: 'wastewater', access: 'open-data', pathogens: ['SARS-CoV-2'] },
    { name: 'Surveillance du Sars-Cov-2 dans les eaux usées (z8po)', url: 'https://z8po.github.io/covid-wasted-water-france#graph', region: 'europe', countries: ['FR'], kind: 'aggregator', access: 'info', note: 'Re-presents SUM\'Eau' },
    { name: 'Sum\'Eau COVID tracker (Observable)', url: 'https://observablehq.observablehq.cloud/pangea/varia/covid-sumeau', region: 'europe', countries: ['FR'], kind: 'aggregator', access: 'info' },
    { name: 'Santé publique France key numbers', url: 'https://www.santepubliquefrance.fr/dossiers/coronavirus-covid-19/english-coronavirus-key-numbers-for-covid-19-and-its-evolution-in-france-and-across-the-world', region: 'europe', countries: ['FR'], kind: 'clinical', access: 'dashboard' },
    { name: 'Suivi régional – Sum\'Eau (ARRA)', url: 'https://associationarra.wordpress.com/suivi-regional-sumeau/', region: 'europe', countries: ['FR'], kind: 'aggregator', access: 'info' },
    { name: 'Infektionsradar – viral load in wastewater', url: 'https://infektionsradar.gesund.bund.de/en/covid/sewage', region: 'europe', countries: ['DE'], kind: 'wastewater', access: 'dashboard', pathogens: ['SARS-CoV-2', 'Influenza', 'RSV'], note: 'Same AMELAG data as already integrated' },
    { name: 'RKI AMELAG weekly report', url: 'https://robert-koch-institut.github.io/Abwassersurveillance_AMELAG_-_Wochenbericht/#/', region: 'europe', countries: ['DE'], kind: 'wastewater', access: 'integrated', note: 'Report view of the already integrated AMELAG data' },
    { name: 'COVID is not over – aktuelle Infektionen', url: 'https://covidisnotover.info/aktuelle-corona-infektionen/', region: 'europe', countries: ['DE'], kind: 'aggregator', access: 'info' },
    { name: 'LAGeSo COVID-19 Bericht Berlin', url: 'https://data.lageso.de/lageso/corona/corona.html', region: 'europe', countries: ['DE'], kind: 'clinical', access: 'dashboard' },
    { name: 'NPHO respiratory infections weekly overview', url: 'https://eody.gov.gr/en/epidemiological-statistical-data/weekly-epidemiological-reports/respiratory-infections-surveillance-weekly-overview/', region: 'europe', countries: ['GR'], kind: 'clinical', access: 'report' },
    { name: 'Athens wastewater treatment plant', url: 'http://195.134.90.182/Dashboard/', region: 'europe', countries: ['GR'], kind: 'wastewater', access: 'dashboard', note: 'Plain HTTP only' },
    { name: 'NNGYK szennyvízvizsgálatok', url: 'https://www.nnk.gov.hu/index.php/koronavirus/szennyvizvizsgalatok', region: 'europe', countries: ['HU'], kind: 'wastewater', access: 'report' },
    { name: 'HPSC wastewater surveillance reports', url: 'https://www.hpsc.ie/a-z/nationalwastewatersurveillanceprogramme/2025wastewatersurveillanceprogrammereports/', region: 'europe', countries: ['IE'], kind: 'wastewater', access: 'report' },
    { name: 'ISS integrated surveillance', url: 'https://www.epicentro.iss.it/en/coronavirus/sars-cov-2-dashboard', region: 'europe', countries: ['IT'], kind: 'clinical', access: 'dashboard' },
    { name: 'BIOR wastewater monitoring reports', url: 'https://bior.lv/lv/par-mums/jaunumi/notekudenu-monitorings-covid-19-izplatibas-noteiksanai', region: 'europe', countries: ['LV'], kind: 'wastewater', access: 'report' },
    { name: 'NVSC wastewater surveillance', url: 'https://nvsc.lrv.lt/en/information-on-covid-19-and-flu/covid-19/wastewater-surveillance-of-sars-cov-2/', region: 'europe', countries: ['LT'], kind: 'wastewater', access: 'report' },
    { name: 'MicrObs dashboards', url: 'https://www.microbs.lu/dashboards', region: 'europe', countries: ['LU'], kind: 'wastewater', access: 'dashboard' },
    { name: 'Pathogens in Malta wastewaters (JRC)', url: 'https://arcgis.jrc.ec.europa.eu/portal/apps/dashboards/8087d9d212b44cd398f233f1aaefcfca', region: 'europe', countries: ['MT'], kind: 'wastewater', access: 'dashboard' },
    { name: 'RIVM weekcijfers', url: 'https://www.rivm.nl/corona/actueel/weekcijfers', region: 'europe', countries: ['NL'], kind: 'wastewater', access: 'open-data', pathogens: ['SARS-CoV-2'], note: 'Sewage data published on data.rivm.nl' },
    { name: 'FHI wastewater surveillance', url: 'https://www.fhi.no/en/in/surveillance/wastewater-surveillance-of-infectious-diseases/results-from-wastewater-surveillance/', region: 'europe', countries: ['NO'], kind: 'wastewater', access: 'report', note: 'Seems to have ended in 2023' },
    { name: 'PZH wastewater monitoring', url: 'https://wastewater-pub.pzh.gov.pl/', region: 'europe', countries: ['PL'], kind: 'wastewater', access: 'dashboard' },
    { name: 'MPWiK Warsaw sewage monitoring', url: 'https://www.mpwik.com.pl/view/monitoring-wirusa-sars-cov-2-w-sciekach-w-aglomeracji-warszawskiej', region: 'europe', countries: ['PL'], kind: 'wastewater', access: 'report' },
    { name: 'PHS respiratory diseases surveillance', url: 'https://scotland.shinyapps.io/phs-respiratory-covid-19/', region: 'europe', countries: ['GB'], kind: 'clinical', access: 'dashboard' },
    { name: 'SEPA RNA monitoring', url: 'https://informatics.sepa.org.uk/RNAmonitoring/', region: 'europe', countries: ['GB'], kind: 'wastewater', access: 'dashboard' },
    { name: 'ÚVZ SR monitoring odpadových vôd', url: 'https://www.uvzsr.sk/web/uvz/monitoring-odpadovych-vod', region: 'europe', countries: ['SK'], kind: 'wastewater', access: 'report' },
    { name: 'NIJZ epivode', url: 'https://modeliranje.nijz.si/epivode/epivode-c19.html', region: 'europe', countries: ['SI'], kind: 'wastewater', access: 'dashboard' },
    { name: 'COVID-19 Sledilnik', url: 'https://covid-19.sledilnik.org/en/stats', region: 'europe', countries: ['SI'], kind: 'aggregator', access: 'info' },
    { name: 'VATar COVID-19 (MITECO)', url: 'https://miteco.maps.arcgis.com/apps/dashboards/822c76690bdd4e85a6d8140f64da6138', region: 'europe', countries: ['ES'], kind: 'wastewater', access: 'dashboard' },
    { name: 'Sarsaigua (Catalonia)', url: 'https://sarsaigua.icra.cat/', region: 'europe', countries: ['ES'], kind: 'wastewater', access: 'dashboard' },
    { name: 'Canal de Isabel II – Sistema VIGÍA (Madrid)', url: 'https://www.canaldeisabelsegunda.es/en/sistema-vigia', region: 'europe', countries: ['ES'], kind: 'wastewater', access: 'dashboard' },
    { name: 'CRUSH Covid', url: 'https://crush-covid.shinyapps.io/crush_covid/', region: 'europe', countries: ['SE'], kind: 'wastewater', access: 'dashboard' },
    { name: 'pathogens.se SARS-CoV-2 quantification', url: 'https://www.pathogens.se/dashboards/covid_quantification/', region: 'europe', countries: ['SE'], kind: 'wastewater', access: 'dashboard' },
    { name: 'EAWAG SARS-CoV-2 in wastewater', url: 'https://sensors-eawag.ch/sars/overview.html', region: 'europe', countries: ['CH'], kind: 'wastewater', access: 'dashboard' },
    { name: 'BAG infectious disease dashboard', url: 'https://www.idd.bag.admin.ch/diseases/covid/overview', region: 'europe', countries: ['CH'], kind: 'wastewater', access: 'open-data', pathogens: ['SARS-CoV-2', 'Influenza', 'RSV'], note: 'IDD offers open-data exports' },
    { name: 'WISE – ETH Zürich', url: 'https://wise.ethz.ch/', region: 'europe', countries: ['CH'], kind: 'wastewater', access: 'dashboard' },
    { name: 'Tarım ve Orman Bakanlığı atık su analizleri', url: 'https://covid19.tarimorman.gov.tr/Home/Index', region: 'europe', countries: ['TR'], kind: 'wastewater', access: 'dashboard' },

    // Oceania
    { name: 'Australian CDC National Wastewater Surveillance Program', url: 'https://www.cdc.gov.au/topics/communicable-diseases-surveillance/national-wastewater-surveillance-program', region: 'oceania', countries: ['AU'], kind: 'wastewater', access: 'dashboard', note: 'Starting 2nd half of 2025' },
    { name: 'WA COVID-19 wastewater surveillance', url: 'https://www.health.wa.gov.au/articles/a_e/coronavirus/covid19-wastewater-surveillance', region: 'oceania', countries: ['AU'], kind: 'wastewater', access: 'report' },
    { name: 'NSW respiratory surveillance', url: 'https://www.health.nsw.gov.au/Infectious/covid-19/Pages/reports.aspx', region: 'oceania', countries: ['AU'], kind: 'clinical', access: 'report' },
    { name: 'Victorian respiratory surveillance report', url: 'https://www.health.vic.gov.au/infectious-diseases/victorian-respiratory-surveillance-report', region: 'oceania', countries: ['AU'], kind: 'clinical', access: 'report' },
    { name: 'ESR wastewater surveillance (poops.nz)', url: 'https://poops.nz/', region: 'oceania', countries: ['NZ'], kind: 'wastewater', access: 'open-data', pathogens: ['SARS-CoV-2'], note: 'ESR publishes CSVs on GitHub' },

    // Africa
    { name: 'NICD wastewater-based epidemiology', url: 'https://www.nicd.ac.za/diseases-a-z-index/disease-index-covid-19/surveillance-reports/weekly-reports/wastewater-based-epidemiology-for-sars-cov-2-in-south-africa/', region: 'africa', countries: ['ZA'], kind: 'wastewater', access: 'report' },

    // Asia
    { name: 'KDCA sewage-based surveillance', url: 'https://dportal.kdca.go.kr/pot/bbs/BD_selectBbsList.do?q_bbsSn=1010&q_bbsDocNo=&q_clsfNo=4&q_searchKeyTy=&q_searchVal=&q_currPage=1&q_sortName=&q_sortOrder=', region: 'asia', countries: ['KR'], kind: 'wastewater', access: 'report' },
];

/** Best (most integrable) access level available per country code. */
export function bestAccessByCountry(catalog: DataSourceEntry[] = DATA_SOURCE_CATALOG): Map<string, SourceAccess> {
    const best = new Map<string, SourceAccess>();
    for (const entry of catalog) {
        for (const country of entry.countries) {
            const current = best.get(country);
            if (current === undefined || ACCESS_RANK[entry.access] > ACCESS_RANK[current]) {
                best.set(country, entry.access);
            }
        }
    }
    return best;
}

/** Sources sorted so the most integrable come first, then by name. */
export function sortCatalog(catalog: DataSourceEntry[] = DATA_SOURCE_CATALOG): DataSourceEntry[] {
    return [...catalog].sort((a, b) =>
        ACCESS_RANK[b.access] - ACCESS_RANK[a.access] || a.name.localeCompare(b.name));
}
