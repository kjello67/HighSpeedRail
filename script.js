import { drawMap, nextSelection, onStationClick } from "./map.js";
import { buildNetwork, findRoute } from "./route.js";

const DEFAULT_FIELDS = [
  ["fromStationNumber", "Fra stasjonsnummer"],
  ["fromStationName", "Fra stasjon"],
  ["toStationNumber", "Til stasjonsnummer"],
  ["toStationName", "Til stasjon"],
  ["travelTime", "Reisetid"],
  ["ticketPriceBusiness", "Billettpris Forretningsreiser"],
  ["ticketPriceLeisure", "Bilettpris fritidsreiser"],
  ["departuresPerDirection", "Antall avganger per retning og dag"],
  ["interchanges", "Antall togbytter"],
  ["distance", "Avstand"],
  ["comment", "Kommentar"]
];

const HEADER_ALIASES = {
  travelTime: ["reise tid", "reisetid", "travel time", "time1", "time base"],
  ticketPriceBusiness: [
    "billetpris forerningsreisende",
    "billettpris forretningsreisende",
    "billettpris forretningsreiser",
    "ticket wo"
  ],
  ticketPriceLeisure: ["bilettpris fritidsreiser", "ticket nw"],
  departuresPerDirection: [
    "antall avganger per retning og dag",
    "antall avganger per retning og dag",
    "serv"
  ],
  interchanges: ["antall togbytter", "interch", "interchange"],
  distance: ["avstand", "dist real", "distance"],
  comment: ["comment"]
};

const HEADER_KEY_BY_NORMALIZED = buildHeaderKeyMap();

const IGNORED_FIELDS = new Set([
  "fromStationNumber",
  "fromStationName",
  "toStationNumber",
  "toStationName"
]);

const DEFAULT_CSV_PATH = "./data/HsrTimeDist.csv";

const els = {
  from: document.getElementById("fromStation"),
  to: document.getElementById("toStation"),
  status: document.getElementById("status"),
  table: document.getElementById("resultTable"),
  tbody: document.querySelector("#resultTable tbody"),
  map: document.getElementById("map"),
  mapHint: document.getElementById("mapHint"),
  resetTrip: document.getElementById("resetTrip"),
  mapStations: document.getElementById("mapStations")
};

let rows = [];
let activeFields = DEFAULT_FIELDS;
let network = new Map();
let currentRoute = null;

init();

async function init() {
  els.from.addEventListener("change", onSelectionChanged);
  els.to.addEventListener("change", onSelectionChanged);
  resetSelectors();
  // The map is laid out in pixels, so it must be redrawn when its width changes.
  new ResizeObserver(redrawMap).observe(els.map);
  onStationClick(els.map, (station) => {
    selectStations(nextSelection({ from: els.from.value, to: els.to.value }, station));
  });
  els.resetTrip.addEventListener("click", () => {
    selectStations({ from: "", to: "" });
    // The button is now hidden, so move keyboard focus to where a new trip starts.
    els.from.focus({ preventScroll: true });
  });

  setStatus("Laster vedlagt CSV...");

  try {
    const text = await fetchDefaultCsv();
    hydrateFromCsvText(text, "bundled HsrTimeDist.csv");
  } catch (error) {
    setStatus(`Kunne ikke laste ${DEFAULT_CSV_PATH} automatisk. (${error.message})`);
  }
}

async function fetchDefaultCsv() {
  const response = await fetch(DEFAULT_CSV_PATH);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.text();
}

function hydrateFromCsvText(text, sourceName) {
  const parsed = parseDataRows(text);
  rows = parsed.rows;
  activeFields = parsed.fields;
  resetSelectors();

  if (!rows.length) {
    setStatus(`Fant ingen brukbare rader i ${sourceName}.`);
    return;
  }

  network = buildNetwork(
    rows
      .map((row) => [row.fromStationName, row.toStationName, parseCsvNumber(row.distance)])
      .filter(([, , km]) => km !== null)
  );
  showRoute(null);

  const stations = getUniqueStations(rows);
  fillSelect(els.from, stations, "Velg fra stasjon");
  fillSelect(els.to, stations, "Velg til stasjon");

  els.from.disabled = false;
  els.to.disabled = false;
  setStatus(`Lastet ${rows.length} ruter fra ${sourceName}.`);
}

function parseDataRows(csvText) {
  const lines = csvText.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) {
    return { rows: [], fields: DEFAULT_FIELDS };
  }

  const headers = parseCsvLine(lines[0]);
  const fields = buildFieldsFromHeader(headers);

  const parsedRows = lines
    .slice(1)
    .map(parseCsvLine)
    .map((values) => mapToRow(values, fields))
    .filter((row) => row.fromStationName && row.toStationName);

  return { rows: parsedRows, fields };
}

function buildFieldsFromHeader(headers) {
  const usedKeys = new Set();

  return headers.map((header, index) => {
    const safeLabel = header || `Kolonne ${index + 1}`;
    const key = ensureUniqueKey(resolveFieldKey(safeLabel, index), index, usedKeys);
    return [key, safeLabel];
  });
}

function resolveFieldKey(header, index) {
  if (index === 0) {
    return "fromStationNumber";
  }
  if (index === 1) {
    return "fromStationName";
  }
  if (index === 2) {
    return "toStationNumber";
  }
  if (index === 3) {
    return "toStationName";
  }

  const normalizedHeader = normalizeHeader(header);
  return HEADER_KEY_BY_NORMALIZED.get(normalizedHeader) || `col${index + 1}`;
}

function ensureUniqueKey(baseKey, index, usedKeys) {
  if (!usedKeys.has(baseKey)) {
    usedKeys.add(baseKey);
    return baseKey;
  }

  const uniqueKey = `${baseKey}_${index + 1}`;
  usedKeys.add(uniqueKey);
  return uniqueKey;
}

function buildHeaderKeyMap() {
  const map = new Map();

  Object.entries(HEADER_ALIASES).forEach(([key, aliases]) => {
    aliases.forEach((alias) => {
      map.set(normalizeHeader(alias), key);
    });
  });

  return map;
}

function normalizeHeader(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];

    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ";" && !inQuotes) {
      result.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  result.push(current.trim());
  return result;
}

function mapToRow(values, fields) {
  const row = {};
  for (let i = 0; i < fields.length; i += 1) {
    const key = fields[i][0];
    row[key] = values[i] || "";
  }
  return row;
}

function getUniqueStations(dataRows) {
  const stations = new Set();

  dataRows.forEach((row) => {
    if (row.fromStationName) {
      stations.add(row.fromStationName);
    }
    if (row.toStationName) {
      stations.add(row.toStationName);
    }
  });

  return Array.from(stations).sort((a, b) => a.localeCompare(b));
}

function fillSelect(selectEl, options, placeholder) {
  selectEl.innerHTML = "";

  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = placeholder;
  selectEl.appendChild(empty);

  options.forEach((station) => {
    const option = document.createElement("option");
    option.value = station;
    option.textContent = station;
    selectEl.appendChild(option);
  });
}

// Goes through the drop-downs, so that they always show what the map shows.
function selectStations({ from, to }) {
  els.from.value = from;
  els.to.value = to;
  onSelectionChanged();
}

function onSelectionChanged() {
  const from = els.from.value;
  const to = els.to.value;

  if (!from || !to) {
    setStatus("Velg begge stasjoner for å se rutedetaljer.");
    clearTable();
    return;
  }

  if (from === to) {
    setStatus("Velg to forskjellige stasjoner.");
    clearTable();
    return;
  }

  const exact = rows.find((row) => row.fromStationName === from && row.toStationName === to);

  if (exact) {
    setStatus(`Viser rute ${from} -> ${to}`);
    showRow(exact);
    return;
  }

  setStatus(`Fant ingen rute for ${from} -> ${to}.`);
  clearTable();
}

function showRow(row) {
  els.tbody.innerHTML = "";


  activeFields.forEach(([key, label]) => {
    if (IGNORED_FIELDS.has(key)) {
      return;
    }
    addResultRow(label, formatDisplayValue(key, row[key]));
  });

  els.table.classList.remove("hidden");
  showRoute(
    findRoute(network, row.fromStationName, row.toStationName, parseCsvNumber(row.distance))
  );
}

function showRoute(route) {
  currentRoute = route;
  redrawMap();
  updateMapHint();
  els.map.setAttribute(
    "aria-label",
    route ? `Kart over ruten ${route[0]} - ${route[route.length - 1]}` : "Kart over stasjonene"
  );
  // The map leaves out labels that do not fit, so the stations are also listed.
  els.mapStations.textContent = route ? `Stasjoner langs ruten: ${route.join(" – ")}` : "";
  els.mapStations.classList.toggle("hidden", !route);
}

function redrawMap() {
  drawMap(els.map, network, currentRoute, [els.from.value, els.to.value].filter(Boolean));
}

function updateMapHint() {
  const from = els.from.value;
  const to = els.to.value;

  if (from && to) {
    els.mapHint.textContent = "Klikk på en stasjon for å starte en ny rute derfra.";
  } else if (from) {
    els.mapHint.textContent = `Fra ${from}. Klikk på stasjonen du vil reise til.`;
  } else if (to) {
    els.mapHint.textContent = `Til ${to}. Klikk på stasjonen du vil reise fra.`;
  } else {
    els.mapHint.textContent = "Klikk på stasjonen du vil reise fra, eller bruk listene øverst.";
  }
  els.resetTrip.classList.toggle("hidden", !from && !to);
}

function formatDisplayValue(key, value) {
  if (key === "travelTime") {
    return formatMinutesAsHoursMinutes(value);
  }
  if (key === "ticketPriceBusiness" || key === "ticketPriceLeisure") {
    return formatCurrencyNok(value);
  }
  if (key === "distance") {
    return formatDistanceKm(value);
  }
  if (key === "interchanges") {
    return formatInterchanges(value);
  }
  return value || "-";
}

function formatMinutesAsHoursMinutes(rawValue) {
  if (!rawValue) {
    return "-";
  }

  const normalized = String(rawValue).replace(",", ".");
  const totalMinutes = Math.round(Number(normalized));

  if (!Number.isFinite(totalMinutes)) {
    return rawValue;
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) {
    return `${minutes} min`;
  }

  if (minutes === 0) {
    return `${hours} t`;
  }

  return `${hours} t ${minutes} min`;
}

function parseCsvNumber(rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === "") {
    return null;
  }

  const normalized = String(rawValue).replace(/\s+/g, "").replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatCurrencyNok(rawValue) {
  if (!rawValue) {
    return "-";
  }

  const value = parseCsvNumber(rawValue);
  if (value === null) {
    return rawValue;
  }

  const formatted = new Intl.NumberFormat("nb-NO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value);

  return `${formatted} kr`;
}

// The CSV has fractions such as 0,5 and 0,75, read here as an average over the
// day's departures: some trains run direct, others require one change.
function formatInterchanges(rawValue) {
  const value = parseCsvNumber(rawValue);
  if (value === 0) {
    return "Direkte";
  }
  if (value > 0 && value < 1) {
    return "Direkte eller 1 bytte, avhengig av avgang";
  }
  return rawValue || "-";
}

function formatDistanceKm(rawValue) {
  if (!rawValue) {
    return "-";
  }

  const value = parseCsvNumber(rawValue);
  if (value === null) {
    return rawValue;
  }

  const formatted = new Intl.NumberFormat("nb-NO", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3
  }).format(value);

  return `${formatted} km`;
}

function addResultRow(label, value) {
  const tr = document.createElement("tr");
  const th = document.createElement("th");
  const td = document.createElement("td");

  th.textContent = label;
  td.textContent = value;

  tr.appendChild(th);
  tr.appendChild(td);
  els.tbody.appendChild(tr);
}

function clearTable() {
  els.table.classList.add("hidden");
  els.tbody.innerHTML = "";
  showRoute(null);
}

function resetSelectors() {
  fillSelect(els.from, [], "Velg fra stasjon");
  fillSelect(els.to, [], "Velg til stasjon");
  els.from.disabled = true;
  els.to.disabled = true;
  clearTable();
}

function setStatus(message) {
  els.status.textContent = message;
}
