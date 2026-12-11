import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup, Circle, Polyline, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import io from 'socket.io-client';
import { useAuth } from '../contexts/AuthContext';
import ViosaChatbot from '../components/ViosaChatbot';
import NavigationEngine from '../components/NavigationEngine';
import BengaluruMetroLayer from '../components/BengaluruMetroLayer';
import EmergencySOSModal from '../components/EmergencySOSModal';
import { calculateDistance } from '../store/issuesStore';
import { MAP_CITY_PRESETS, MapCityPreset, findNearestMetroStations } from '@shared/bengaluruMetro';
import { getOfflineReports, syncOfflineReports } from '../utils/offlineQueue';

// Fix Leaflet default marker icons
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// India center coordinates for country-wide view
const INDIA_CENTER: [number, number] = [20.5937, 78.9629];
const INDIA_ZOOM = 5;
const BENGALURU_CENTER: [number, number] = [12.9716, 77.5946];

interface Report {
  report_id: number;
  category: string;
  severity: number;
  description: string;
  latitude: number;
  longitude: number;
  status: string;
  created_at: string;
  estimated_fix_date?: string;
}

interface Notification {
  notification_id: number;
  message: string;
  type: string;
  sent_at: string;
  read_at?: string;
}

// Custom marker icons
// Custom marker icons (unused but kept for future use)
// const createCustomIcon = (color: string) => {
//   return L.divIcon({
//     className: 'custom-marker',
//     html: `<div style="background: ${color}; width: 24px; height: 24px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3);"></div>`,
//     iconSize: [24, 24],
//     iconAnchor: [12, 12],
//   });
// };

const MapPage: React.FC = () => {
  const navigate = useNavigate();
  const { logout, user, token } = useAuth();
  const [reports, setReports] = useState<Report[]>([]);
  const [infrastructure, setInfrastructure] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showNavigationEngine, setShowNavigationEngine] = useState(false);
  const [showChatbot, setShowChatbot] = useState(false);
  const [showSOSModal, setShowSOSModal] = useState(false);
  const [showMetroLayer, setShowMetroLayer] = useState(true);
  const [womenSafetyMode, setWomenSafetyMode] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string>('india');
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(() => getOfflineReports().length);
  const [showCoordinatePicker, setShowCoordinatePicker] = useState(false);
  const [pickedCoordinates, setPickedCoordinates] = useState<[number, number] | null>(null);
  const [pickedPlaceName, setPickedPlaceName] = useState<string>('');
  const [userLocation, setUserLocation] = useState<[number, number] | null>(null);
  const [activeRoute, setActiveRoute] = useState<any | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [highlightedLocation, setHighlightedLocation] = useState<[number, number] | null>(null);
  const [isTrackingLocation, setIsTrackingLocation] = useState(false);
  const [currentDirection, setCurrentDirection] = useState<string>('');
  const watchIdRef = useRef<number | null>(null);
  const mapRef = useRef<any>(null);
  
  // Route state
  const [destination, setDestination] = useState<[number, number] | null>(null);
  const [routePoints, setRoutePoints] = useState<Array<{ lat: number; lng: number; safetyScore: number }>>([]);
  const [routeStats, setRouteStats] = useState<any>(null);

  // Form state (kept for backward compatibility)
  const [formData, setFormData] = useState({
    category: 'Pothole',
    severity: 5,
    description: '',
    latitude: BENGALURU_CENTER[0],
    longitude: BENGALURU_CENTER[1],
  });

  // Enhanced search for places using Nominatim (OpenStreetMap) - Google Maps style
  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    
    setIsSearching(true);
    try {
      // Try multiple search strategies for better results
      const searches = [
      // Primary: global search
        fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}&limit=5&addressdetails=1`),
        // Secondary: slight bias toward user's likely region
        fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}&limit=3&addressdetails=1&accept-language=en`)
      ];
      
      const responses = await Promise.all(searches);
      const results1 = await responses[0].json();
      const results2 = await responses[1].json();
      
      // Combine and deduplicate results
      const allResults = [...results1, ...results2];
      const uniqueResults = allResults.filter((result, index, self) =>
        index === self.findIndex((r) => r.place_id === result.place_id)
      );
      
      setSearchResults(uniqueResults.slice(0, 8)); // Show top 8 results
    } catch (error) {
      console.error('Search error:', error);
      // Fallback to basic search
      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}&limit=5`
        );
        const data = await response.json();
        setSearchResults(data);
      } catch (fallbackError) {
        console.error('Fallback search error:', fallbackError);
      }
    } finally {
      setIsSearching(false);
    }
  };

  // Handle search result selection
  const handleSelectSearchResult = (result: any) => {
    const lat = parseFloat(result.lat);
    const lon = parseFloat(result.lon);
    
    setHighlightedLocation([lat, lon]);
    
    // Fly to location
    if (mapRef.current) {
      mapRef.current.flyTo([lat, lon], 15, {
        duration: 2
      });
    }
    
    setSearchResults([]);
    setSearchQuery('');
  };

  // Reverse geocode to get place name from coordinates
  const reverseGeocode = async (lat: number, lon: number) => {
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`
      );
      const data = await response.json();
      setPickedPlaceName(data.display_name || `${lat.toFixed(4)}, ${lon.toFixed(4)}`);
    } catch (error) {
      console.error('Reverse geocode error:', error);
      setPickedPlaceName(`${lat.toFixed(4)}, ${lon.toFixed(4)}`);
    }
  };

  // Map reference component
  const MapRefSetter = () => {
    const map = useMap();
    useEffect(() => {
      mapRef.current = map;
    }, [map]);
    return null;
  };

  // Map click handler component
  const MapClickHandler = () => {
    useMapEvents({
      click: (e) => {
        if (showCoordinatePicker) {
          setPickedCoordinates([e.latlng.lat, e.latlng.lng]);
          reverseGeocode(e.latlng.lat, e.latlng.lng);
        }
      },
    });
    return null;
  };

  const handleSyncOfflineQueue = async () => {
    const authToken = token || localStorage.getItem('winguard_token');
    const result = await syncOfflineReports(authToken);
    setOfflineQueueCount(getOfflineReports().length);
    if (result.syncedCount > 0) {
      fetchReports();
      alert(`🔄 Synced ${result.syncedCount} offline report(s) to WinGuard!`);
    }
  };

  useEffect(() => {
    fetchReports();
    fetchNotifications();
    fetchInfrastructure();
    if (navigator.onLine && getOfflineReports().length > 0) {
      handleSyncOfflineQueue();
    }

    const onOnline = () => {
      setIsOnline(true);
      handleSyncOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    // Request notification permission
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
    
    // Connect to Socket.io for real-time updates
    const socket = io('http://localhost:3000');
    
    socket.on('new-report', (data: any) => {
      console.log('New report received:', data);
      fetchReports();
    });
    
    socket.on('report-updated', (data: any) => {
      console.log('Report updated:', data);
      fetchReports();
      fetchNotifications();
      
      // Show alert if a report was resolved
      if (data.status === 'Resolved' || data.status === 'resolved') {
        // Fetch notifications to show the resolved alert
        setTimeout(() => {
          fetchNotifications();
          setShowNotifications(true);
        }, 500);
      }
    });

    socket.on('infrastructure-added', (data: any) => {
      console.log('New infrastructure added:', data);
      fetchInfrastructure();
    });

    socket.on('report-status-changed', (data: any) => {
      console.log('Report status changed:', data);
      fetchReports();
      fetchNotifications();
      
      // If resolved, show notification panel
      if (data.status === 'Resolved') {
        setTimeout(() => {
          fetchNotifications();
          setShowNotifications(true);
        }, 500);
      }
    });

    // Listen for report-resolved events (real-time notification)
    socket.on('report-resolved', (data: any) => {
      console.log('🎉 Report resolved:', data);
      
      // Refresh reports to remove resolved one from map
      fetchReports();
      fetchNotifications();
      
      // Show browser notification
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Issue Resolved! ✅', {
          body: data.message || `Your ${data.category} report has been fixed!`,
          icon: '/WinGuard_Logo.png',
          badge: '/WinGuard_Logo.png',
          tag: `report-${data.reportId}`,
          requireInteraction: true
        });
      }
      
      // Show in-app notification panel
      setTimeout(() => {
        setShowNotifications(true);
      }, 500);
      
      // Show success toast
      alert(`✅ Great news! Your ${data.category} report has been resolved by officials!`);
    });

    // Listen for new notifications
    socket.on('new-notification', (data: any) => {
      console.log('📬 New notification:', data);
      fetchNotifications();
    });
    
    return () => {
      socket.disconnect();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const fetchReports = async () => {
    try {
      const response = await fetch('/api/map/map-data');
      const data = await response.json();
      if (data.success) {
        // Filter out resolved issues - only show active issues
        const activeReports = data.data.filter((report: Report) => 
          report.status !== 'Resolved' && report.status !== 'resolved'
        );
        setReports(activeReports);
      }
    } catch (error) {
      console.error('Error fetching reports:', error);
    }
  };

  const fetchInfrastructure = async () => {
    try {
      const response = await fetch('/api/infrastructure');
      const data = await response.json();
      if (data.success) {
        setInfrastructure(data.data);
      }
    } catch (error) {
      console.error('Error fetching infrastructure:', error);
    }
  };

  const fetchNotifications = async () => {
    try {
      const response = await fetch('/api/notifications?unread_only=true');
      const data = await response.json();
      if (data.success) {
        setNotifications(data.data);
      }
    } catch (error) {
      console.error('Error fetching notifications:', error);
    }
  };

  const applyCityPreset = (preset: MapCityPreset) => {
    setActivePresetId(preset.id);
    if (mapRef.current) {
      mapRef.current.flyTo(preset.center, preset.zoom, { duration: 1.5 });
    }
  };

  const flyToLocation = (lat: number, lng: number, zoom = 15) => {
    if (mapRef.current) {
      mapRef.current.flyTo([lat, lng], zoom, { duration: 1.5 });
    }
  };

  // Compute Women Safety Mode after-dark insights near user or Bengaluru center
  const safetyRefPoint = userLocation || BENGALURU_CENTER;
  const darkHazardReports = reports.filter((r) => {
    const cat = (r.category || '').toLowerCase();
    const desc = (r.description || '').toLowerCase();
    return (
      cat.includes('streetlight') ||
      cat.includes('dark') ||
      cat.includes('crime') ||
      /dark|light|isolated|unsafe|harass/.test(desc)
    );
  });
  const brokenStreetlights = infrastructure.filter(
    (i) => i.type === 'streetlight' && i.status === 'broken'
  );
  const nearbyDarkZonesCount =
    darkHazardReports.filter(
      (r) =>
        calculateDistance(
          { lat: safetyRefPoint[0], lng: safetyRefPoint[1] },
          { lat: r.latitude, lng: r.longitude }
        ) <= 3
    ).length +
    brokenStreetlights.filter(
      (s) =>
        calculateDistance(
          { lat: safetyRefPoint[0], lng: safetyRefPoint[1] },
          { lat: Number(s.latitude), lng: Number(s.longitude) }
        ) <= 3
    ).length;
  const nearestMetroForBanner = findNearestMetroStations(safetyRefPoint[0], safetyRefPoint[1], 1)[0];

  const getMarkerColor = (status: string, severity: number, type: string) => {
    // Hospitals are always pink
    if (type === 'hospital') return '#ec4899'; // pink
    // Police booths are always blue
    if (type === 'police_booth') return '#3b82f6'; // blue
    // Other issues based on status (decided by city official)
    if (status === 'Resolved' || status === 'resolved') return '#22c55e'; // green ✓ resolved
    if (status === 'In Progress' || status === 'in_progress') return '#3b82f6'; // blue → in progress
    if (status === 'Critical' || status === 'critical') return '#ef4444'; // red → critical/pending
    // Fallback: base on severity if status unclear
    if (severity >= 8) return '#ef4444'; // red
    if (severity >= 5) return '#f59e0b'; // orange
    return '#eab308'; // yellow
  };

  const getMarkerIcon = (type: string) => {
    if (type === 'hospital') return '🏥';
    if (type === 'police_booth') return '👮';
    if (type === 'pothole') return '🕳️';
    if (type === 'streetlight') return '💡';
    return '⚠️';
  };

  const getUserLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const location: [number, number] = [
            position.coords.latitude,
            position.coords.longitude,
          ];
          setUserLocation(location);
          setFormData({ ...formData, latitude: location[0], longitude: location[1] });
        },
        (error) => {
          console.error('Error getting location:', error);
          alert('Could not get your location. Using Bengaluru center.');
        }
      );
    }
  };

  // Real-time location tracking
  const startLocationTracking = () => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser');
      return;
    }

    setIsTrackingLocation(true);
    
    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const newLocation: [number, number] = [
          position.coords.latitude,
          position.coords.longitude,
        ];
        setUserLocation(newLocation);
        
        // Update direction if navigating
        if (activeRoute && activeRoute.path && activeRoute.path.length > 0) {
          updateNavigationDirection(newLocation);
        }
      },
      (error) => {
        console.error('Error tracking location:', error);
        setIsTrackingLocation(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 5000,
        maximumAge: 0,
      }
    );
  };

  const stopLocationTracking = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsTrackingLocation(false);
    setCurrentDirection('');
  };

  const updateNavigationDirection = (currentLoc: [number, number]) => {
    if (!activeRoute || !activeRoute.path || activeRoute.path.length === 0) return;

    // Find nearest point on route
    let nearestPoint = activeRoute.path[0];
    let minDistance = calculateDistance(
      { lat: currentLoc[0], lng: currentLoc[1] },
      { lat: nearestPoint.lat, lng: nearestPoint.lng }
    );
    let nearestIndex = 0;

    activeRoute.path.forEach((point: any, index: number) => {
      const dist = calculateDistance(
        { lat: currentLoc[0], lng: currentLoc[1] },
        { lat: point.lat, lng: point.lng }
      );
      if (dist < minDistance) {
        minDistance = dist;
        nearestPoint = point;
        nearestIndex = index;
      }
    });

    // Get next point for direction
    if (nearestIndex < activeRoute.path.length - 1) {
      const nextPoint = activeRoute.path[nearestIndex + 1];
      const bearing = calculateBearing(
        { lat: currentLoc[0], lng: currentLoc[1] },
        { lat: nextPoint.lat, lng: nextPoint.lng }
      );
      const direction = getDirectionFromBearing(bearing);
      const distance = minDistance * 1000; // Convert to meters

      if (distance < 50) {
        setCurrentDirection(`Continue ${direction}`);
      } else if (distance < 100) {
        setCurrentDirection(`In ${Math.round(distance)}m, turn ${direction}`);
      } else {
        setCurrentDirection(`Follow route ${direction} for ${(minDistance).toFixed(1)}km`);
      }
    } else {
      setCurrentDirection('You are approaching your destination');
    }
  };

  const calculateBearing = (start: { lat: number; lng: number }, end: { lat: number; lng: number }): number => {
    const startLat = start.lat * Math.PI / 180;
    const startLng = start.lng * Math.PI / 180;
    const endLat = end.lat * Math.PI / 180;
    const endLng = end.lng * Math.PI / 180;

    const dLng = endLng - startLng;
    const y = Math.sin(dLng) * Math.cos(endLat);
    const x = Math.cos(startLat) * Math.sin(endLat) - Math.sin(startLat) * Math.cos(endLat) * Math.cos(dLng);
    const bearing = Math.atan2(y, x) * 180 / Math.PI;

    return (bearing + 360) % 360;
  };

  const getDirectionFromBearing = (bearing: number): string => {
    const directions = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
    const index = Math.round(bearing / 45) % 8;
    return directions[index];
  };

  // Location search using Nominatim API
  const searchLocation = async (query: string) => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }

    setIsSearching(true);
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=5&addressdetails=1`
      );
      const data = await response.json();
      setSearchResults(data);
    } catch (error) {
      console.error('Search error:', error);
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchQuery) {
        searchLocation(searchQuery);
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Cleanup location tracking on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const clearRoute = () => {
    setDestination(null);
    setRoutePoints([]);
    setRouteStats(null);
    setActiveRoute(null);
  };

  const getNearbyReports = () => {
    if (!userLocation) return [];
    const searchRadius = 5000; // 5km
    return reports.filter(report => {
      const distance = calculateDistance(
        { lat: userLocation[0], lng: userLocation[1] },
        { lat: report.latitude, lng: report.longitude }
      );
      return distance <= searchRadius;
    });
  };

  const handleRouteConfirm = (route: any) => {
    setActiveRoute(route);
    setRoutePoints(route.path);
    setRouteStats(route.stats);
    
    // Set destination
    if (route.path.length > 0) {
      const lastPoint = route.path[route.path.length - 1];
      setDestination([lastPoint.lat, lastPoint.lng]);
    }
    
    if (route.path.length > 0 && mapRef.current) {
      const bounds = L.latLngBounds(route.path.map((p: any) => [p.lat, p.lng]));
      mapRef.current.fitBounds(bounds, { padding: [50, 50] });
    }
    
    setShowNavigationEngine(false);
  };

  const handleRouteSelection = (route: any) => {
    // For Viosa chatbot integration
    const points = route.waypoints?.map((wp: any) => ({
      lat: wp.lat,
      lng: wp.lng,
      safetyScore: wp.safetyScore || route.safetyScore
    })) || route.path;
    
    setActiveRoute({
      path: points,
      stats: {
        distanceKm: route.distance,
        estimatedMinutes: route.estimatedTime,
        avgSafetyScore: route.safetyScore,
        safetyRating: route.recommendation
      },
      color: route.color,
      name: route.name
    });
    
    setRoutePoints(points);
    setRouteStats({
      distanceKm: route.distance,
      estimatedMinutes: route.estimatedTime,
      avgSafetyScore: route.safetyScore,
      safetyRating: route.recommendation
    });
    
    if (points.length > 0) {
      const lastPoint = points[points.length - 1];
      setDestination([lastPoint.lat, lastPoint.lng]);
    }
  };

  return (
    <div className="relative h-screen w-full bg-gray-50 overflow-hidden">
      {/* Modern Header with Glass Effect */}
      <header className="pro-header absolute top-0 left-0 right-0 z-[1000] bg-white/80 backdrop-blur-xl shadow-lg border-b border-gray-200">
        <div className="flex items-center justify-between px-6 py-4 mobile-px-3 mobile-py-2">
          <div className="flex items-center gap-3 mobile-gap-2">
            <img 
              src="/WinGuard_Logo.png" 
              alt="WinGuard Logo" 
              className="h-12 w-auto drop-shadow-lg"
            />
            <div className="min-w-0">
              <h1 className="text-2xl font-bold mobile-text-wrap">
                <span className="bg-gradient-to-r from-cyan-600 to-teal-600 bg-clip-text text-transparent">Win</span>
                <span className="bg-gradient-to-r from-orange-600 to-amber-600 bg-clip-text text-transparent">Guard</span>
              </h1>
              <p className="text-xs text-gray-500 font-medium truncate">
                Welcome, {user?.fullName || 'User'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 mobile-gap-2 flex-shrink-0">
            <button
              onClick={() => {
                setShowCoordinatePicker(!showCoordinatePicker);
                if (!showCoordinatePicker) {
                  setPickedCoordinates(null);
                }
              }}
              className={`p-3 rounded-xl transition-all duration-200 group ${
                showCoordinatePicker ? 'bg-purple-100' : 'hover:bg-purple-50'
              }`}
              title="Pick Coordinates"
              aria-label="Pick Coordinates"
            >
              <span className={`material-symbols-outlined group-hover:scale-110 transition-transform ${
                showCoordinatePicker ? 'text-purple-600' : 'text-purple-600'
              }`}>
                pin_drop
              </span>
            </button>
            <button
              onClick={() => setShowNavigationEngine(true)}
              className="p-3 hover:bg-blue-50 rounded-xl transition-all duration-200 group"
              title="Guardian Path Navigator"
              aria-label="Navigation"
            >
              <span className="material-symbols-outlined text-blue-600 group-hover:scale-110 transition-transform">explore</span>
            </button>
            <button
              onClick={() => setShowNotifications(!showNotifications)}
              className="relative p-3 hover:bg-gray-100 rounded-xl transition-all duration-200"
              title="Notifications"
              aria-label="Notifications"
            >
              <span className="material-symbols-outlined text-gray-700">notifications</span>
              {notifications.length > 0 && (
                <span className="absolute top-2 right-2 w-2.5 h-2.5 bg-red-500 rounded-full ring-2 ring-white"></span>
              )}
            </button>
            <button
              onClick={logout}
              className="p-3 hover:bg-red-50 rounded-xl transition-all duration-200 group mobile-hidden"
              title="Logout"
              aria-label="Logout"
            >
              <span className="material-symbols-outlined text-red-600 group-hover:scale-110 transition-transform">logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Map */}
      <MapContainer
        center={INDIA_CENTER}
        zoom={INDIA_ZOOM}
        className="h-full w-full"
        zoomControl={false}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        
        <MapRefSetter />
        {/* Map click handler for coordinate picking */}
        <MapClickHandler />

        {/* Bengaluru Namma Metro Lines & Safe-Zone Stations */}
        <BengaluruMetroLayer
          visible={showMetroLayer}
          highlightSafeZones={womenSafetyMode}
          onSelectStation={(st) => {
            flyToLocation(st.lat, st.lng, 16);
          }}
        />

        {/* Women Safety Mode: Highlight Dark Zones, Broken Streetlights & Safe Havens */}
        {womenSafetyMode && (
          <>
            {darkHazardReports.map((r) => (
              <Circle
                key={`ws-rep-${r.report_id}`}
                center={[r.latitude, r.longitude]}
                radius={280}
                pathOptions={{
                  color: '#dc2626',
                  fillColor: '#ef4444',
                  fillOpacity: 0.18,
                  weight: 2,
                  dashArray: '6 4',
                }}
              />
            ))}
            {brokenStreetlights.map((s) => (
              <Circle
                key={`ws-light-${s.infra_id}`}
                center={[Number(s.latitude), Number(s.longitude)]}
                radius={220}
                pathOptions={{
                  color: '#f59e0b',
                  fillColor: '#fbbf24',
                  fillOpacity: 0.2,
                  weight: 2,
                  dashArray: '4 4',
                }}
              />
            ))}
            {infrastructure
              .filter((i) => i.type === 'police_booth' || i.type === 'hospital')
              .map((safe) => (
                <Circle
                  key={`ws-safe-${safe.infra_id}`}
                  center={[Number(safe.latitude), Number(safe.longitude)]}
                  radius={300}
                  pathOptions={{
                    color: safe.type === 'police_booth' ? '#2563eb' : '#db2777',
                    fillColor: safe.type === 'police_booth' ? '#3b82f6' : '#ec4899',
                    fillOpacity: 0.12,
                    weight: 1.5,
                  }}
                />
              ))}
          </>
        )}
        
        {/* Picked coordinate marker */}
        {pickedCoordinates && (
          <Marker
            position={pickedCoordinates}
            icon={L.divIcon({
              className: 'custom-marker',
              html: '<div style="background: linear-gradient(135deg, #8b5cf6, #ec4899); width: 40px; height: 40px; border-radius: 50%; border: 4px solid white; box-shadow: 0 4px 12px rgba(0,0,0,0.3); display: flex; align-items: center; justify-center; color: white; font-size: 20px; animation: pulse 2s infinite;">📍</div>',
              iconSize: [40, 40],
              iconAnchor: [20, 20],
            })}
          >
            <Popup>
              <div className="text-sm">
                <p className="font-bold mb-1">Selected Location</p>
                <p className="text-xs text-gray-600">
                  {pickedCoordinates[0].toFixed(6)}, {pickedCoordinates[1].toFixed(6)}
                </p>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(`${pickedCoordinates[0].toFixed(6)}, ${pickedCoordinates[1].toFixed(6)}`);
                    alert('Coordinates copied to clipboard!');
                  }}
                  className="mt-2 px-3 py-1 bg-blue-500 text-white rounded text-xs font-bold hover:bg-blue-600"
                >
                  Copy Coordinates
                </button>
              </div>
            </Popup>
          </Marker>
        )}
        
        {/* Highlighted search location marker */}
        {highlightedLocation && (
          <>
            <Marker
              position={highlightedLocation}
              icon={L.divIcon({
                className: 'custom-marker',
                html: '<div style="background: linear-gradient(135deg, #3b82f6, #1d4ed8); width: 48px; height: 48px; border-radius: 50%; border: 4px solid white; box-shadow: 0 6px 16px rgba(0,0,0,0.4); display: flex; align-items: center; justify-center; color: white; font-size: 24px; animation: bounce 1s infinite;">📍</div>',
                iconSize: [48, 48],
                iconAnchor: [24, 24],
              })}
            >
              <Popup>
                <div className="text-sm">
                  <p className="font-bold mb-1">Search Result</p>
                  <p className="text-xs text-gray-600">
                    {highlightedLocation[0].toFixed(6)}, {highlightedLocation[1].toFixed(6)}
                  </p>
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(`${highlightedLocation[0].toFixed(6)}, ${highlightedLocation[1].toFixed(6)}`);
                      alert('Coordinates copied to clipboard!');
                    }}
                    className="mt-2 px-3 py-1 bg-blue-500 text-white rounded text-xs font-bold hover:bg-blue-600"
                  >
                    Copy Coordinates
                  </button>
                </div>
              </Popup>
            </Marker>
            <Circle
              center={highlightedLocation}
              radius={200}
              pathOptions={{ color: '#3b82f6', fillColor: '#3b82f6', fillOpacity: 0.15, weight: 3 }}
            />
          </>
        )}
        
        {/* User location */}
        {userLocation && (
          <>
            <Marker position={userLocation}>
              <Popup>
                <div className="text-sm font-semibold">Your Location</div>
              </Popup>
            </Marker>
            <Circle
              center={userLocation}
              radius={5000}
              pathOptions={{ color: '#3b82f6', fillColor: '#3b82f6', fillOpacity: 0.08, weight: 2, dashArray: '10, 10' }}
            />
          </>
        )}

        {/* Destination marker */}
        {destination && (
          <Marker
            position={destination}
            icon={L.divIcon({
              className: 'custom-marker',
              html: '<div style="background: linear-gradient(135deg, #10b981, #059669); width: 40px; height: 40px; border-radius: 50%; border: 4px solid white; box-shadow: 0 4px 12px rgba(0,0,0,0.3); display: flex; align-items: center; justify-center; color: white; font-size: 20px;">🎯</div>',
              iconSize: [40, 40],
              iconAnchor: [20, 20],
            })}
          >
            <Popup>
              <div className="text-sm font-semibold">Destination</div>
            </Popup>
          </Marker>
        )}

        {/* Route visualization with color based on route type - NO CIRCLES */}
        {routePoints.length > 0 && activeRoute && (
          <Polyline
            positions={routePoints.map(p => [p.lat, p.lng])}
            pathOptions={{
              color: activeRoute.color || '#10b981',
              weight: 6,
              opacity: 0.8,
              lineCap: 'round',
              lineJoin: 'round',
            }}
          />
        )}

        {/* Reports */}
        {reports.map((report) => (
          <Marker
            key={report.report_id}
            position={[report.latitude, report.longitude]}
            icon={L.divIcon({
              className: 'custom-marker',
              html: `<div style="background: ${getMarkerColor(report.status, report.severity, report.category.toLowerCase())}; width: 32px; height: 32px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.3); display: flex; align-items: center; justify-center; font-size: 18px;">${getMarkerIcon(report.category.toLowerCase())}</div>`,
              iconSize: [32, 32],
              iconAnchor: [16, 16],
            })}
          >
            <Popup>
              <div className="p-2">
                <h3 className="font-bold text-base flex items-center gap-2">
                  <span>{getMarkerIcon(report.category.toLowerCase())}</span>
                  {report.category}
                </h3>
                <p className="text-sm text-gray-600 mt-1">{report.description}</p>
                <p className="text-xs mt-2">
                  <span className={`px-2 py-1 rounded-full font-medium ${
                    report.status === 'Resolved' ? 'bg-green-100 text-green-800' :
                    report.status === 'In Progress' ? 'bg-orange-100 text-orange-800' :
                    'bg-gray-100 text-gray-800'
                  }`}>
                    {report.status}
                  </span>
                </p>
                <p className="text-xs mt-2">
                  <strong>Road Type:</strong> <span className="font-medium">{(report as any).roadType || 'Unknown'}</span>
                </p>
                <p className="text-xs mt-1">
                  <strong>Contractor:</strong> <span className="font-medium">{(report as any).contractorName || 'Unassigned'}</span>
                </p>
                {report.estimated_fix_date && (
                  <p className="text-xs mt-2 text-blue-600 font-medium">
                    Est. Fix: {new Date(report.estimated_fix_date).toLocaleDateString()}
                  </p>
                )}
              </div>
            </Popup>
          </Marker>
        ))}

        {/* Infrastructure (Police Booths, Streetlights, Hospitals) */}
        {infrastructure.map((infra) => (
          <Marker
            key={infra.infra_id}
            position={[infra.latitude, infra.longitude]}
            icon={L.divIcon({
              className: 'custom-marker',
              html: `<div style="background: ${
                infra.type === 'police_booth' ? '#3b82f6' : 
                infra.type === 'hospital' ? '#ec4899' : 
                infra.type === 'streetlight' ? '#eab308' : '#6b7280'
              }; width: 36px; height: 36px; border-radius: 50%; border: 3px solid white; box-shadow: 0 3px 10px rgba(0,0,0,0.4); display: flex; align-items: center; justify-center; font-size: 20px;">${
                infra.type === 'police_booth' ? '👮' : 
                infra.type === 'hospital' ? '🏥' : 
                infra.type === 'streetlight' ? '💡' : '🏗️'
              }</div>`,
              iconSize: [36, 36],
              iconAnchor: [18, 18],
            })}
          >
            <Popup>
              <div className="p-2">
                <h3 className="font-bold text-base flex items-center gap-2">
                  <span>{
                    infra.type === 'police_booth' ? '👮' : 
                    infra.type === 'hospital' ? '🏥' : 
                    infra.type === 'streetlight' ? '💡' : '🏗️'
                  }</span>
                  {infra.type === 'police_booth' ? 'Police Booth' : 
                   infra.type === 'hospital' ? 'Hospital' : 
                   infra.type === 'streetlight' ? 'Streetlight' : infra.type}
                </h3>
                <p className="text-xs mt-2">
                  <span className={`px-2 py-1 rounded-full font-medium ${
                    infra.status === 'functional' ? 'bg-green-100 text-green-800' :
                    infra.status === 'broken' ? 'bg-red-100 text-red-800' :
                    'bg-yellow-100 text-yellow-800'
                  }`}>
                    {infra.status}
                  </span>
                </p>
                {infra.installed_date && (
                  <p className="text-xs mt-2 text-gray-600">
                    Installed: {new Date(infra.installed_date).toLocaleDateString()}
                  </p>
                )}
                {infra.notes && (
                  <p className="text-xs mt-1 text-gray-500">{infra.notes}</p>
                )}
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>

      {/* Modern Floating Search */}
      <div className="absolute top-24 left-0 right-0 px-6 z-[999] pointer-events-none mobile-px-3">
        <div className="max-w-2xl mx-auto space-y-4 pointer-events-auto">
          {/* Search Bar */}
          <div className="bg-white shadow-xl rounded-2xl border border-gray-200 mobile-rounded">
            <div className="flex items-center px-5 py-4 gap-2 mobile-px-3 mobile-py-2 mobile-gap-2">
              <span className="material-symbols-outlined text-gray-400 flex-shrink-0">search</span>
              <input
                className="pro-search bg-transparent border-none focus:ring-0 flex-1 text-gray-800 placeholder-gray-400 font-medium outline-none min-w-0"
                placeholder="Search any place globally…"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
              />
              <button
                onClick={handleSearch}
                disabled={isSearching}
                className="px-4 py-2 bg-gradient-to-r from-cyan-600 to-teal-600 text-white rounded-xl font-bold text-sm hover:from-cyan-700 hover:to-teal-700 transition-all disabled:opacity-50 flex-shrink-0"
                aria-label="Search"
              >
                {isSearching ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : (
                  'Search'
                )}
              </button>
            </div>
            
            {/* Search Results Dropdown */}
            {searchResults.length > 0 && (
              <div className="search-results-dropdown border-t border-gray-200 max-h-64 overflow-y-auto">
                {searchResults.map((result, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleSelectSearchResult(result)}
                    className="w-full text-left px-5 py-3 hover:bg-cyan-50 transition-colors border-b border-gray-100 last:border-b-0 mobile-px-3 mobile-py-2"
                  >
                    <div className="flex items-start gap-3 mobile-gap-2">
                      <span className="material-symbols-outlined text-cyan-600 mt-0.5 flex-shrink-0">location_on</span>
                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-gray-900 text-sm mobile-text-xs truncate">{result.display_name.split(',')[0]}</p>
                        <p className="text-xs text-gray-500 mt-0.5 truncate mobile-text-wrap">{result.display_name}</p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Quick Controls: Focus Bengaluru, Metro Layer, Women Safety Mode, Offline Sync */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {MAP_CITY_PRESETS.slice(0, 3).map((preset) => (
              <button
                key={preset.id}
                onClick={() => applyCityPreset(preset)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold shadow-md transition-all border ${
                  activePresetId === preset.id
                    ? 'bg-teal-600 text-white border-teal-700'
                    : 'bg-white/95 text-gray-700 border-gray-200 hover:bg-teal-50'
                }`}
              >
                {preset.label}
              </button>
            ))}

            <button
              onClick={() => setShowMetroLayer((prev) => !prev)}
              className={`px-3 py-1.5 rounded-full text-xs font-bold shadow-md transition-all border ${
                showMetroLayer
                  ? 'bg-purple-600 text-white border-purple-700'
                  : 'bg-white/95 text-gray-700 border-gray-200 hover:bg-purple-50'
              }`}
            >
              🚇 Metro {showMetroLayer ? 'ON' : 'OFF'}
            </button>

            <button
              onClick={() => {
                const next = !womenSafetyMode;
                setWomenSafetyMode(next);
                if (next && activePresetId !== 'bengaluru') {
                  const blr = MAP_CITY_PRESETS.find((p) => p.id === 'bengaluru');
                  if (blr) applyCityPreset(blr);
                }
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-bold shadow-md transition-all border ${
                womenSafetyMode
                  ? 'bg-gradient-to-r from-fuchsia-600 to-purple-700 text-white border-fuchsia-500 ring-2 ring-fuchsia-300'
                  : 'bg-white/95 text-fuchsia-700 border-fuchsia-200 hover:bg-fuchsia-50'
              }`}
            >
              🌙 Women Safety {womenSafetyMode ? 'ON' : 'OFF'}
            </button>

            {(!isOnline || offlineQueueCount > 0) && (
              <button
                onClick={handleSyncOfflineQueue}
                className="px-3 py-1.5 rounded-full text-xs font-bold shadow-md bg-amber-500 text-white border border-amber-600 hover:bg-amber-600"
              >
                {isOnline ? `🔄 Sync ${offlineQueueCount} Offline` : `📶 Offline (${offlineQueueCount} queued)`}
              </button>
            )}
          </div>

          {/* After-Dark Women Safety Alert Strip */}
          {womenSafetyMode && (
            <div className="bg-gradient-to-r from-slate-900 via-purple-950 to-fuchsia-950 text-white rounded-2xl p-3.5 shadow-xl border border-fuchsia-500/40 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs space-y-0.5">
                <p className="font-extrabold text-fuchsia-300 flex items-center gap-1.5">
                  🌙 Woman Commuting After Dark — Active Protection
                </p>
                <p className="text-gray-200">
                  ⚠️ <strong>{nearbyDarkZonesCount}</strong> dark/broken-light zones nearby · Nearest Metro Safe Zone:{' '}
                  <strong>{nearestMetroForBanner?.name}</strong> ({nearestMetroForBanner?.distanceKm.toFixed(1)} km)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => navigate('/safe-route?womenSafety=1')}
                  className="px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold shadow transition"
                >
                  🛡️ Guardian Path
                </button>
                <button
                  onClick={() => setShowSOSModal(true)}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold shadow transition"
                >
                  🚨 SOS Help
                </button>
              </div>
            </div>
          )}
          
          {/* Coordinate Picker Info */}
          {showCoordinatePicker && pickedCoordinates && (
            <div className="coordinate-info-banner bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow-xl rounded-2xl p-4 mobile-rounded mobile-compact">
              <div className="flex items-start gap-3 mobile-gap-2">
                <span className="material-symbols-outlined text-2xl flex-shrink-0">location_on</span>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm mb-1">Selected Location</p>
                  <p className="text-xs opacity-90 mb-1 truncate">
                    📍 {pickedCoordinates[0].toFixed(6)}, {pickedCoordinates[1].toFixed(6)}
                  </p>
                  {pickedPlaceName && (
                    <p className="text-xs opacity-90 mobile-text-wrap">
                      📌 {pickedPlaceName}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modern Floating Action Buttons */}
      <div className="floating-action-buttons absolute bottom-60 right-4 flex flex-col gap-2.5 z-[999]">
        {isTrackingLocation ? (
          <button
            onClick={stopLocationTracking}
            className="w-14 h-14 rounded-2xl bg-gradient-to-br from-red-500 to-red-600 shadow-xl flex items-center justify-center text-white hover:scale-105 transition-transform duration-200 hover:shadow-2xl animate-pulse"
            aria-label="Stop Location Tracking"
          >
            <span className="material-symbols-outlined text-2xl" style={{ fontVariationSettings: "'FILL' 1" }}>
              gps_off
            </span>
          </button>
        ) : (
          <button
            onClick={startLocationTracking}
            className="w-14 h-14 rounded-2xl bg-gradient-to-br from-green-500 to-green-600 shadow-xl flex items-center justify-center text-white hover:scale-105 transition-transform duration-200 hover:shadow-2xl"
            aria-label="Start Location Tracking"
          >
            <span className="material-symbols-outlined text-2xl" style={{ fontVariationSettings: "'FILL' 1" }}>
              gps_fixed
            </span>
          </button>
        )}
        {/* Viosa AI Assistant Button - Floating on Map */}
        <button
          onClick={() => setShowChatbot(true)}
          className="w-14 h-14 rounded-2xl bg-gradient-to-br from-purple-500 to-pink-500 shadow-xl flex items-center justify-center text-white hover:scale-105 transition-transform duration-200 hover:shadow-2xl relative group"
          title="Viosa AI Assistant"
          aria-label="Viosa AI Assistant"
        >
          <span className="text-2xl">🤖</span>
          <span className="absolute -top-1 -right-1 w-3 h-3 bg-green-400 rounded-full border-2 border-white animate-pulse"></span>
        </button>
        <button
          onClick={getUserLocation}
          className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-600 shadow-xl flex items-center justify-center text-white hover:scale-105 transition-transform duration-200 hover:shadow-2xl"
          aria-label="Get My Location"
        >
          <span className="material-symbols-outlined text-2xl" style={{ fontVariationSettings: "'FILL' 1" }}>
            my_location
          </span>
        </button>
      </div>

      {/* Real-time Direction Display */}
      {isTrackingLocation && currentDirection && (
        <div className="direction-display absolute top-32 left-1/2 transform -translate-x-1/2 z-[999] pointer-events-auto">
          <div className="bg-gradient-to-r from-blue-600 to-blue-700 text-white px-6 py-4 rounded-2xl shadow-2xl border-2 border-white animate-slide-down mobile-compact mobile-rounded">
            <div className="flex items-center gap-3 mobile-gap-2">
              <span className="material-symbols-outlined text-3xl animate-pulse flex-shrink-0">navigation</span>
              <div className="min-w-0">
                <p className="text-xs font-bold opacity-80 uppercase">Next Direction</p>
                <p className="text-lg font-bold mobile-text-sm mobile-text-wrap">{currentDirection}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modern Legend */}
      <div className="map-legend absolute bottom-28 left-6 z-[999]">
        <div className="bg-white shadow-xl p-5 rounded-2xl border border-gray-200 max-w-[240px] mobile-rounded mobile-compact">
          <h3 className="font-bold text-xs text-gray-500 mb-3 uppercase tracking-wider">
            Map Legend
          </h3>
          <div className="space-y-2.5">
            <div className="flex items-center gap-3 mobile-gap-2">
              <div className="w-4 h-4 rounded-full bg-green-500 shadow-sm flex-shrink-0"></div>
              <span className="text-sm text-gray-700 font-medium mobile-text-xs">Safe / Resolved</span>
            </div>
            <div className="flex items-center gap-3 mobile-gap-2">
              <div className="w-4 h-4 rounded-full bg-orange-400 shadow-sm flex-shrink-0"></div>
              <span className="text-sm text-gray-700 font-medium mobile-text-xs">Moderate Risk</span>
            </div>
            <div className="flex items-center gap-3 mobile-gap-2">
              <div className="w-4 h-4 rounded-full bg-red-500 shadow-sm flex-shrink-0"></div>
              <span className="text-sm text-gray-700 font-medium mobile-text-xs">High Risk</span>
            </div>
            <div className="flex items-center gap-3 mobile-gap-2">
              <div className="w-4 h-4 rounded-full bg-blue-500 shadow-sm flex-shrink-0"></div>
              <span className="text-sm text-gray-700 font-medium mobile-text-xs">👮 Police Booth</span>
            </div>
            <div className="flex items-center gap-3 mobile-gap-2">
              <div className="w-4 h-4 rounded-full bg-pink-500 shadow-sm flex-shrink-0"></div>
              <span className="text-sm text-gray-700 font-medium mobile-text-xs">🏥 Hospital</span>
            </div>
            {showMetroLayer && (
              <div className="flex items-center gap-3 mobile-gap-2 pt-1 border-t border-gray-100">
                <div className="w-4 h-1.5 rounded bg-purple-600 shadow-sm flex-shrink-0"></div>
                <span className="text-xs text-gray-700 font-semibold">🚇 Namma Metro</span>
              </div>
            )}
            {womenSafetyMode && (
              <div className="flex items-center gap-3 mobile-gap-2">
                <div className="w-4 h-4 rounded-full border-2 border-dashed border-red-600 bg-red-200 flex-shrink-0"></div>
                <span className="text-xs text-fuchsia-800 font-semibold">🌙 Dark / Unlit Zone</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modern Notifications Panel */}
      {showNotifications && (
        <div className="notifications-panel absolute top-20 right-6 w-96 max-h-[500px] bg-white rounded-2xl shadow-2xl z-[1001] overflow-hidden border border-gray-200 mobile-rounded">
          <div className="p-5 bg-gradient-to-r from-cyan-500 to-blue-600 text-white mobile-compact">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold mobile-text-sm">Notifications</h2>
              <button
                onClick={() => setShowNotifications(false)}
                className="p-1 hover:bg-white/20 rounded-lg transition-colors"
                aria-label="Close Notifications"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>
          </div>
          <div className="overflow-y-auto max-h-[400px] p-4 space-y-3 mobile-compact">
            {notifications.length === 0 ? (
              <p className="text-center text-gray-500 py-8 mobile-text-sm">No new notifications</p>
            ) : (
              notifications.map((notif) => (
                <div
                  key={notif.notification_id}
                  className="p-4 bg-gray-50 rounded-xl border border-gray-200 hover:border-blue-300 transition-colors mobile-compact mobile-rounded"
                >
                  <p className="text-sm text-gray-800 font-medium mobile-text-xs mobile-text-wrap">{notif.message}</p>
                  <p className="text-xs text-gray-500 mt-2">
                    {new Date(notif.sent_at).toLocaleString()}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Navigation Engine Component */}
      <NavigationEngine
        isOpen={showNavigationEngine}
        onClose={() => setShowNavigationEngine(false)}
        userLocation={userLocation}
        onRouteConfirm={handleRouteConfirm}
      />

      {/* Modern Bottom Navigation */}
      <nav className="bottom-nav absolute bottom-0 left-0 right-0 z-[1000] bg-white shadow-2xl rounded-t-3xl border-t border-gray-200">
        <div className="flex justify-around items-center px-4 py-4 mobile-px-3 mobile-py-2">
          <button
            onClick={() => navigate('/map')}
            className="flex flex-col items-center bg-blue-50 text-blue-600 rounded-2xl px-4 py-2 transition-all mobile-rounded"
            aria-label="Map"
          >
            <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>map</span>
            <span className="text-xs font-bold mt-1">Map</span>
          </button>
          <button
            onClick={() => navigate('/report')}
            className="flex flex-col items-center text-gray-500 px-4 py-2 hover:bg-gradient-to-r hover:from-red-50 hover:to-orange-50 rounded-2xl transition-all group mobile-rounded"
            aria-label="Report"
          >
            <span className="material-symbols-outlined text-red-600 group-hover:scale-110 transition-transform">add_circle</span>
            <span className="text-xs font-bold mt-1 text-red-600">Report</span>
          </button>
          <button
            onClick={() => navigate('/alerts')}
            className="flex flex-col items-center text-gray-500 px-4 py-2 hover:bg-gray-50 rounded-2xl transition-all mobile-rounded"
            aria-label="Alerts"
          >
            <span className="material-symbols-outlined">notifications</span>
            <span className="text-xs font-bold mt-1">Alerts</span>
          </button>
          <button
            onClick={() => navigate('/stats')}
            className="flex flex-col items-center text-gray-500 px-4 py-2 hover:bg-gray-50 rounded-2xl transition-all mobile-rounded"
            aria-label="Stats"
          >
            <span className="material-symbols-outlined">analytics</span>
            <span className="text-xs font-bold mt-1">Stats</span>
          </button>
          <button
            onClick={() => navigate('/profile')}
            className="flex flex-col items-center text-gray-500 px-4 py-2 hover:bg-gray-50 rounded-2xl transition-all mobile-rounded"
            aria-label="Profile"
          >
            <span className="material-symbols-outlined">person</span>
            <span className="text-xs font-bold mt-1">Profile</span>
          </button>
        </div>
      </nav>

      {/* Viosa Chatbot Component */}
      <ViosaChatbot
        isOpen={showChatbot}
        onClose={() => setShowChatbot(false)}
        userLocation={userLocation || undefined}
        nearbyReports={getNearbyReports()}
        onRouteSelect={handleRouteSelection}
      />

      {/* Coordinate Picker Panel */}
      {showCoordinatePicker && (
        <div className="coordinate-picker-panel absolute top-32 left-6 z-[999] pointer-events-auto">
          <div className="bg-white shadow-xl p-5 rounded-2xl border border-gray-200 w-80 mobile-rounded mobile-compact">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-sm text-gray-700 flex items-center gap-2 mobile-text-xs">
                <span className="material-symbols-outlined text-purple-600 flex-shrink-0">pin_drop</span>
                <span className="mobile-text-wrap">Pick Coordinates</span>
              </h3>
              <button
                onClick={() => {
                  setShowCoordinatePicker(false);
                  setPickedCoordinates(null);
                }}
                className="p-1 hover:bg-red-50 rounded-lg transition-colors flex-shrink-0"
                aria-label="Close"
              >
                <span className="material-symbols-outlined text-red-600 text-sm">close</span>
              </button>
            </div>
            
            <p className="text-xs text-gray-600 mb-4 bg-purple-50 p-3 rounded-xl border border-purple-200 mobile-text-wrap">
              📍 Click anywhere on the map to get coordinates
            </p>
            
            {pickedCoordinates ? (
              <div className="space-y-3">
                <div className="bg-gradient-to-br from-purple-50 to-pink-50 p-4 rounded-xl border border-purple-200 mobile-compact mobile-rounded">
                  <p className="text-xs text-gray-600 mb-1">Latitude</p>
                  <p className="font-bold text-lg text-gray-900 mobile-text-sm mobile-text-wrap">{pickedCoordinates[0].toFixed(6)}</p>
                  <p className="text-xs text-gray-600 mt-2 mb-1">Longitude</p>
                  <p className="font-bold text-lg text-gray-900 mobile-text-sm mobile-text-wrap">{pickedCoordinates[1].toFixed(6)}</p>
                </div>
                
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(`${pickedCoordinates[0].toFixed(6)}, ${pickedCoordinates[1].toFixed(6)}`);
                    alert('Coordinates copied to clipboard!');
                  }}
                  className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-purple-500 to-pink-500 text-white text-sm font-bold hover:shadow-lg transition-all flex items-center justify-center gap-2 mobile-rounded"
                  aria-label="Copy Coordinates"
                >
                  <span className="material-symbols-outlined text-sm">content_copy</span>
                  Copy Coordinates
                </button>
              </div>
            ) : (
              <div className="text-center py-8">
                <span className="material-symbols-outlined text-gray-300 text-6xl mb-2">location_searching</span>
                <p className="text-sm text-gray-500 mobile-text-xs">Waiting for map click...</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Safe Route & SOS floating buttons */}
      <div className="absolute bottom-24 right-4 z-[998] pointer-events-auto flex flex-col gap-2.5 items-end">
        <button
          onClick={() => setShowSOSModal(true)}
          className="flex items-center gap-1.5 bg-gradient-to-br from-red-600 to-rose-700 text-white px-4 py-2.5 rounded-2xl shadow-2xl hover:scale-105 transition-transform border-2 border-white font-black text-xs animate-pulse"
          title="Emergency SOS & Live GPS Share"
        >
          <span className="text-base">🚨</span>
          <span>SOS / Help</span>
        </button>
        <button
          onClick={() => navigate(womenSafetyMode ? '/safe-route?womenSafety=1' : '/safe-route')}
          className="flex flex-col items-center gap-1 bg-gradient-to-br from-green-500 to-teal-600 text-white px-4 py-3 rounded-2xl shadow-2xl hover:scale-105 transition-transform border border-green-400"
          title="Safe Route Planner"
        >
          <span className="text-xl">🛡️</span>
          <span className="text-xs font-bold">Safe Route</span>
        </button>
      </div>

      {/* Emergency SOS & Quick Help Modal */}
      <EmergencySOSModal
        isOpen={showSOSModal}
        onClose={() => setShowSOSModal(false)}
        userLocation={userLocation}
        infrastructure={infrastructure}
        onFlyToLocation={(lat, lng) => flyToLocation(lat, lng, 16)}
        onOpenSafeRoute={() => navigate('/safe-route?womenSafety=1')}
      />

      {/* Modern Route Info Panel - Shows active route details */}
      {activeRoute && routeStats && (
        <div className="route-info-panel absolute top-32 right-6 z-[999] pointer-events-auto">
          <div className="bg-white shadow-xl p-5 rounded-2xl border border-gray-200 w-80 mobile-rounded mobile-compact">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-sm text-gray-700 flex items-center gap-2 mobile-text-xs min-w-0">
                <span className="material-symbols-outlined flex-shrink-0" style={{ color: activeRoute.color }}>route</span>
                <span className="truncate">{activeRoute.name || 'Active Route'}</span>
              </h3>
              <button
                onClick={clearRoute}
                className="p-1 hover:bg-red-50 rounded-lg transition-colors flex-shrink-0"
                aria-label="Clear Route"
              >
                <span className="material-symbols-outlined text-red-600 text-sm">close</span>
              </button>
            </div>
            
            {/* Prominent Time Display */}
            <div className="bg-gradient-to-br from-blue-50 to-blue-100 p-4 rounded-xl mb-3 border-2 border-blue-200 mobile-compact mobile-rounded">
              <div className="flex items-center justify-between">
                <div className="min-w-0">
                  <p className="text-xs text-blue-600 font-bold uppercase mb-1">Estimated Time</p>
                  <p className="text-4xl font-bold text-blue-900 mobile-text-2xl">{routeStats.estimatedMinutes}</p>
                  <p className="text-sm text-blue-600 font-medium mobile-text-xs">minutes</p>
                </div>
                <span className="material-symbols-outlined text-blue-600 text-5xl mobile-text-4xl flex-shrink-0">schedule</span>
              </div>
            </div>

            <div className="bg-gradient-to-br from-gray-50 to-purple-50 p-4 rounded-xl space-y-2 border border-gray-200 mobile-compact mobile-rounded">
              <div className="flex justify-between text-xs mobile-text-wrap">
                <span className="text-gray-600 font-medium">Distance:</span>
                <span className="font-bold text-gray-900">{routeStats.distanceKm || routeStats.totalDistance} km</span>
              </div>
              <div className="flex justify-between text-xs mobile-text-wrap">
                <span className="text-gray-600 font-medium">Safety Score:</span>
                <span className={`font-bold ${
                  routeStats.avgSafetyScore >= 80 ? 'text-green-600' :
                  routeStats.avgSafetyScore >= 60 ? 'text-yellow-600' :
                  'text-red-600'
                }`}>
                  {routeStats.avgSafetyScore}/100
                </span>
              </div>
              <div className="pt-2 border-t border-gray-300">
                <span className="text-xs font-bold text-gray-800 mobile-text-wrap">{routeStats.safetyRating}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MapPage;
