import { expect, test } from "bun:test";
import { nextSelection } from "./map.js";
import { STATIONS } from "./map-data.js";
import { buildNetwork, findRoute } from "./route.js";

const csv = await Bun.file(new URL("./data/HsrTimeDist.csv", import.meta.url)).text();
const trips = csv
  .split(/\r?\n/)
  .slice(1)
  .filter(Boolean)
  .map((line) => line.split(";").map((value) => value.replaceAll('"', "")))
  .map((v) => [v[1], v[3], Number(v[9].replace(",", "."))]);
const network = buildNetwork(trips);

function route(from, to) {
  const [, , km] = trips.find((trip) => trip[0] === from && trip[1] === to);
  return findRoute(network, from, to, km);
}

test("every trip in the CSV has a route, and it is the same both ways", () => {
  expect(trips.length).toBeGreaterThan(0);
  for (const [from, to] of trips) {
    const there = route(from, to);
    expect(there, `${from}-${to}`).not.toBeNull();
    expect(route(to, from)).toEqual(there.toReversed());
  }
});

test("every station in the CSV has map coordinates", () => {
  expect([...network.keys()].filter((name) => !STATIONS[name])).toEqual([]);
});

test("linked stations are placed about as far apart as the CSV says", () => {
  // Guards against a station being placed at another place with the same name.
  for (const [from, links] of network) {
    for (const [to, km] of links) {
      const [lon1, lat1] = STATIONS[from];
      const [lon2, lat2] = STATIONS[to];
      const dx = (lon2 - lon1) * 111.3 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
      const dy = (lat2 - lat1) * 111.3;
      expect(Math.hypot(dx, dy), `${from}-${to}`).toBeLessThan(km * 1.2);
    }
  }
});

test("follows the line through intermediate stations", () => {
  expect(route("Bergen", "Røldal")).toEqual([
    "Bergen", "Arna", "Tysse", "Kvam-Jondal", "Odda", "Røldal"
  ]);
});

test("uses the given distance, not the shortest path, where the network loops", () => {
  expect(route("Oslo S", "Larvik")).toContain("Skien");
  expect(route("Oslo S", "Sandefjord")).toContain("Tønsberg");
});

test("returns null when no path matches the distance", () => {
  expect(findRoute(network, "Bergen", "Oslo S", 10)).toBeNull();
  expect(findRoute(network, "Bergen", "Ukjent", 10)).toBeNull();
});

test("map clicks choose from, then to, then start over", () => {
  const none = { from: "", to: "" };
  const first = nextSelection(none, "Bergen");
  expect(first).toEqual({ from: "Bergen", to: "" });
  const both = nextSelection(first, "Odda");
  expect(both).toEqual({ from: "Bergen", to: "Odda" });
  expect(nextSelection(both, "Skien")).toEqual({ from: "Skien", to: "" });
  expect(nextSelection(first, "Bergen")).toEqual(none);
  // Only "to" was chosen in the drop-down.
  expect(nextSelection({ from: "", to: "Odda" }, "Bergen")).toEqual(both);
});
