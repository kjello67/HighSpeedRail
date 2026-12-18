// Derives the rail network and the stations along a trip from the distances in
// the CSV, so that no separate description of the lines has to be maintained.

// The distances are rounded and adjusted slightly in the source data (up to
// 0.8 km), so sums along a line must be compared with some slack.
const LINK_TOLERANCE_KM = 0.5;
const ROUTE_TOLERANCE_KM = 1;

/**
 * Two stations are directly linked when no third station lies between them,
 * i.e. when no detour via another station is as short as the direct distance.
 *
 * @param {Array<[string, string, number]>} distances [from, to, km]
 * @returns {Map<string, Map<string, number>>} station -> linked station -> km
 */
export function buildNetwork(distances) {
  const table = new Map();
  distances.forEach(([from, to, km]) => {
    if (!table.has(from)) {
      table.set(from, new Map());
    }
    table.get(from).set(to, km);
  });

  const network = new Map();
  table.forEach((row, from) => {
    const links = [...row].filter(([to, km]) =>
      ![...row].some(([via, kmToVia]) =>
        via !== to && kmToVia + (table.get(via)?.get(to) ?? Infinity) <= km + LINK_TOLERANCE_KM
      )
    );
    network.set(from, new Map(links));
  });
  return network;
}

/**
 * Finds the stations along a trip. The network has loops, and the trains do not
 * always take the shortest way (Oslo-Larvik runs via Skien, not Tønsberg), so we
 * pick the path whose length matches the distance given for the trip.
 *
 * @returns {string[] | null} station names, or null when no path matches
 */
export function findRoute(network, from, to, km) {
  let best = null;
  let bestError = ROUTE_TOLERANCE_KM;

  function visit(path, length) {
    const station = path[path.length - 1];
    if (station === to) {
      const error = Math.abs(length - km);
      if (error <= bestError) {
        best = path;
        bestError = error;
      }
      return;
    }
    network.get(station)?.forEach((linkKm, next) => {
      if (!path.includes(next) && length + linkKm <= km + ROUTE_TOLERANCE_KM) {
        visit([...path, next], length + linkKm);
      }
    });
  }

  visit([from], 0);
  return best;
}
