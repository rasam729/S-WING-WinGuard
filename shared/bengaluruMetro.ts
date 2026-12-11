// Bengaluru Namma Metro Lines, Stations, Safe-Zone Metadata, and Map Presets

export type MetroLineId = 'Purple' | 'Green' | 'Yellow';

export interface MetroStation {
  id: string;
  name: string;
  line: MetroLineId;
  lines: MetroLineId[];
  lat: number;
  lng: number;
  isInterchange?: boolean;
  firstTrain: string;
  lastTrain: string;
  frequencyMin: number;
  safeZoneNote: string;
}

export interface MetroLine {
  id: MetroLineId;
  name: string;
  corridor: string;
  color: string;
  badgeBg: string;
  stations: MetroStation[];
}

export interface MapCityPreset {
  id: string;
  label: string;
  shortLabel: string;
  center: [number, number];
  zoom: number;
}

export const MAP_CITY_PRESETS: MapCityPreset[] = [
  { id: 'bengaluru', label: '🚇 Focus Bengaluru', shortLabel: 'Bengaluru', center: [12.9716, 77.5946], zoom: 12 },
  { id: 'global', label: '🌍 Global View', shortLabel: 'Global', center: [20, 0], zoom: 2 },
  { id: 'india', label: '🇮🇳 India', shortLabel: 'India', center: [20.5937, 78.9629], zoom: 5 },
  { id: 'new-york', label: '🇺🇸 New York', shortLabel: 'NYC', center: [40.7128, -74.006], zoom: 12 },
  { id: 'london', label: '🇬🇧 London', shortLabel: 'London', center: [51.5074, -0.1278], zoom: 12 },
  { id: 'tokyo', label: '🇯🇵 Tokyo', shortLabel: 'Tokyo', center: [35.6762, 139.6503], zoom: 12 },
];

const DEFAULT_TIMETABLE = {
  firstTrain: '05:00 AM',
  lastTrain: '11:05 PM',
  frequencyMin: 6,
  safeZoneNote: '24/7 CCTV, Metro Security Personnel & Well-Lit Concourse'
};

export const PURPLE_LINE_STATIONS: MetroStation[] = [
  { id: 'PL-01', name: 'Challaghatta', line: 'Purple', lines: ['Purple'], lat: 12.9056, lng: 77.4682, ...DEFAULT_TIMETABLE },
  { id: 'PL-02', name: 'Kengeri', line: 'Purple', lines: ['Purple'], lat: 12.9080, lng: 77.4765, ...DEFAULT_TIMETABLE },
  { id: 'PL-03', name: 'Pattanagere (RV College)', line: 'Purple', lines: ['Purple'], lat: 12.9242, lng: 77.4984, ...DEFAULT_TIMETABLE },
  { id: 'PL-04', name: 'Rajarajeshwari Nagar', line: 'Purple', lines: ['Purple'], lat: 12.9367, lng: 77.5197, ...DEFAULT_TIMETABLE },
  { id: 'PL-05', name: 'Mysuru Road', line: 'Purple', lines: ['Purple'], lat: 12.9467, lng: 77.5300, ...DEFAULT_TIMETABLE },
  { id: 'PL-06', name: 'Vijayanagar', line: 'Purple', lines: ['Purple'], lat: 12.9708, lng: 77.5374, ...DEFAULT_TIMETABLE },
  { id: 'PL-07', name: 'Magadi Road', line: 'Purple', lines: ['Purple'], lat: 12.9756, lng: 77.5553, ...DEFAULT_TIMETABLE },
  { id: 'PL-08', name: 'KSR Bengaluru City', line: 'Purple', lines: ['Purple'], lat: 12.9757, lng: 77.5698, ...DEFAULT_TIMETABLE },
  { id: 'PL-09', name: 'Majestic (Kempegowda)', line: 'Purple', lines: ['Purple', 'Green'], lat: 12.9756, lng: 77.5728, isInterchange: true, ...DEFAULT_TIMETABLE, frequencyMin: 4, safeZoneNote: 'Major Interchange Hub · Police Outpost, 24/7 Security & Help Desk' },
  { id: 'PL-10', name: 'Vidhana Soudha', line: 'Purple', lines: ['Purple'], lat: 12.9795, lng: 77.5908, ...DEFAULT_TIMETABLE },
  { id: 'PL-11', name: 'Cubbon Park', line: 'Purple', lines: ['Purple'], lat: 12.9809, lng: 77.5975, ...DEFAULT_TIMETABLE },
  { id: 'PL-12', name: 'MG Road', line: 'Purple', lines: ['Purple'], lat: 12.9756, lng: 77.6066, ...DEFAULT_TIMETABLE, frequencyMin: 5 },
  { id: 'PL-13', name: 'Trinity', line: 'Purple', lines: ['Purple'], lat: 12.9730, lng: 77.6170, ...DEFAULT_TIMETABLE },
  { id: 'PL-14', name: 'Halasuru', line: 'Purple', lines: ['Purple'], lat: 12.9765, lng: 77.6266, ...DEFAULT_TIMETABLE },
  { id: 'PL-15', name: 'Indiranagar', line: 'Purple', lines: ['Purple'], lat: 12.9784, lng: 77.6387, ...DEFAULT_TIMETABLE, frequencyMin: 5 },
  { id: 'PL-16', name: 'SV Road', line: 'Purple', lines: ['Purple'], lat: 12.9859, lng: 77.6449, ...DEFAULT_TIMETABLE },
  { id: 'PL-17', name: 'Baiyappanahalli', line: 'Purple', lines: ['Purple'], lat: 12.9907, lng: 77.6524, ...DEFAULT_TIMETABLE },
  { id: 'PL-18', name: 'KR Pura', line: 'Purple', lines: ['Purple'], lat: 12.9999, lng: 77.6776, ...DEFAULT_TIMETABLE },
  { id: 'PL-19', name: 'Hoodi', line: 'Purple', lines: ['Purple'], lat: 12.9888, lng: 77.7114, ...DEFAULT_TIMETABLE },
  { id: 'PL-20', name: 'Pattandur Agrahara', line: 'Purple', lines: ['Purple'], lat: 12.9876, lng: 77.7377, ...DEFAULT_TIMETABLE },
  { id: 'PL-21', name: 'Whitefield (Kadugodi)', line: 'Purple', lines: ['Purple'], lat: 12.9956, lng: 77.7576, ...DEFAULT_TIMETABLE },
];

export const GREEN_LINE_STATIONS: MetroStation[] = [
  { id: 'GL-01', name: 'Nagasandra', line: 'Green', lines: ['Green'], lat: 13.0479, lng: 77.5001, ...DEFAULT_TIMETABLE },
  { id: 'GL-02', name: 'Peenya Industry', line: 'Green', lines: ['Green'], lat: 13.0363, lng: 77.5255, ...DEFAULT_TIMETABLE },
  { id: 'GL-03', name: 'Yeshwanthpur', line: 'Green', lines: ['Green'], lat: 13.0233, lng: 77.5500, ...DEFAULT_TIMETABLE },
  { id: 'GL-04', name: 'Sandal Soap Factory', line: 'Green', lines: ['Green'], lat: 13.0147, lng: 77.5539, ...DEFAULT_TIMETABLE },
  { id: 'GL-05', name: 'Rajajinagar', line: 'Green', lines: ['Green'], lat: 13.0005, lng: 77.5496, ...DEFAULT_TIMETABLE },
  { id: 'GL-06', name: 'Mantri Square Sampige Rd', line: 'Green', lines: ['Green'], lat: 12.9905, lng: 77.5707, ...DEFAULT_TIMETABLE },
  { id: 'GL-07', name: 'Majestic (Kempegowda)', line: 'Green', lines: ['Purple', 'Green'], lat: 12.9756, lng: 77.5728, isInterchange: true, ...DEFAULT_TIMETABLE, frequencyMin: 4, safeZoneNote: 'Major Interchange Hub · Police Outpost, 24/7 Security & Help Desk' },
  { id: 'GL-08', name: 'Chickpete', line: 'Green', lines: ['Green'], lat: 12.9665, lng: 77.5746, ...DEFAULT_TIMETABLE },
  { id: 'GL-09', name: 'KR Market', line: 'Green', lines: ['Green'], lat: 12.9612, lng: 77.5746, ...DEFAULT_TIMETABLE },
  { id: 'GL-10', name: 'National College', line: 'Green', lines: ['Green'], lat: 12.9506, lng: 77.5737, ...DEFAULT_TIMETABLE },
  { id: 'GL-11', name: 'Lalbagh', line: 'Green', lines: ['Green'], lat: 12.9465, lng: 77.5801, ...DEFAULT_TIMETABLE },
  { id: 'GL-12', name: 'South End Circle', line: 'Green', lines: ['Green'], lat: 12.9383, lng: 77.5801, ...DEFAULT_TIMETABLE },
  { id: 'GL-13', name: 'Jayanagar', line: 'Green', lines: ['Green'], lat: 12.9296, lng: 77.5801, ...DEFAULT_TIMETABLE },
  { id: 'GL-14', name: 'RV Road', line: 'Green', lines: ['Green', 'Yellow'], lat: 12.9214, lng: 77.5801, isInterchange: true, ...DEFAULT_TIMETABLE, safeZoneNote: 'Green–Yellow Interchange · Well-Lit Safe Transit Zone' },
  { id: 'GL-15', name: 'Banashankari', line: 'Green', lines: ['Green'], lat: 12.9154, lng: 77.5736, ...DEFAULT_TIMETABLE },
  { id: 'GL-16', name: 'JP Nagar', line: 'Green', lines: ['Green'], lat: 12.9073, lng: 77.5732, ...DEFAULT_TIMETABLE },
  { id: 'GL-17', name: 'Yelachenahalli', line: 'Green', lines: ['Green'], lat: 12.8960, lng: 77.5701, ...DEFAULT_TIMETABLE },
  { id: 'GL-18', name: 'Silk Institute', line: 'Green', lines: ['Green'], lat: 12.8618, lng: 77.5446, ...DEFAULT_TIMETABLE },
];

export const YELLOW_LINE_STATIONS: MetroStation[] = [
  { id: 'YL-01', name: 'RV Road', line: 'Yellow', lines: ['Green', 'Yellow'], lat: 12.9214, lng: 77.5801, isInterchange: true, ...DEFAULT_TIMETABLE, firstTrain: '05:30 AM', lastTrain: '10:45 PM', frequencyMin: 10 },
  { id: 'YL-02', name: 'Ragigudda', line: 'Yellow', lines: ['Yellow'], lat: 12.9173, lng: 77.5920, ...DEFAULT_TIMETABLE, firstTrain: '05:30 AM', lastTrain: '10:45 PM', frequencyMin: 10 },
  { id: 'YL-03', name: 'Jayadeva Hospital', line: 'Yellow', lines: ['Yellow'], lat: 12.9168, lng: 77.6000, ...DEFAULT_TIMETABLE, firstTrain: '05:30 AM', lastTrain: '10:45 PM', frequencyMin: 10 },
  { id: 'YL-04', name: 'BTM Layout', line: 'Yellow', lines: ['Yellow'], lat: 12.9166, lng: 77.6101, ...DEFAULT_TIMETABLE, firstTrain: '05:30 AM', lastTrain: '10:45 PM', frequencyMin: 10 },
  { id: 'YL-05', name: 'Central Silk Board', line: 'Yellow', lines: ['Yellow'], lat: 12.9172, lng: 77.6227, ...DEFAULT_TIMETABLE, firstTrain: '05:30 AM', lastTrain: '10:45 PM', frequencyMin: 10 },
  { id: 'YL-06', name: 'HSR Layout (Agara/Bommanahalli)', line: 'Yellow', lines: ['Yellow'], lat: 12.9056, lng: 77.6248, ...DEFAULT_TIMETABLE, firstTrain: '05:30 AM', lastTrain: '10:45 PM', frequencyMin: 10 },
  { id: 'YL-07', name: 'Kudlu Gate', line: 'Yellow', lines: ['Yellow'], lat: 12.8902, lng: 77.6388, ...DEFAULT_TIMETABLE, firstTrain: '05:30 AM', lastTrain: '10:45 PM', frequencyMin: 10 },
  { id: 'YL-08', name: 'Hosa Road', line: 'Yellow', lines: ['Yellow'], lat: 12.8707, lng: 77.6524, ...DEFAULT_TIMETABLE, firstTrain: '05:30 AM', lastTrain: '10:45 PM', frequencyMin: 10 },
  { id: 'YL-09', name: 'Electronic City', line: 'Yellow', lines: ['Yellow'], lat: 12.8452, lng: 77.6632, ...DEFAULT_TIMETABLE, firstTrain: '05:30 AM', lastTrain: '10:45 PM', frequencyMin: 10 },
  { id: 'YL-10', name: 'Bommasandra', line: 'Yellow', lines: ['Yellow'], lat: 12.8152, lng: 77.6845, ...DEFAULT_TIMETABLE, firstTrain: '05:30 AM', lastTrain: '10:45 PM', frequencyMin: 10 },
];

export const BENGALURU_METRO_LINES: MetroLine[] = [
  {
    id: 'Purple',
    name: 'Purple Line',
    corridor: 'Challaghatta ↔ Whitefield (Kadugodi)',
    color: '#8b5cf6',
    badgeBg: '#7c3aed',
    stations: PURPLE_LINE_STATIONS,
  },
  {
    id: 'Green',
    name: 'Green Line',
    corridor: 'Nagasandra ↔ Silk Institute',
    color: '#16a34a',
    badgeBg: '#15803d',
    stations: GREEN_LINE_STATIONS,
  },
  {
    id: 'Yellow',
    name: 'Yellow Line',
    corridor: 'RV Road ↔ Bommasandra',
    color: '#eab308',
    badgeBg: '#ca8a04',
    stations: YELLOW_LINE_STATIONS,
  },
];

// Deduplicated stations list (merges interchange stations like Majestic and RV Road)
export const ALL_METRO_STATIONS: MetroStation[] = (() => {
  const seen = new Map<string, MetroStation>();
  for (const line of BENGALURU_METRO_LINES) {
    for (const st of line.stations) {
      const key = `${st.lat.toFixed(4)},${st.lng.toFixed(4)}`;
      if (!seen.has(key)) {
        seen.set(key, st);
      }
    }
  }
  return Array.from(seen.values());
})();

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestMetroStations(
  lat: number,
  lng: number,
  limit = 3
): Array<MetroStation & { distanceKm: number }> {
  return ALL_METRO_STATIONS
    .map((st) => ({
      ...st,
      distanceKm: haversineDistanceKm(lat, lng, st.lat, st.lng),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}
