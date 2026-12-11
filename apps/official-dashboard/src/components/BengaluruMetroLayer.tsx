import React from 'react';
import { Polyline, CircleMarker, Circle, Popup, Tooltip } from 'react-leaflet';
import {
  BENGALURU_METRO_LINES,
  ALL_METRO_STATIONS,
} from '@shared/bengaluruMetro';

interface BengaluruMetroLayerProps {
  visible: boolean;
  highlightSafeZones?: boolean;
}

const LINE_COLORS: Record<string, string> = {
  Purple: '#8b5cf6',
  Green: '#16a34a',
  Yellow: '#eab308',
};

const BengaluruMetroLayer: React.FC<BengaluruMetroLayerProps> = ({
  visible,
  highlightSafeZones = true,
}) => {
  if (!visible) return null;

  return (
    <>
      {BENGALURU_METRO_LINES.map((line) => {
        const positions = line.stations.map((s) => [s.lat, s.lng] as [number, number]);
        return (
          <React.Fragment key={line.id}>
            <Polyline
              positions={positions}
              pathOptions={{
                color: '#ffffff',
                weight: 9,
                opacity: 0.85,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
            <Polyline
              positions={positions}
              pathOptions={{
                color: line.color,
                weight: 5.5,
                opacity: 0.95,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            >
              <Popup>
                <div className="text-xs min-w-[200px]">
                  <p className="font-bold text-sm" style={{ color: line.badgeBg }}>
                    🚇 Namma Metro — {line.name}
                  </p>
                  <p className="text-gray-600 mt-1">{line.corridor}</p>
                  <p className="text-gray-500 mt-1">{line.stations.length} Stations · Safe Transit Corridor</p>
                </div>
              </Popup>
            </Polyline>
          </React.Fragment>
        );
      })}

      {highlightSafeZones &&
        ALL_METRO_STATIONS.map((station) => (
          <Circle
            key={`mz-dash-${station.id}`}
            center={[station.lat, station.lng]}
            radius={350}
            pathOptions={{
              color: '#0d9488',
              fillColor: '#14b8a6',
              fillOpacity: 0.1,
              weight: 1.5,
              dashArray: '4 4',
            }}
          />
        ))}

      {ALL_METRO_STATIONS.map((station) => {
        const color = LINE_COLORS[station.line] || '#8b5cf6';
        return (
          <CircleMarker
            key={station.id}
            center={[station.lat, station.lng]}
            radius={station.isInterchange ? 8 : 5.5}
            pathOptions={{
              color: '#ffffff',
              weight: 2.5,
              fillColor: color,
              fillOpacity: 1,
            }}
          >
            <Tooltip direction="top" offset={[0, -6]} opacity={0.95}>
              <span className="font-bold text-xs">
                🚇 {station.name} ({station.lines.join(' / ')})
              </span>
            </Tooltip>
            <Popup>
              <div className="p-1 min-w-[210px]">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <h4 className="font-bold text-sm text-gray-900">🚇 {station.name}</h4>
                  {station.isInterchange && (
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-purple-100 text-purple-800 rounded-full">
                      Interchange
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1 mb-2">
                  {station.lines.map((l) => (
                    <span
                      key={l}
                      className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white"
                      style={{ backgroundColor: LINE_COLORS[l] }}
                    >
                      {l} Line
                    </span>
                  ))}
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800">
                    🛡️ High-Vigilance Zone
                  </span>
                </div>
                <p className="text-xs text-gray-600 mb-2">{station.safeZoneNote}</p>
                <div className="bg-gray-50 rounded-lg p-2 text-[11px] text-gray-700 space-y-0.5 border border-gray-200">
                  <div><strong>First Train:</strong> {station.firstTrain}</div>
                  <div><strong>Last Train:</strong> {station.lastTrain}</div>
                  <div><strong>Frequency:</strong> Every {station.frequencyMin} mins</div>
                </div>
              </div>
            </Popup>
          </CircleMarker>
        );
      })}
    </>
  );
};

export default BengaluruMetroLayer;
