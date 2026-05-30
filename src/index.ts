import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-rxnorm-concepts";
const VERSION = "0.1.0";
const SUBJECT_KIND = "rxnorm.concept";
const DEFAULT_API_URL = "https://rxnav.nlm.nih.gov/REST";
const DEFAULT_SEARCH = "aspirin";

interface Config {
  apiUrl: string;
  search: string;
  localQuery?: string;
  tty?: string;
  suppress?: string;
  limit: number;
}

interface RxNormConcept {
  rxcui?: string;
  name?: string;
  synonym?: string;
  tty?: string;
  language?: string;
  suppress?: string;
  umlscui?: string;
}

interface RxNormConceptGroup {
  tty?: string;
  conceptProperties?: RxNormConcept[];
}

interface RxNormDrugResponse {
  drugGroup?: {
    name?: string | null;
    conceptGroup?: RxNormConceptGroup[];
  };
}

interface RxNormPropertiesResponse {
  properties?: RxNormConcept;
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function listLimit(params: SubjectListParams, fallback: number): number {
  const value = params.limit;
  if (!Number.isFinite(value) || value === undefined || value < 1) return fallback;
  return Math.min(Math.trunc(value), fallback);
}

function readConfig(): Config {
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("RXNORM_API_URL"), DEFAULT_API_URL),
    search: optionalEnv("RXNORM_SEARCH") ?? DEFAULT_SEARCH,
    localQuery: optionalEnv("RXNORM_LOCAL_QUERY"),
    tty: optionalEnv("RXNORM_TTY")?.toUpperCase(),
    suppress: optionalEnv("RXNORM_SUPPRESS")?.toUpperCase(),
    limit: readPositiveInt(optionalEnv("RXNORM_LIMIT"), 50, 250),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function rxNormSubjectId(rxcui: string | number): string {
  return `${SUBJECT_KIND}:${encodePart(String(rxcui))}`;
}

function parseRxNormSubjectId(id: string): string {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const rxcui = decodePart(raw).trim();
  if (!rxcui) throw new Error(`expected id '${SUBJECT_KIND}:<rxcui>', got '${id}'`);
  return rxcui;
}

function normalized(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function nativeStatus(record: RxNormConcept): string {
  if (record.suppress === "N") return "active";
  if (record.suppress) return "suppressed";
  return "unknown";
}

function statusFromRecord(record: RxNormConcept): SubjectStatus {
  return record.suppress === "N" || record.suppress === undefined ? "ready" : "blocked";
}

function priorityFromRecord(record: RxNormConcept): number {
  if (["SBD", "SCD", "BPCK", "GPCK"].includes(record.tty ?? "")) return 1;
  if (["IN", "BN", "MIN", "PIN"].includes(record.tty ?? "")) return 2;
  return 3;
}

function labelsFromRecord(config: Config, record: RxNormConcept): string[] {
  const labels = new Set<string>(["rxnorm", "concept", nativeStatus(record), `search:${normalized(config.search) ?? "all"}`]);
  if (record.rxcui) labels.add(`rxcui:${record.rxcui}`);
  if (record.tty) labels.add(`tty:${record.tty.toLowerCase()}`);
  if (record.language) labels.add(`language:${record.language.toLowerCase()}`);
  if (record.suppress) labels.add(`suppress:${record.suppress.toLowerCase()}`);
  return [...labels];
}

function conceptName(record: RxNormConcept): string {
  return record.name?.trim() || record.synonym?.trim() || `RxNorm concept ${record.rxcui ?? "unknown"}`;
}

function subjectFromRecord(config: Config, record: RxNormConcept, fetchedAt = new Date().toISOString()): Subject {
  const rxcui = record.rxcui ?? "";
  return {
    id: rxNormSubjectId(rxcui),
    kind: SUBJECT_KIND,
    title: conceptName(record),
    description: record.synonym?.trim() || `RxNorm ${record.tty ?? "unknown"} concept ${rxcui}`,
    status: statusFromRecord(record),
    created_at: fetchedAt,
    updated_at: fetchedAt,
    labels: labelsFromRecord(config, record),
    assignee: record.tty,
    url: rxcui ? `https://mor.nlm.nih.gov/RxNav/search?searchBy=RXCUI&searchTerm=${encodePart(rxcui)}` : undefined,
    native_status: nativeStatus(record),
    priority: priorityFromRecord(record),
    custom: {
      rxcui,
      name: record.name,
      synonym: record.synonym,
      tty: record.tty,
      language: record.language,
      suppress: record.suppress,
      umlscui: record.umlscui,
      raw: record,
    },
  };
}

function matchesConfiguredFilters(config: Config, record: RxNormConcept): boolean {
  if (!record.rxcui) return false;
  if (config.tty && record.tty !== config.tty) return false;
  if (config.suppress && record.suppress !== config.suppress) return false;
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [record.rxcui, record.name, record.synonym, record.tty, record.language, record.suppress, record.umlscui].filter(Boolean).join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, record: RxNormConcept, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, record)) return false;
  const subject = subjectFromRecord(config, record);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((labelName) => labels.has(labelName))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((labelName) => labels.has(labelName))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

function flattenConcepts(response: RxNormDrugResponse): RxNormConcept[] {
  const concepts = new Map<string, RxNormConcept>();
  for (const group of response.drugGroup?.conceptGroup ?? []) {
    for (const concept of group.conceptProperties ?? []) {
      if (!concept.rxcui || concepts.has(concept.rxcui)) continue;
      concepts.set(concept.rxcui, { ...concept, tty: concept.tty ?? group.tty });
    }
  }
  return [...concepts.values()];
}

class RxNormClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(`${this.config.apiUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`RxNorm API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<RxNormConcept[]> {
    const response = await this.requestJson<RxNormDrugResponse>("/drugs.json", { name: this.config.search });
    return flattenConcepts(response).slice(0, this.config.limit);
  }

  async get(rxcui: string): Promise<RxNormConcept> {
    const response = await this.requestJson<RxNormPropertiesResponse>(`/rxcui/${encodePart(rxcui)}/properties.json`);
    const record = response.properties;
    if (!record?.rxcui) throw new Error(`RxNorm concept not found: ${rxcui}`);
    return record;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: RxNormClient; config: Config } | null = null;
  const runtime = (): { client: RxNormClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new RxNormClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const records = await client.list();
      return {
        subjects: records
          .filter((record) => matchesFilters(config, record, params))
          .map((record) => subjectFromRecord(config, record))
          .slice(0, listLimit(params, config.limit)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      return subjectFromRecord(config, await client.get(parseRxNormSubjectId(params.id)));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["active", "suppressed", "unknown"],
        status_dispatch_hints: [
          { native_status: "active", status: "ready" },
          { native_status: "suppressed", status: "blocked" },
          { native_status: "unknown", status: "ready" },
        ],
        custom_fields: ["rxcui", "name", "synonym", "tty", "language", "suppress", "umlscui", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  RxNormClient,
  flattenConcepts,
  labelsFromRecord,
  listLimit,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  normalized,
  parseRxNormSubjectId,
  priorityFromRecord,
  rxNormSubjectId,
  statusFromRecord,
  subjectFromRecord,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "RxNorm concept subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "RXNORM_SEARCH", description: `Optional RxNorm drug-name search. Defaults to ${DEFAULT_SEARCH}.`, required: false },
    { name: "RXNORM_TTY", description: "Optional local term-type filter such as IN, BN, SCD, SBD, BPCK, or GPCK.", required: false },
    { name: "RXNORM_SUPPRESS", description: "Optional local suppress flag filter such as N, E, O, or Y.", required: false },
    { name: "RXNORM_API_URL", description: `Optional RxNorm REST API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "RXNORM_LOCAL_QUERY", description: "Optional local text query applied to RxNorm concepts after fetch.", required: false },
    { name: "RXNORM_LIMIT", description: "Optional maximum concept count from 1 to 250. Defaults to 50.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
