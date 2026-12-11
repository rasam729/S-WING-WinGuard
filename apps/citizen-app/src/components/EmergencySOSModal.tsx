import React, { useState, useMemo } from 'react';
import {
  findNearestMetroStations,
  haversineDistanceKm,
} from '@shared/bengaluruMetro';

interface EmergencySOSModalProps {
  isOpen: boolean;
  onClose: () => void;
  userLocation: [number, number] | null;
  infrastructure: any[];
  onFlyToLocation: (lat: number, lng: number) => void;
  onOpenSafeRoute: () => void;
}

const BENGALURU_FALLBACK: [number, number] = [12.9716, 77.5946];

const EmergencySOSModal: React.FC<EmergencySOSModalProps> = ({
  isOpen,
  onClose,
  userLocation,
  infrastructure,
  onFlyToLocation,
  onOpenSafeRoute,
}) => {
  const [shareStatus, setShareStatus] = useState<string>('');
  const [sosSent, setSosSent] = useState(false);

  const activeCoords = userLocation || BENGALURU_FALLBACK;

  const nearestPolice = useMemo(() => {
    const booths = infrastructure.filter((i) => i.type === 'police_booth');
    if (booths.length === 0) return null;
    return booths
      .map((b) => ({
        ...b,
        distanceKm: haversineDistanceKm(activeCoords[0], activeCoords[1], Number(b.latitude), Number(b.longitude)),
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm)[0];
  }, [infrastructure, activeCoords]);

  const nearestHospital = useMemo(() => {
    const hospitals = infrastructure.filter((i) => i.type === 'hospital');
    if (hospitals.length === 0) return null;
    return hospitals
      .map((h) => ({
        ...h,
        distanceKm: haversineDistanceKm(activeCoords[0], activeCoords[1], Number(h.latitude), Number(h.longitude)),
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm)[0];
  }, [infrastructure, activeCoords]);

  const nearestMetro = useMemo(() => {
    return findNearestMetroStations(activeCoords[0], activeCoords[1], 1)[0] || null;
  }, [activeCoords]);

  if (!isOpen) return null;

  const handleShareLiveGPS = async () => {
    const lat = activeCoords[0].toFixed(6);
    const lng = activeCoords[1].toFixed(6);
    const mapsUrl = `https://maps.google.com/?q=${lat},${lng}`;
    const message = `🚨 WinGuard Live Safety Share: I am currently at ${lat}, ${lng} (${mapsUrl}). Nearest Metro: ${nearestMetro?.name || 'N/A'}.`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: 'WinGuard Live GPS Location',
          text: message,
          url: mapsUrl,
        });
        setShareStatus('✅ Live GPS shared via device share sheet!');
      } else {
        await navigator.clipboard.writeText(message);
        setShareStatus('✅ Live GPS & Google Maps link copied to clipboard!');
      }
    } catch {
      try {
        await navigator.clipboard.writeText(message);
        setShareStatus('✅ Live GPS link copied to clipboard!');
      } catch {
        setShareStatus(`📍 Location ready: ${lat}, ${lng}`);
      }
    }
  };

  const handleBroadcastSOS = async () => {
    try {
      await fetch('/api/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: 1,
          type: 'danger',
          message: `🚨 SOS Quick-Help Triggered near ${activeCoords[0].toFixed(4)}, ${activeCoords[1].toFixed(4)} (Nearest Metro: ${nearestMetro?.name || 'Bengaluru'})`,
        }),
      });
      setSosSent(true);
      setShareStatus('🚨 SOS alert broadcast to WinGuard Official Command Center!');
    } catch {
      setShareStatus('⚠️ Network unavailable — use 112 / 1091 direct dialer below.');
    }
  };

  return (
    <div className="fixed inset-0 z-[1200] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border-2 border-red-200">
        {/* Header */}
        <div className="bg-gradient-to-r from-red-600 via-rose-600 to-orange-600 p-5 text-white rounded-t-3xl flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/20 flex items-center justify-center text-2xl animate-pulse">
              🚨
            </div>
            <div>
              <h2 className="text-xl font-black">Emergency Assistance & Quick Help</h2>
              <p className="text-xs text-red-100">
                {userLocation ? 'Using your live GPS coordinates' : 'Using Bengaluru reference coordinates'} ({activeCoords[0].toFixed(4)}, {activeCoords[1].toFixed(4)})
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-white/20 rounded-xl transition"
            aria-label="Close SOS modal"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Live GPS Share + SOS Broadcast */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              onClick={handleShareLiveGPS}
              className="py-3 px-4 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-bold text-sm shadow-lg hover:shadow-xl transition flex items-center justify-center gap-2"
            >
              <span>📍</span> Share Live GPS Link
            </button>
            <button
              onClick={handleBroadcastSOS}
              disabled={sosSent}
              className={`py-3 px-4 rounded-2xl font-bold text-sm shadow-lg transition flex items-center justify-center gap-2 ${
                sosSent
                  ? 'bg-green-600 text-white'
                  : 'bg-gradient-to-r from-red-600 to-rose-600 text-white hover:shadow-xl'
              }`}
            >
              <span>{sosSent ? '✅' : '🆘'}</span>
              {sosSent ? 'SOS Alert Sent' : 'Alert Command Center'}
            </button>
          </div>

          {shareStatus && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs font-semibold text-blue-900">
              {shareStatus}
            </div>
          )}

          {/* One-Tap Emergency Dialer */}
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500 mb-2.5">
              One-Tap Emergency Dialer (India / Bengaluru)
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <a
                href="tel:112"
                className="flex items-center gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 hover:bg-red-100 transition"
              >
                <span className="text-xl">📞</span>
                <div>
                  <p className="text-sm font-black text-red-700">112</p>
                  <p className="text-[11px] text-red-600 font-medium">National Emergency</p>
                </div>
              </a>
              <a
                href="tel:1091"
                className="flex items-center gap-2.5 p-3 rounded-xl bg-purple-50 border border-purple-200 hover:bg-purple-100 transition"
              >
                <span className="text-xl">👩</span>
                <div>
                  <p className="text-sm font-black text-purple-700">1091</p>
                  <p className="text-[11px] text-purple-600 font-medium">Women Helpline</p>
                </div>
              </a>
              <a
                href="tel:100"
                className="flex items-center gap-2.5 p-3 rounded-xl bg-blue-50 border border-blue-200 hover:bg-blue-100 transition"
              >
                <span className="text-xl">👮</span>
                <div>
                  <p className="text-sm font-black text-blue-700">100</p>
                  <p className="text-[11px] text-blue-600 font-medium">Bengaluru Police</p>
                </div>
              </a>
              <a
                href="tel:108"
                className="flex items-center gap-2.5 p-3 rounded-xl bg-pink-50 border border-pink-200 hover:bg-pink-100 transition"
              >
                <span className="text-xl">🚑</span>
                <div>
                  <p className="text-sm font-black text-pink-700">108</p>
                  <p className="text-[11px] text-pink-600 font-medium">Medical / Ambulance</p>
                </div>
              </a>
            </div>
          </div>

          {/* Nearest High-Vigilance Safe Zones */}
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500 mb-2.5">
              Nearest Verified Safe Zones
            </h3>
            <div className="space-y-2.5">
              {nearestMetro && (
                <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-teal-900">
                      🚇 {nearestMetro.name} Metro ({nearestMetro.lines.join('/')})
                    </p>
                    <p className="text-[11px] text-teal-700">
                      {nearestMetro.distanceKm.toFixed(2)} km away · Last train {nearestMetro.lastTrain} · Every {nearestMetro.frequencyMin}m
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      onFlyToLocation(nearestMetro.lat, nearestMetro.lng);
                      onClose();
                    }}
                    className="px-2.5 py-1.5 bg-teal-600 text-white rounded-lg text-xs font-bold hover:bg-teal-700 flex-shrink-0"
                  >
                    Locate
                  </button>
                </div>
              )}

              {nearestPolice && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-blue-900">
                      👮 Nearest Police Booth
                    </p>
                    <p className="text-[11px] text-blue-700">
                      {nearestPolice.distanceKm.toFixed(2)} km away {nearestPolice.notes ? `· ${nearestPolice.notes}` : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      onFlyToLocation(Number(nearestPolice.latitude), Number(nearestPolice.longitude));
                      onClose();
                    }}
                    className="px-2.5 py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 flex-shrink-0"
                  >
                    Locate
                  </button>
                </div>
              )}

              {nearestHospital && (
                <div className="p-3 rounded-xl bg-pink-50 border border-pink-200 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-pink-900">
                      🏥 {nearestHospital.notes || 'Nearest Hospital'}
                    </p>
                    <p className="text-[11px] text-pink-700">
                      {nearestHospital.distanceKm.toFixed(2)} km away · 24/7 Emergency Care
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      onFlyToLocation(Number(nearestHospital.latitude), Number(nearestHospital.longitude));
                      onClose();
                    }}
                    className="px-2.5 py-1.5 bg-pink-600 text-white rounded-lg text-xs font-bold hover:bg-pink-700 flex-shrink-0"
                  >
                    Locate
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Guardian Path Action */}
          <button
            onClick={() => {
              onClose();
              onOpenSafeRoute();
            }}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-sm shadow-lg hover:shadow-xl transition flex items-center justify-center gap-2"
          >
            <span>🛡️</span> Open Women-Safe Guardian Path Planner
          </button>
        </div>
      </div>
    </div>
  );
};

export default EmergencySOSModal;
