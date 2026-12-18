// Draws the rail network and the selected trip as an SVG. Everything needed is
// bundled with the app, so no map service learns what the visitor looks up.

import { LAND, STATIONS } from "./map-data.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const ASPECT = 0.8; // height / width
const PADDING = 48; // px around the stations, leaves room for labels
const CLICK_RADIUS = 24; // px, generous because the dots are small on a phone
const MIN_SPAN = 0.3; // degrees of latitude, keeps very short trips recognisable
// A degree of longitude is about half as long as one of latitude at 59.3° north.
const LON_SCALE = Math.cos((59.3 * Math.PI) / 180);

// The visible stations as last drawn: { name, x, y, labelled }
let drawn = [];

/**
 * @param {SVGElement} svg
 * @param {Map<string, Map<string, number>>} network from buildNetwork()
 * @param {string[] | null} route stations along the trip, or null for an overview
 * @param {string[]} selected the stations chosen so far, emphasised on the map
 */
export function drawMap(svg, network, route, selected) {
  // One SVG unit is one CSS pixel, so text and lines keep their size at any zoom.
  const width = svg.clientWidth;
  const height = Math.round(width * ASPECT);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren();
  svg.style.cursor = "";
  drawn = [];

  const known = (name) => Object.hasOwn(STATIONS, name);
  const stations = [...network.keys()].filter(known);
  const stops = (route ?? []).filter(known);
  if (!stations.length) {
    return; // the CSV has not been loaded yet
  }
  const project = fitProjection((stops.length ? stops : stations).map((s) => STATIONS[s]), width, height);
  const at = (name) => project(STATIONS[name]);

  add(svg, "path", { class: "map-land", d: LAND.map((ring) => `M${ring.map(project).join("L")}Z`).join("") });

  const links = stations.flatMap((from) =>
    [...network.get(from).keys()].filter((to) => known(to) && from < to).map((to) => `M${at(from)}L${at(to)}`)
  );
  add(svg, "path", { class: "map-network", d: links.join("") });
  if (stops.length) {
    add(svg, "path", { class: "map-route", d: `M${stops.map(at).join("L")}` });
  }

  const ends = selected.filter((name) => stations.includes(name));
  const dots = stations.map((name) => {
    const [cx, cy] = at(name);
    const isEnd = ends.includes(name);
    const type = isEnd ? "map-end" : stops.includes(name) ? "map-stop" : "map-station";
    const r = isEnd ? 7 : 4;
    add(svg, "circle", { class: type, cx, cy, r });
    return { x: cx - r, y: cy - r, width: 2 * r, height: 2 * r };
  });

  // The selected stations come first so that they win the fight for space.
  const labels = new Set([...ends, ...(stops.length ? stops : stations)]);
  const occupied = [...dots];
  const labelled = new Set();
  labels.forEach((name) => {
    if (addLabel(svg, name, at(name), ends.includes(name), occupied, width, height)) {
      labelled.add(name);
    }
  });

  drawn = stations
    .map((name) => ({ name, x: at(name)[0], y: at(name)[1], labelled: labelled.has(name) }))
    .filter(({ x, y }) => x >= 0 && x <= width && y >= 0 && y <= height);
}

/** Calls onSelect with the name of the station when one is clicked on the map. */
export function onStationClick(svg, onSelect) {
  svg.addEventListener("click", (event) => {
    const station = nearestStation(svg, event);
    if (station) {
      onSelect(station.name);
    }
  });

  const showHover = (station) => {
    svg.querySelector(".map-hover")?.remove();
    svg.style.cursor = station ? "pointer" : "";
    if (!station) {
      return;
    }
    const { name, x, y, labelled } = station;
    const group = add(svg, "g", { class: "map-hover" });
    add(group, "circle", { class: "map-hover-ring", cx: x, cy: y, r: 11 });
    if (!labelled) {
      const onLeftHalf = x < svg.clientWidth / 2;
      const text = add(group, "text", {
        class: "map-label map-label-end",
        x: onLeftHalf ? x + 16 : x - 16,
        y: y + 4,
        "text-anchor": onLeftHalf ? "start" : "end"
      });
      text.textContent = name;
    }
  };
  svg.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "touch") {
      showHover(nearestStation(svg, event));
    }
  });
  svg.addEventListener("pointerleave", () => showHover(null));
}

/**
 * The selection after a click: the first click chooses where to travel from, the
 * second where to, and the next one starts over. Clicking a lone choice undoes it.
 * Empty strings mean "not chosen", as in the drop-downs.
 */
export function nextSelection({ from, to }, station) {
  if (from && to) {
    return { from: station, to: "" };
  }
  if (station === from || station === to) {
    return { from: "", to: "" };
  }
  return from ? { from, to: station } : { from: station, to };
}

/** Uses the closest station rather than the dot hit, as dots can be tiny or overlap. */
function nearestStation(svg, event) {
  const box = svg.getBoundingClientRect();
  const px = event.clientX - box.left - svg.clientLeft;
  const py = event.clientY - box.top - svg.clientTop;
  let best = null;
  let bestDistance = CLICK_RADIUS;
  drawn.forEach((station) => {
    const distance = Math.hypot(station.x - px, station.y - py);
    if (distance <= bestDistance) {
      best = station;
      bestDistance = distance;
    }
  });
  return best;
}

/** Returns a function from [lon, lat] to [x, y] that fits the points in the map. */
function fitProjection(points, width, height) {
  const xs = points.map(([lon]) => lon * LON_SCALE);
  const ys = points.map(([, lat]) => -lat);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = Math.min(
    (width - 2 * PADDING) / Math.max(right - left, MIN_SPAN),
    (height - 2 * PADDING) / Math.max(bottom - top, MIN_SPAN)
  );
  const round = (value) => Math.round(value * 10) / 10;

  return ([lon, lat]) => [
    round(width / 2 + (lon * LON_SCALE - (left + right) / 2) * scale),
    round(height / 2 + (-lat - (top + bottom) / 2) * scale)
  ];
}

/**
 * Labels a station, trying each side of it. Labels without room are left out,
 * except at the ends of the trip.
 * @returns {boolean} whether the station got a label
 */
function addLabel(svg, name, [x, y], isEnd, occupied, width, height) {
  const text = add(svg, "text", { class: isEnd ? "map-label map-label-end" : "map-label" });
  text.textContent = name;

  const positions = [
    [x + 11, y + 4, "start"],
    [x - 11, y + 4, "end"],
    [x, y - 12, "middle"],
    [x, y + 22, "middle"]
  ];
  for (const [tx, ty, anchor] of positions) {
    setAttributes(text, { x: tx, y: ty, "text-anchor": anchor });
    const box = text.getBBox();
    const inside = box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height;
    if (inside && !occupied.some((other) => overlaps(box, other))) {
      occupied.push(box);
      return true;
    }
  }

  if (!isEnd) {
    text.remove();
  }
  return isEnd;
}

function overlaps(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function add(parent, tag, attributes) {
  const element = document.createElementNS(SVG_NS, tag);
  setAttributes(element, attributes);
  parent.appendChild(element);
  return element;
}

function setAttributes(element, attributes) {
  Object.entries(attributes).forEach(([key, value]) => {
    element.setAttribute(key, value);
  });
}
