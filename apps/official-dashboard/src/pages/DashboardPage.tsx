import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { convertCurrency, formatCurrency } from '../data/globalData';
import AllocationModal from '../components/AllocationModal';
import ContractorAssignModal from '../components/ContractorAssignModal';
import { MapContainer, TileLayer, Marker, Popup, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import { useAuthStore } from '../store/authStore';
import { useIssuesStore, Issue } from '../store/issuesStore';
import 'leaflet/dist/leaflet.css';
import io from 'socket.io-client';
import BengaluruMetroLayer from '../components/BengaluruMetroLayer';
import { MAP_CITY_PRESETS, MapCityPreset } from '@shared/bengaluruMetro';

// Custom marker icons with glowing effect
const createGlowingIcon = (icon: string, status: 'critical' | 'in_progress' | 'resolved') => {
  const glowColor = status === 'critical' ? '#ef4444' : status === 'in_progress' ? '#3b82f6' : '#10b981';
  const bgColor = status === 'critical' ? '#dc2626' : status === 'in_progress' ? '#2563eb' : '#059669';
  
  return L.divIcon({
    className: 'custom-marker',
    html: `
      <div style="position: relative;">
        <div style="
          position: absolute;
          width: 50px;
          height: 50px;
          background: ${glowColor};
          border-radius: 50%;
          opacity: 0.4;
          animation: pulse 2s infinite;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
        "></div>
        <div style="
          position: relative;
          background: ${bgColor};
          width: 36px;
          height: 36px;
          border-radius: 50%;
          border: 3px solid white;
          box-shadow: 0 4px 16px rgba(0,0,0,0.5), 0 0 20px ${glowColor};
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          font-size: 20px;
          z-index: 1;
        ">${icon}</div>
      </div>
      <style>
        @keyframes pulse {
          0%, 100% { transform: translate(-50%, -50%) scale(1); opacity: 0.4; }
          50% { transform: translate(-50%, -50%) scale(1.8); opacity: 0; }
        }
      </style>
    `,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
};

interface CitizenReport {
  report_id: number;
  category: string;
  severity: number;
  description: string;
  latitude: number;
  longitude: number;
  status: string;
  created_at: string;
  photo_url?: string;
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { logout } = useAuthStore();
  const { issues, updateIssueStatus, addIssue, upsertIssues, getStats } = useIssuesStore();
  const stats = getStats();
  
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [simulationMode, setSimulationMode] = useState<'install' | null>(null);
  const [installType, setInstallType] = useState<'streetlight' | 'police_booth' | 'hospital' | null>(null);
  const [clickedLocation, setClickedLocation] = useState<[number, number] | null>(null);
  const [citizenReports, setCitizenReports] = useState<CitizenReport[]>([]);
  const [infrastructure, setInfrastructure] = useState<any[]>([]);
  const [showMetroLayer, setShowMetroLayer] = useState(true);
  const [showInfraLayer, setShowInfraLayer] = useState(true);
  const [activePresetId, setActivePresetId] = useState<string>('global');
  const [loadingReports, setLoadingReports] = useState(true);
  void selectedIssue; void setSelectedIssue; void citizenReports; void loadingReports;
  
  // Search and location features
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchedLocation, setSearchedLocation] = useState<{lat: number, lon: number, name: string} | null>(null);
  const [showCoordinatePicker, setShowCoordinatePicker] = useState(false);
  const [pickedCoordinates, setPickedCoordinates] = useState<[number, number] | null>(null);
  const [pickedPlaceName, setPickedPlaceName] = useState<string>('');
  const mapRef = useRef<any>(null);

  // Allocation modal state
  const [allocModalOpen, setAllocModalOpen] = useState(false);
  const [allocDefaults, setAllocDefaults] = useState<{ amount: number; currency: string; title?: string; timeline?: string }>({ amount: 0, currency: 'USD', title: '', timeline: '' });
  const [pendingAction, setPendingAction] = useState<any>(null);

  // Real-time alerts and Notification Drawer state
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotificationDrawer, setShowNotificationDrawer] = useState(false);
  const [toastAlert, setToastAlert] = useState<{
    show: boolean;
    reportId: number;
    category: string;
    description: string;
    severity: number;
    latitude: number;
    longitude: number;
  } | null>(null);

  const fetchNotifications = async () => {
    try {
      const response = await fetch('/api/notifications');
      const data = await response.json();
      if (data.success) {
        setNotifications(data.data);
      }
    } catch (error) {
      console.error('Error fetching notifications:', error);
    }
  };

  const markNotificationAsRead = async (notificationId: number) => {
    try {
      await fetch(`/api/notifications/${notificationId}/read`, {
        method: 'PUT'
      });
      setNotifications(prev => prev.map(n => 
        n.notification_id === notificationId ? { ...n, read_at: new Date().toISOString() } : n
      ));
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  const markAllNotificationsAsRead = async () => {
    try {
      const unread = notifications.filter(n => !n.read_at);
      await Promise.all(unread.map(n => 
        fetch(`/api/notifications/${n.notification_id}/read`, {
          method: 'PUT'
        })
      ));
      setNotifications(prev => prev.map(n => ({ ...n, read_at: new Date().toISOString() })));
    } catch (error) {
      console.error('Error marking all as read:', error);
    }
  };

  const deleteNotification = async (notificationId: number) => {
    try {
      await fetch(`/api/notifications/${notificationId}`, {
        method: 'DELETE'
      });
      setNotifications(prev => prev.filter(n => n.notification_id !== notificationId));
    } catch (error) {
      console.error('Error deleting notification:', error);
    }
  };

  const flyToReportLocation = (lat: number, lng: number) => {
    if (mapRef.current) {
      mapRef.current.flyTo([lat, lng], 16, {
        duration: 2.5,
        easeLinearity: 0.25
      });
    }
  };

  const fetchInfrastructure = async () => {
    try {
      const response = await fetch('/api/infrastructure');
      const data = await response.json();
      if (data.success && Array.isArray(data.data)) {
        setInfrastructure(data.data);
      }
    } catch (error) {
      console.error('Error fetching infrastructure:', error);
    }
  };

  const applyCityPreset = (preset: MapCityPreset) => {
    setActivePresetId(preset.id);
    if (mapRef.current) {
      mapRef.current.flyTo(preset.center, preset.zoom, { duration: 1.5 });
    }
  };

  // Fetch citizen reports from API and convert to issues
  useEffect(() => {
    fetchCitizenReports();
    fetchNotifications();
    fetchInfrastructure();
    
    // Connect to socket for live updates
    const socket = io('http://localhost:3000');
    
    socket.on('connect', () => {
      console.log('🔌 Official dashboard connected to socket server');
      
      const token = useAuthStore.getState().token;
      if (token) {
        socket.emit('authenticate', { token });
      }
    });

    socket.on('authenticated', () => {
      console.log('✅ Official WebSocket authenticated successfully');
      socket.emit('subscribe_updates', { role: 'official' });
    });

    socket.on('new-report', (data: any) => {
      console.log('🚨 Real-time report received:', data);
      
      // Play a beautiful, synthesized premium 2-tone notification chime using Web Audio API!
      try {
        const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
        const playTone = (freq: number, startTime: number, duration: number) => {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, startTime);
          
          gain.gain.setValueAtTime(0.15, startTime);
          gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration - 0.05);
          
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          
          osc.start(startTime);
          osc.stop(startTime + duration);
        };
        
        const now = audioCtx.currentTime;
        playTone(587.33, now, 0.35); // D5
        playTone(880.00, now + 0.15, 0.55); // A5
      } catch (audioErr) {
        console.warn('AudioContext failed to start:', audioErr);
      }

      // Show the Toast notification
      setToastAlert({
        show: true,
        reportId: data.report_id,
        category: data.category,
        description: data.description,
        severity: data.severity,
        latitude: data.latitude,
        longitude: data.longitude
      });

      // Automatically clear toast after 8 seconds
      setTimeout(() => {
        setToastAlert(prev => prev?.reportId === data.report_id ? null : prev);
      }, 8000);

      // Refresh maps and count immediately
      fetchCitizenReports();
      fetchNotifications();
    });

    socket.on('new-notification', (data: any) => {
      console.log('🔔 Real-time notification received:', data);
      fetchNotifications();
    });

    socket.on('report-status-changed', () => {
      fetchCitizenReports();
      fetchNotifications();
    });

    socket.on('report-resolved', () => {
      fetchCitizenReports();
      fetchNotifications();
    });

    socket.on('infrastructure-added', () => {
      fetchInfrastructure();
    });

    // Refresh every 30 seconds as fallback
    const interval = setInterval(() => {
      fetchCitizenReports();
      fetchNotifications();
      fetchInfrastructure();
    }, 30000);

    return () => {
      socket.disconnect();
      clearInterval(interval);
    };
  }, []);

  const fetchCitizenReports = async () => {
    try {
      const response = await fetch('/api/reports/all');
      const data = await response.json();
      if (data.success && data.data && data.data.reports) {
        const reports = data.data.reports;
        setCitizenReports(reports);

        const mappedIssues: Issue[] = reports.map((report: any) => {
          const issueId = report.report_id + 10000;
          let issueType: 'pothole' | 'streetlight' | 'police_booth' | 'hospital' = 'pothole';
          const category = (report.category || '').toLowerCase();

          if (category.includes('pothole') || category.includes('road crack') || category.includes('road damage')) {
            issueType = 'pothole';
          } else if (category.includes('streetlight') || category.includes('light') || category.includes('dark')) {
            issueType = 'streetlight';
          } else if (category.includes('police')) {
            issueType = 'police_booth';
          } else if (category.includes('hospital')) {
            issueType = 'hospital';
          }

          let issueStatus: 'critical' | 'in_progress' | 'resolved' = 'critical';
          const status = (report.status || '').toLowerCase();

          if (status.includes('resolved') || status === 'resolved') {
            issueStatus = 'resolved';
          } else if (status.includes('progress') || status === 'in progress') {
            issueStatus = 'in_progress';
          } else {
            issueStatus = 'critical';
          }

          const reportDate = new Date(report.created_at);
          const diffMs = Date.now() - reportDate.getTime();
          const diffMins = Math.max(0, Math.floor(diffMs / 60000));
          const diffHours = Math.floor(diffMs / 3600000);
          const diffDays = Math.floor(diffMs / 86400000);

          let timeAgo = 'Just now';
          if (diffMins < 1) {
            timeAgo = 'Just now';
          } else if (diffMins < 60) {
            timeAgo = `${diffMins} minute${diffMins !== 1 ? 's' : ''} ago`;
          } else if (diffHours < 24) {
            timeAgo = `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
          } else {
            timeAgo = `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
          }

          return {
            id: issueId,
            type: issueType,
            latitude: Number(report.latitude),
            longitude: Number(report.longitude),
            status: issueStatus,
            description: `${report.category}: ${report.description}`,
            reportedAt: timeAgo,
            severity: report.severity,
            roadType: report.road_type || 'MDR',
            contractorName: report.contractor_name || undefined,
          };
        });

        upsertIssues(mappedIssues);
      }
    } catch (error) {
      console.error('Error fetching citizen reports:', error);
    } finally {
      setLoadingReports(false);
    }
  };

  // Default center (world view)
  const mapCenter: [number, number] = [20, 0]; // World center
  const mapZoom = 2; // Zoomed out for global view

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const handleStatusChange = async (issueId: string | number, newStatus: 'in_progress' | 'resolved') => {
    const numericId = typeof issueId === 'number' ? issueId : Number(issueId);
    const issue = issues.find(i => i.id === issueId || i.id === numericId);
    if (!issue) return;

    // prepare simulated amount and open modal for allocation + optional timeline
    const est = (issue as any).estimatedCost || 0;
    const cur = (issue as any).currency || 'USD';
    const simulatedUSD = Math.round(convertCurrency(est || 1000, cur, 'USD'));
    setAllocDefaults({ amount: simulatedUSD, currency: 'USD', title: `${issue.description || issue.type} — ${issue.city || issue.country || ''}`, timeline: newStatus === 'in_progress' ? '48 hours' : '' });
    setPendingAction({ type: 'status', issueId, newStatus });
    setAllocModalOpen(true);
  };

  // Called after user allocates via modal
  const handleAllocation = async (payload: { amount: number; currency: string; note?: string; city?: string; country?: string; issueId?: string | number | null }) => {
    const token = useAuthStore.getState().token;
    try {
      // persist locally
      const key = 'wg_budget_allocations';
      const raw = localStorage.getItem(key);
      const arr = raw ? JSON.parse(raw) : [];
      arr.unshift({ allocation_id: `local-${Date.now()}`, issueId: pendingAction?.issueId || payload.issueId || null, issueTitle: allocDefaults.title || payload.note || '', city: payload.city || '', country: payload.country || '', amount: payload.amount, currency: payload.currency || 'USD', createdAt: new Date().toISOString() });
      localStorage.setItem(key, JSON.stringify(arr));

      // POST to backend (auth if available)
      try {
        await fetch('/api/budget/allocate', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ issueId: pendingAction?.issueId || null, issueTitle: allocDefaults.title, city: payload.city, country: payload.country, amount: payload.amount, currency: payload.currency }) });
        
        // Also patch the report so it appears in the Budgets tab properly
        const issueIdToPatch = pendingAction?.issueId || payload.issueId;
        if (issueIdToPatch) {
          const reportId = typeof issueIdToPatch === 'number' && issueIdToPatch > 10000 ? issueIdToPatch - 10000 : issueIdToPatch;
          await fetch(`http://localhost:3000/api/reports/${reportId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: JSON.stringify({ amount_sanctioned: payload.amount, status: 'In Progress' })
          });
        }
      } catch (e) {
        console.warn('Allocation POST failed', e);
      }

      // If pending action is status change, perform status update
      if (pendingAction?.type === 'status') {
        const { issueId, newStatus } = pendingAction;
        // update local state
        updateIssueStatus(issueId, newStatus);
        // call backend status update
        try {
          const statusText = newStatus === 'resolved' ? 'Resolved' : 'In Progress';
          const reportId = typeof issueId === 'number' && issueId > 10000 ? issueId - 10000 : issueId;
          await fetch(`http://localhost:3000/api/reports/${reportId}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: JSON.stringify({ status: statusText, fixTimeline: payload.note || allocDefaults.timeline || undefined })
          });
        } catch (e) {
          console.warn('Status update failed', e);
        }
      }

      // If pending action is install, proceed with original install flow
      if (pendingAction?.type === 'install') {
        try {
          const { installType, clickedLocation } = pendingAction;
          const response = await fetch('http://localhost:3000/api/infrastructure', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
            body: JSON.stringify({ type: installType, latitude: clickedLocation[0], longitude: clickedLocation[1], status: 'functional', notes: `Installed by official on ${new Date().toLocaleDateString()}` })
          });
          const data = await response.json();
          if (data.success) {
            const newIssue: Issue = {
              id: Date.now(),
              type: installType,
              latitude: clickedLocation[0],
              longitude: clickedLocation[1],
              status: 'resolved',
              description: `New ${installType === 'streetlight' ? 'streetlight' : 'police booth'} installed`,
              reportedAt: 'Just now',
              severity: 0
            };
            addIssue(newIssue);
            // Notify citizens
            await fetch('http://localhost:3000/api/notifications', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ user_id: 1, message: `New ${installType === 'streetlight' ? 'streetlight' : 'police booth'} installed in your area`, type: 'success' }) });
            alert('✅ Installation completed and allocation recorded.');
          } else {
            alert('❌ Failed to install infrastructure. Please try again.');
          }
        } catch (e) {
          console.error('Error installing infrastructure after allocation:', e);
          alert('❌ Error installing infrastructure.');
        }
      }

    } finally {
      setPendingAction(null);
      setAllocModalOpen(false);
    }
  };

  const confirmInstallation = async () => {
    if (clickedLocation && installType) {
      try {
        // Show simulated budget estimate for this installation
        try {
          const defaultEst = 15000; // fallback estimate
          const simulatedUSD = Math.round(convertCurrency(defaultEst, 'USD', 'USD'));
          const formattedSim = formatCurrency(simulatedUSD, 'USD');
          const userInput = window.prompt(`Simulated budget estimate for installation: ${formattedSim}\nEnter custom allocation in USD (leave blank to use simulated)`, String(simulatedUSD));
          if (userInput !== null) {
            const allocation = Number(userInput) || simulatedUSD;
            const payload = { issueId: `install-${Date.now()}`, issueTitle: installType, city: '', country: '', amount: allocation, currency: 'USD' };
            const key = 'wg_budget_allocations';
            const raw = localStorage.getItem(key);
            const arr = raw ? JSON.parse(raw) : [];
            arr.unshift({ allocation_id: `local-${Date.now()}`, ...payload, createdAt: new Date().toISOString() });
            localStorage.setItem(key, JSON.stringify(arr));
            void fetch('/api/budget/allocate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).catch(e => console.warn('Allocation POST failed', e));
          }
        } catch (e) {
          console.warn('Simulated budget preview failed', e);
        }
        // Save infrastructure to database
        const response = await fetch('http://localhost:3000/api/infrastructure', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: installType,
            latitude: clickedLocation[0],
            longitude: clickedLocation[1],
            status: 'functional',
            notes: `Installed by official on ${new Date().toLocaleDateString()}`
          })
        });

        const data = await response.json();

        if (data.success) {
          // Add to local state for immediate display
          const newIssue: Issue = {
            id: Date.now(),
            type: installType,
            latitude: clickedLocation[0],
            longitude: clickedLocation[1],
            status: 'resolved',
            description: `New ${installType === 'streetlight' ? 'streetlight' : installType === 'police_booth' ? 'police booth' : 'hospital'} installed`,
            reportedAt: 'Just now',
            severity: 0
          };
          addIssue(newIssue);
          
          // Send notification to citizens
          await fetch('http://localhost:3000/api/notifications', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              user_id: 1,
              message: `New ${installType === 'streetlight' ? 'streetlight' : installType === 'police_booth' ? 'police booth' : 'hospital'} installed in your area`,
              type: 'success'
            })
          });

          alert(`✅ ${installType === 'streetlight' ? 'Streetlight' : installType === 'police_booth' ? 'Police Booth' : 'Hospital'} installed successfully!`);
        } else {
          alert('❌ Failed to install infrastructure. Please try again.');
        }
      } catch (error) {
        console.error('Error installing infrastructure:', error);
        alert('❌ Error installing infrastructure. Please try again.');
      }
      
      setSimulationMode(null);
      setInstallType(null);
      setClickedLocation(null);
    }
  };

  const handleInstallNew = (type: 'streetlight' | 'police_booth' | 'hospital') => {
    setSimulationMode('install');
    setInstallType(type);
    setClickedLocation(null);
  };

  const cancelInstallation = () => {
    setSimulationMode(null);
    setInstallType(null);
    setClickedLocation(null);
  };

  // Handle search result selection
  const handleSelectSearchResult = (result: any) => {
    const lat = parseFloat(result.lat);
    const lon = parseFloat(result.lon);
    
    // Fly to location
    if (mapRef.current) {
      mapRef.current.flyTo([lat, lon], 15, {
        duration: 2
      });
    }
    
    setSearchedLocation({ lat, lon, name: result.display_name });
    setSearchResults([]);
    setSearchQuery('');
  };

  // Global search handler - search anywhere in the world
  const handleGlobalSearch = async () => {
    if (!searchQuery.trim()) return;
    
    setIsSearching(true);
    try {
      // Search globally without country restrictions
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}&limit=10&addressdetails=1`
      );
      const data = await response.json();
      setSearchResults(data);
    } catch (error) {
      console.error('Global search error:', error);
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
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

  // Toggle coordinate picker mode
  const toggleCoordinatePicker = () => {
    setShowCoordinatePicker(!showCoordinatePicker);
    setPickedCoordinates(null);
    setPickedPlaceName('');
  };

  // Map reference component
  const MapRefSetter = () => {
    const map = useMap();
    useEffect(() => {
      mapRef.current = map;
    }, [map]);
    return null;
  };

  const MapClickHandler = () => {
    useMapEvents({
      click: (e: any) => {
        if (simulationMode === 'install') {
          setClickedLocation([e.latlng.lat, e.latlng.lng]);
        } else if (showCoordinatePicker) {
          const coords: [number, number] = [e.latlng.lat, e.latlng.lng];
          setPickedCoordinates(coords);
          reverseGeocode(coords[0], coords[1]);
        }
      },
    });
    return null;
  };

  const getIconForType = (type: string) => {
    switch (type) {
      case 'pothole':
      case 'Pothole':
      case 'Road Crack':
        return '⚠️';
      case 'streetlight':
      case 'Streetlight':
        return '💡';
      case 'police_booth':
      case 'Police Booth':
        return '🚔';
      case 'hospital':
      case 'Hospital':
        return '🏥';
      default:
        return '📍';
    }
  };

  const activeIssuesCount = stats.critical + stats.inProgress;
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assigningIssue, setAssigningIssue] = useState<string | number | null>(null);

  return (
    <div className="min-h-screen bg-[#f8f9fa] flex overflow-hidden">
      {allocModalOpen && (
        <AllocationModal
          open={allocModalOpen}
          defaultAmount={allocDefaults.amount}
          currency={allocDefaults.currency}
          defaultTitle={allocDefaults.title}
          timelineDefault={allocDefaults.timeline}
          showTimeline={Boolean(allocDefaults.timeline)}
          onClose={() => { setAllocModalOpen(false); setPendingAction(null); }}
          onAllocate={handleAllocation}
        />
      )}
      {assignModalOpen && (
        <ContractorAssignModal
          open={assignModalOpen}
          issueId={assigningIssue}
          onClose={() => { setAssignModalOpen(false); setAssigningIssue(null); }}
          onAssigned={(c) => { alert(`Assigned to ${c?.company_name || c?.contractor_name}`); }}
        />
      )}
      {/* Sidebar */}
      <aside className="hidden md:flex flex-col py-6 h-screen w-64 bg-white border-r border-gray-200 fixed left-0 top-0 z-50">
        <div className="px-6 mb-8">
          <div className="flex items-center gap-2 mb-6">
            <img 
              src="/WinGuard_Logo.png" 
              alt="WinGuard Logo" 
              className="h-10 w-auto"
            />
          </div>
          <div className="mt-6 p-3 rounded-xl bg-gray-50 border border-gray-200 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-cyan-500 to-teal-600 text-white flex items-center justify-center font-bold text-sm">
              A
            </div>
            <div>
              <p className="font-bold text-sm">Admin</p>
              <p className="text-xs text-gray-600">Safety Officer</p>
            </div>
          </div>
        </div>
        
        <nav className="flex-1 px-3 space-y-1">
          <button className="flex items-center gap-3 px-4 py-3 rounded-lg text-teal-600 font-bold bg-teal-50 border-l-4 border-teal-600 w-full text-left">
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z"/>
            </svg>
            <span className="text-sm">Dashboard</span>
          </button>
          <button 
            onClick={() => navigate('/stats')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM9 17H7v-7h2v7zm4 0h-2V7h2v10zm4 0h-2v-4h2v4z"/>
            </svg>
            <span className="text-sm font-medium">Statistics</span>
          </button>
          <button 
            onClick={() => navigate('/reports')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M19 3h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm2 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/>
            </svg>
            <span className="text-sm font-medium">Reports</span>
          </button>
          <button 
            onClick={() => navigate('/issues')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>
            </svg>
            <span className="text-sm font-medium">Issues</span>
          </button>
          <button 
            onClick={() => navigate('/simulations')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 2L2 7v10c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V7l-10-5z"/>
            </svg>
            <span className="text-sm font-medium">Simulations</span>
          </button>
          <button 
            onClick={() => navigate('/analytics')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM9 17H7v-7h2v7zm4 0h-2V7h2v10zm4 0h-2v-4h2v4z"/>
            </svg>
            <span className="text-sm font-medium">📊 Analytics</span>
          </button>
          <button 
            onClick={() => navigate('/budget')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z"/>
            </svg>
            <span className="text-sm font-medium">💰 Budget</span>
          </button>
          <button 
            onClick={() => navigate('/contractors')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/>
            </svg>
            <span className="text-sm font-medium">🏗️ Contractors</span>
          </button>
          <button 
            onClick={() => navigate('/maintenance')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z"/>
            </svg>
            <span className="text-sm font-medium">🔧 Maintenance</span>
          </button>
          <button 
            onClick={() => navigate('/engineers')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>
            </svg>
            <span className="text-sm font-medium">👷 Engineers</span>
          </button>
          <button 
            onClick={() => navigate('/road-info')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M1.5 4v1.5h21V4H1.5zm0 7.5h3V18h-3v-6.5zm18 0h3V18h-3v-6.5zm-9 0h3V18h-3v-6.5zm-4.5 0h3V18h-3v-6.5zm9 0h3V18h-3v-6.5zM1.5 20v1.5h21V20H1.5z"/>
            </svg>
            <span className="text-sm font-medium">🛣️ Road Info</span>
          </button>
          <button 
            onClick={handleLogout}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z"/>
            </svg>
            <span className="text-sm font-medium">Logout</span>
          </button>
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 md:ml-64 min-h-screen pb-8">
        {/* TopAppBar */}
        <header className="bg-white border-b border-gray-200 sticky top-0 z-40">
          <div className="px-6 py-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <svg className="md:hidden w-6 h-6 text-teal-600" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/>
                </svg>
                <h1 className="text-xl font-bold text-gray-900">Command Center</h1>
              </div>
              <div className="flex items-center gap-4">
                <div className="hidden md:flex items-center gap-2 bg-teal-50 px-3 py-1.5 rounded-full border border-teal-200">
                  <span className="w-2 h-2 rounded-full bg-teal-600 animate-pulse"></span>
                  <span className="text-xs font-bold text-teal-700">Live System Monitoring</span>
                </div>
                <div className="relative">
                  <button 
                    onClick={() => setShowNotificationDrawer(!showNotificationDrawer)}
                    className="relative focus:outline-none focus:ring-2 focus:ring-teal-500 rounded-full p-1.5 transition-colors hover:bg-gray-100 flex items-center justify-center"
                    aria-label="System Notifications"
                  >
                    <svg className="w-6 h-6 text-gray-600 cursor-pointer hover:text-teal-600 transition-colors" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2zm-2 1H8v-6c0-2.48 1.51-4.5 4-4.5s4 2.02 4 4.5v6z"/>
                    </svg>
                    {notifications.filter(n => !n.read_at).length > 0 && (
                      <span className="absolute -top-1 -right-1 bg-orange-600 text-white text-[10px] font-black rounded-full h-5 w-5 flex items-center justify-center border-2 border-white animate-pulse">
                        {notifications.filter(n => !n.read_at).length}
                      </span>
                    )}
                  </button>

                  {/* Dropdown Menu */}
                  {showNotificationDrawer && (
                    <div className="absolute right-0 mt-3 w-96 bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 overflow-hidden">
                      <div className="bg-gradient-to-r from-teal-600 to-cyan-600 p-4 text-white flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-lg">notifications_active</span>
                          <span className="font-bold text-sm">Live System Alerts</span>
                        </div>
                        {notifications.filter(n => !n.read_at).length > 0 && (
                          <button 
                            onClick={markAllNotificationsAsRead}
                            className="text-xs font-semibold hover:underline bg-white/20 px-2.5 py-1 rounded-md transition-colors"
                          >
                            Mark all read
                          </button>
                        )}
                      </div>

                      <div className="max-h-80 overflow-y-auto divide-y divide-gray-100">
                        {notifications.length === 0 ? (
                          <div className="p-8 text-center text-gray-500">
                            <span className="material-symbols-outlined text-3xl mb-2 text-teal-500" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
                            <p className="text-sm font-semibold">All systems green</p>
                            <p className="text-xs text-gray-400 mt-1">No new safety reports.</p>
                          </div>
                        ) : (
                          notifications.map((notif) => (
                            <div 
                              key={notif.notification_id} 
                              className={`p-4 flex gap-3 transition-colors hover:bg-teal-50/20 ${!notif.read_at ? 'bg-teal-50/5 font-medium' : ''}`}
                            >
                              <div className={`w-8 h-8 rounded-lg flex-shrink-0 flex items-center justify-center text-white text-xs ${
                                notif.type === 'success' ? 'bg-green-500' :
                                notif.type === 'warning' ? 'bg-orange-500' :
                                notif.type === 'danger' ? 'bg-red-500' : 'bg-blue-500'
                              }`}>
                                {notif.type === 'success' ? '✓' :
                                 notif.type === 'warning' ? '!' :
                                 notif.type === 'danger' ? '☠' : 'i'}
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-xs text-gray-700 leading-relaxed break-words">{notif.message}</p>
                                <div className="flex items-center justify-between mt-2.5">
                                  <span className="text-[10px] text-gray-400 font-bold">
                                    {new Date(notif.sent_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    {notif.report_id && (
                                      <button
                                        onClick={() => {
                                          const issueId = notif.report_id + 10000;
                                          const issue = issues.find(i => i.id === issueId);
                                          if (issue) {
                                            flyToReportLocation(issue.latitude, issue.longitude);
                                          } else {
                                            // Fallback if issues store doesn't have it yet, try refreshing first
                                            fetchCitizenReports().then(() => {
                                              const updatedIssue = useIssuesStore.getState().issues.find(i => i.id === issueId);
                                              if (updatedIssue) {
                                                flyToReportLocation(updatedIssue.latitude, updatedIssue.longitude);
                                              }
                                            });
                                          }
                                          markNotificationAsRead(notif.notification_id);
                                          setShowNotificationDrawer(false);
                                        }}
                                        className="text-[10px] font-bold text-teal-600 hover:text-teal-700 bg-teal-50 hover:bg-teal-100 px-2 py-0.5 rounded-full transition-colors"
                                      >
                                        Locate
                                      </button>
                                    )}
                                    {!notif.read_at && (
                                      <button 
                                        onClick={() => markNotificationAsRead(notif.notification_id)}
                                        className="text-[10px] font-bold text-gray-500 hover:text-gray-700 bg-gray-100 hover:bg-gray-200 px-2 py-0.5 rounded-full transition-colors"
                                      >
                                        Read
                                      </button>
                                    )}
                                    <button 
                                      onClick={() => deleteNotification(notif.notification_id)}
                                      className="text-gray-400 hover:text-red-500 transition-colors p-1"
                                      aria-label="Delete notification"
                                    >
                                      🗑️
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </header>

        <div className="px-6 py-8">
          {/* Dashboard Stats */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
            <div className="bg-white p-5 rounded-xl shadow-sm border border-gray-200">
              <p className="text-gray-600 text-xs uppercase tracking-wider font-bold">Total Issues</p>
              <div className="flex items-end justify-between mt-2">
                <h2 className="text-3xl font-bold text-teal-600">{stats.total}</h2>
                <span className="text-teal-600 font-bold text-sm">All</span>
              </div>
            </div>
            
            <div className="bg-white p-5 rounded-xl shadow-sm border-l-4 border-orange-600">
              <p className="text-gray-600 text-xs uppercase tracking-wider font-bold">Potholes</p>
              <div className="flex items-end justify-between mt-2">
                <h2 className="text-3xl font-bold text-gray-900">{stats.potholes}</h2>
                <svg className="w-8 h-8 text-orange-600" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>
                </svg>
              </div>
            </div>
            
            <div className="bg-white p-5 rounded-xl shadow-sm border-l-4 border-red-500">
              <p className="text-gray-600 text-xs uppercase tracking-wider font-bold">Critical</p>
              <div className="flex items-end justify-between mt-2">
                <h2 className="text-3xl font-bold text-gray-900">{stats.critical}</h2>
                <svg className="w-8 h-8 text-red-500" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
                </svg>
              </div>
            </div>
            
            <div className="bg-white p-5 rounded-xl shadow-sm border-l-4 border-teal-600">
              <p className="text-gray-600 text-xs uppercase tracking-wider font-bold">Streetlights</p>
              <div className="flex items-end justify-between mt-2">
                <h2 className="text-3xl font-bold text-gray-900">{stats.streetlights}</h2>
                <svg className="w-8 h-8 text-teal-600" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7z"/>
                </svg>
              </div>
            </div>
          </section>

          {/* Digital Twin Map */}
          <div className="bg-white rounded-xl overflow-hidden shadow-lg border border-gray-200">
            <div className="p-5 border-b border-gray-200">
              <div className="flex items-center justify-between flex-wrap gap-4 mb-4">
                <div>
                  <h3 className="text-xl font-semibold text-gray-900">Digital Twin Command Center</h3>
                  <p className="text-sm text-gray-500 mt-2 max-w-2xl">Real-time global road issue monitoring with live geo-aware alerts, contractor routing, and incident tracking across cities and countries.</p>
                </div>
                <div className="flex gap-2 flex-wrap">
                  {/* Installation Mode Buttons */}
                  <button 
                    onClick={() => handleInstallNew('streetlight')}
                    className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 border-2 transition-all ${
                      simulationMode === 'install' && installType === 'streetlight'
                        ? 'bg-teal-600 text-white border-teal-600 shadow-lg'
                        : 'bg-white text-teal-700 border-teal-300 hover:border-teal-600'
                    }`}
                  >
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7z"/>
                    </svg>
                    Install Streetlight
                  </button>
                  <button 
                    onClick={() => handleInstallNew('police_booth')}
                    className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 border-2 transition-all ${
                      simulationMode === 'install' && installType === 'police_booth'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-lg'
                        : 'bg-white text-blue-700 border-blue-300 hover:border-blue-600'
                    }`}
                  >
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/>
                    </svg>
                    Install Police Booth
                  </button>
                  <button 
                    onClick={() => handleInstallNew('hospital')}
                    className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 border-2 transition-all ${
                      simulationMode === 'install' && installType === 'hospital'
                        ? 'bg-pink-600 text-white border-pink-600 shadow-lg'
                        : 'bg-white text-pink-700 border-pink-300 hover:border-pink-600'
                    }`}
                  >
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M19 3H5c-1.1 0-1.99.9-1.99 2L3 19c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-1 11h-4v4h-4v-4H6v-4h4V6h4v4h4v4z"/>
                    </svg>
                    Install Hospital
                  </button>
                  <button 
                    onClick={toggleCoordinatePicker}
                    className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 border-2 transition-all ${
                      showCoordinatePicker
                        ? 'bg-purple-600 text-white border-purple-600 shadow-lg'
                        : 'bg-white text-purple-700 border-purple-300 hover:border-purple-600'
                    }`}
                  >
                    <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                    </svg>
                    Pick Coordinates
                  </button>
                  {(simulationMode === 'install' || showCoordinatePicker) && (
                    <button 
                      onClick={() => {
                        cancelInstallation();
                        setShowCoordinatePicker(false);
                        setPickedCoordinates(null);
                        setPickedPlaceName('');
                      }}
                      className="px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 bg-red-600 text-white hover:bg-red-700 transition-all"
                    >
                      <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/>
                      </svg>
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Global Search Bar */}
              <div className="relative mb-4">
                <div className="relative">
                  <svg className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
                  </svg>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleGlobalSearch()}
                    placeholder="Search for any place in the world (e.g., Mumbai, Delhi, Connaught Place)"
                    className="w-full pl-10 pr-24 py-3 border-2 border-gray-300 rounded-lg focus:border-blue-500 focus:outline-none text-sm"
                  />
                  <button
                    onClick={handleGlobalSearch}
                    disabled={isSearching || !searchQuery.trim()}
                    className="absolute right-2 top-1/2 transform -translate-y-1/2 px-4 py-1.5 bg-blue-600 text-white rounded-md text-sm font-bold hover:bg-blue-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSearching ? 'Searching...' : 'Search'}
                  </button>
                </div>
                
                {/* Search Results Dropdown */}
                {searchResults.length > 0 && (
                  <div className="absolute z-50 w-full mt-2 bg-white border-2 border-gray-200 rounded-lg shadow-xl max-h-64 overflow-y-auto">
                    {searchResults.map((result, idx) => (
                      <button
                        key={idx}
                        onClick={() => handleSelectSearchResult(result)}
                        className="w-full px-4 py-3 text-left hover:bg-blue-50 border-b border-gray-100 last:border-b-0 transition"
                      >
                        <p className="font-semibold text-gray-900 text-sm">{result.display_name}</p>
                        <p className="text-xs text-gray-500 mt-1">
                          📍 Lat: {parseFloat(result.lat).toFixed(4)}, Lng: {parseFloat(result.lon).toFixed(4)}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Map Presets & Bengaluru Namma Metro Overlay Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-gray-100">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-gray-500 uppercase tracking-wider mr-1">Region:</span>
                  {MAP_CITY_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      onClick={() => applyCityPreset(preset)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
                        activePresetId === preset.id
                          ? 'bg-teal-600 text-white border-teal-600 shadow-sm'
                          : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-teal-50 hover:border-teal-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setShowMetroLayer((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all flex items-center gap-1.5 ${
                      showMetroLayer
                        ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                          : 'bg-white text-gray-700 border-gray-300 hover:border-purple-400'
                    }`}
                  >
                    🚇 Namma Metro {showMetroLayer ? 'ON' : 'OFF'}
                  </button>
                  <button
                    onClick={() => setShowInfraLayer((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all flex items-center gap-1.5 ${
                      showInfraLayer
                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                        : 'bg-white text-gray-700 border-gray-300 hover:border-blue-400'
                    }`}
                  >
                    👮🏥 Safe Infrastructure {showInfraLayer ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            </div>
            
            {/* Coordinate Picker Instructions */}
            {showCoordinatePicker && (
              <div className="px-5 py-3 bg-gradient-to-r from-purple-50 to-pink-50 border-b border-purple-200">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-purple-600 text-white flex items-center justify-center animate-pulse">
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                    </svg>
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-gray-900">
                      Click anywhere on the map to get coordinates and place name
                    </p>
                    {pickedCoordinates && (
                      <div className="mt-2 p-3 bg-white rounded-lg border-2 border-purple-300">
                        <p className="text-xs font-bold text-purple-900 mb-1">Selected Location:</p>
                        <p className="text-sm text-gray-700 mb-1">
                          📍 <strong>Coordinates:</strong> {pickedCoordinates[0].toFixed(6)}, {pickedCoordinates[1].toFixed(6)}
                        </p>
                        {pickedPlaceName && (
                          <p className="text-sm text-gray-700">
                            📌 <strong>Place:</strong> {pickedPlaceName}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            
            {/* Installation Instructions */}
            {simulationMode === 'install' && (
              <div className="px-5 py-3 bg-gradient-to-r from-blue-50 to-teal-50 border-b border-blue-200">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center animate-pulse">
                    <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                      <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                    </svg>
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-gray-900">
                      Click on the map to place a new {installType === 'streetlight' ? 'streetlight' : 'police booth'}
                    </p>
                    <p className="text-xs text-gray-600 mt-1">
                      {clickedLocation 
                        ? `Selected location: ${clickedLocation[0].toFixed(4)}, ${clickedLocation[1].toFixed(4)}` 
                        : 'No location selected yet'}
                    </p>
                  </div>
                  {clickedLocation && (
                    <button
                      onClick={confirmInstallation}
                      className="px-6 py-3 bg-green-600 text-white rounded-lg font-bold text-sm hover:bg-green-700 transition-all shadow-lg flex items-center gap-2"
                    >
                      <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"/>
                      </svg>
                      Confirm Installation
                    </button>
                  )}
                </div>
              </div>
            )}
            
            <div className="h-[600px] relative">
              <MapContainer
                center={mapCenter}
                zoom={mapZoom}
                className="h-full w-full"
                zoomControl={true}
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                
                <MapRefSetter />
                <MapClickHandler />

                {/* Bengaluru Namma Metro Lines & Safe-Zone Stations */}
                <BengaluruMetroLayer visible={showMetroLayer} highlightSafeZones={true} />

                {/* Police Booths, Hospitals & Streetlights from Infrastructure DB */}
                {showInfraLayer && infrastructure.map((infra) => (
                  <Marker
                    key={`infra-${infra.infra_id}`}
                    position={[Number(infra.latitude), Number(infra.longitude)]}
                    icon={L.divIcon({
                      className: 'custom-marker',
                      html: `<div style="background: ${
                        infra.type === 'police_booth' ? '#2563eb' :
                        infra.type === 'hospital' ? '#db2777' :
                        infra.status === 'broken' ? '#dc2626' : '#eab308'
                      }; width: 28px; height: 28px; border-radius: 50%; border: 2px solid white; box-shadow: 0 2px 8px rgba(0,0,0,0.35); display: flex; align-items: center; justify-content: center; font-size: 14px;">${
                        infra.type === 'police_booth' ? '👮' :
                        infra.type === 'hospital' ? '🏥' : '💡'
                      }</div>`,
                      iconSize: [28, 28],
                      iconAnchor: [14, 14],
                    })}
                  >
                    <Popup>
                      <div className="text-xs min-w-[180px]">
                        <p className="font-bold text-gray-900 capitalize">{infra.type.replace('_', ' ')}</p>
                        <p className="mt-1">
                          Status: <span className={`font-bold ${infra.status === 'broken' ? 'text-red-600' : 'text-green-600'}`}>{infra.status}</span>
                        </p>
                        {infra.notes && <p className="text-gray-600 mt-1">{infra.notes}</p>}
                      </div>
                    </Popup>
                  </Marker>
                ))}
                
                {/* Render all issues with glowing markers */}
                {issues.map((issue) => {
                  const isCitizenReport = Number(issue.id) > 10000;
                  return (
                  <Marker
                    key={issue.id}
                    position={[issue.latitude, issue.longitude]}
                    icon={createGlowingIcon(getIconForType(issue.type), issue.status)}
                  >
                    <Popup>
                      <div className="text-sm min-w-[250px]">
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-2xl">{getIconForType(issue.type)}</span>
                          <div className="flex-1">
                            <p className="font-bold text-gray-900 capitalize">{issue.type.replace('_', ' ')}</p>
                            <div className="flex gap-1 mt-1">
                              <span className={`text-xs font-bold px-2 py-1 rounded-full ${
                                issue.status === 'critical' 
                                  ? 'bg-red-100 text-red-700'
                                  : issue.status === 'in_progress'
                                  ? 'bg-blue-100 text-blue-700'
                                  : 'bg-green-100 text-green-700'
                              }`}>
                                {issue.status === 'critical' ? 'Critical' : issue.status === 'in_progress' ? 'In Progress' : 'Resolved'}
                              </span>
                              {isCitizenReport && (
                                <span className="text-xs font-bold px-2 py-1 rounded-full bg-purple-100 text-purple-700">
                                  Citizen Report
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <p className="text-gray-700 mb-2">{issue.description}</p>
                        <p className="text-xs text-gray-500 mb-3">Reported {issue.reportedAt}</p>
                        <p className="text-xs mb-1"><strong>Road Type:</strong> <span className="font-medium">{(issue as any).roadType || 'Unknown'}</span></p>
                        <p className="text-xs mb-2"><strong>Contractor:</strong> <span className="font-medium">{(issue as any).contractorName || 'Unassigned'}</span></p>
                        
                        {/* Status Change Buttons */}
                        {issue.status !== 'resolved' && (
                          <div className="flex flex-col gap-2">
                            {issue.status === 'critical' && (
                              <button
                                onClick={() => handleStatusChange(issue.id, 'in_progress')}
                                className="w-full px-3 py-2 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 transition-all flex items-center justify-center gap-2"
                              >
                                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
                                </svg>
                                Start Fixing
                              </button>
                            )}
                            <button
                              onClick={() => handleStatusChange(issue.id, 'resolved')}
                              className="w-full px-3 py-2 bg-green-600 text-white rounded-lg text-xs font-bold hover:bg-green-700 transition-all flex items-center justify-center gap-2"
                            >
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"/>
                              </svg>
                              Mark as Resolved
                            </button>
                          </div>
                        )}
                        {/* Allocate Budget Button in Popup */}
                        <div className="mt-3">
                          <button
                            onClick={() => {
                              const est = (issue as any).estimatedCost || 0;
                              const cur = (issue as any).currency || 'USD';
                              const simulatedUSD = Math.round(convertCurrency(est || 1000, cur, 'USD'));
                              setAllocDefaults({ amount: simulatedUSD, currency: 'USD', title: `${issue.description || issue.type} — ${issue.city || issue.country || ''}`, timeline: '' });
                              setPendingAction({ type: 'allocate', issueId: issue.id });
                              setAllocModalOpen(true);
                            }}
                            className="w-full px-3 py-2 bg-yellow-500 text-white rounded-lg text-xs font-bold hover:bg-yellow-600 transition-all flex items-center justify-center gap-2"
                          >
                            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
                            </svg>
                            Allocate Budget
                          </button>
                        </div>
                        <div className="mt-2">
                          <button
                            onClick={() => { setAssigningIssue(issue.id); setAssignModalOpen(true); }}
                            className="w-full px-3 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 transition-all flex items-center justify-center gap-2"
                          >
                            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
                            Assign Contractor
                          </button>
                        </div>
                        {issue.status === 'resolved' && (
                          <div className="flex items-center gap-2 text-green-600">
                            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                              <path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"/>
                            </svg>
                            <span className="text-xs font-bold">Issue Resolved</span>
                          </div>
                        )}
                      </div>
                    </Popup>
                  </Marker>
                );
                })}
                
                {/* Citizen reports are now converted to issues and rendered above */}
                
                {/* Picked coordinates marker */}
                {pickedCoordinates && showCoordinatePicker && (
                  <Marker
                    position={pickedCoordinates}
                    icon={L.divIcon({
                      className: 'custom-marker',
                      html: `
                        <div style="
                          width: 40px;
                          height: 40px;
                          background: linear-gradient(135deg, #9333ea, #ec4899);
                          border-radius: 50%;
                          border: 4px solid white;
                          box-shadow: 0 4px 16px rgba(147, 51, 234, 0.6);
                          display: flex;
                          align-items: center;
                          justify-content: center;
                          color: white;
                          font-size: 24px;
                          animation: bounce 1s infinite;
                        ">
                          📍
                        </div>
                        <style>
                          @keyframes bounce {
                            0%, 100% { transform: translateY(0); }
                            50% { transform: translateY(-10px); }
                          }
                        </style>
                      `,
                      iconSize: [40, 40],
                      iconAnchor: [20, 20],
                    })}
                  >
                    <Popup>
                      <div className="text-sm">
                        <p className="font-bold text-purple-600 mb-2">Selected Location</p>
                        <p className="text-xs text-gray-700 mb-1">
                          <strong>Coordinates:</strong><br/>
                          {pickedCoordinates[0].toFixed(6)}, {pickedCoordinates[1].toFixed(6)}
                        </p>
                        {pickedPlaceName && (
                          <p className="text-xs text-gray-700">
                            <strong>Place:</strong><br/>
                            {pickedPlaceName}
                          </p>
                        )}
                      </div>
                    </Popup>
                  </Marker>
                )}
                
                {/* Temporary marker for installation location */}
                {clickedLocation && simulationMode === 'install' && (
                  <Marker
                    position={clickedLocation}
                    icon={L.divIcon({
                      className: 'custom-marker',
                      html: `
                        <div style="
                          width: 40px;
                          height: 40px;
                          background: linear-gradient(135deg, #10b981, #059669);
                          border-radius: 50%;
                          border: 4px solid white;
                          box-shadow: 0 4px 16px rgba(16, 185, 129, 0.6);
                          display: flex;
                          align-items: center;
                          justify-content: center;
                          color: white;
                          font-size: 24px;
                          animation: bounce 1s infinite;
                        ">
                          ${installType === 'streetlight' ? '💡' : '🚔'}
                        </div>
                        <style>
                          @keyframes bounce {
                            0%, 100% { transform: translateY(0); }
                            50% { transform: translateY(-10px); }
                          }
                        </style>
                      `,
                      iconSize: [40, 40],
                      iconAnchor: [20, 20],
                    })}
                  >
                    <Popup>
                      <div className="text-sm">
                        <p className="font-bold text-green-600">New Installation Location</p>
                        <p className="text-xs text-gray-600 mt-1">
                          {installType === 'streetlight' ? 'Streetlight' : 'Police Booth'}
                        </p>
                      </div>
                    </Popup>
                  </Marker>
                )}
                
                {searchedLocation && (
                  <Marker
                    position={[searchedLocation.lat, searchedLocation.lon]}
                    icon={L.divIcon({
                      className: 'search-marker',
                      html: `
                        <div style="
                          width: 30px;
                          height: 30px;
                          background: #ef4444;
                          border-radius: 50% 50% 50% 0;
                          transform: rotate(-45deg);
                          border: 3px solid white;
                          box-shadow: 0 4px 16px rgba(239, 68, 68, 0.6);
                          display: flex;
                          align-items: center;
                          justify-content: center;
                        ">
                        </div>
                      `,
                      iconSize: [30, 30],
                      iconAnchor: [15, 30],
                    })}
                  >
                    <Popup>
                      <div className="text-sm">
                        <p className="font-bold text-gray-900">{searchedLocation.name}</p>
                        <p className="text-xs text-gray-600 mt-1">
                          Coordinates: {searchedLocation.lat.toFixed(5)}, {searchedLocation.lon.toFixed(5)}
                        </p>
                      </div>
                    </Popup>
                  </Marker>
                )}
              </MapContainer>
              
              {/* Map Legend */}
              <div className="absolute top-6 right-6 bg-white/95 backdrop-blur-md rounded-xl shadow-lg border border-gray-200 p-4 z-[1000]">
                <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider mb-3">Status Legend</h4>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-red-600 shadow-lg"></div>
                    <span className="text-xs font-medium text-gray-700">Critical</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-blue-600 shadow-lg"></div>
                    <span className="text-xs font-medium text-gray-700">In Progress</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full bg-green-600 shadow-lg"></div>
                    <span className="text-xs font-medium text-gray-700">Resolved</span>
                  </div>
                  {showMetroLayer && (
                    <div className="pt-2 mt-2 border-t border-gray-200 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="w-3 h-1.5 rounded bg-[#8b5cf6] inline-block"></span>
                        <span className="text-[11px] font-medium text-gray-700">Purple Line</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-3 h-1.5 rounded bg-[#16a34a] inline-block"></span>
                        <span className="text-[11px] font-medium text-gray-700">Green Line</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-3 h-1.5 rounded bg-[#eab308] inline-block"></span>
                        <span className="text-[11px] font-medium text-gray-700">Yellow Line</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              
              {/* Map Overlay Stats */}
              <div className="absolute bottom-6 left-6 right-6 flex gap-4 justify-between items-end z-[1000] pointer-events-none">
                <div className="bg-white/95 backdrop-blur-md px-5 py-3 rounded-xl flex items-center gap-6 shadow-lg border border-gray-200 pointer-events-auto">
                  <div className="flex flex-col">
                    <span className="text-[10px] text-red-600 uppercase font-bold tracking-widest">Active Issues</span>
                    <span className="text-2xl font-semibold text-gray-900">{activeIssuesCount}</span>
                  </div>
                  <div className="h-10 w-[1px] bg-gray-300"></div>
                  <div className="flex flex-col">
                    <span className="text-[10px] text-green-600 uppercase font-bold tracking-widest">Resolved</span>
                    <span className="text-2xl font-semibold text-gray-900">{stats.resolved}</span>
                  </div>
                  <div className="h-10 w-[1px] bg-gray-300"></div>
                  <div className="flex flex-col">
                    <span className="text-[10px] text-teal-600 uppercase font-bold tracking-widest">Total</span>
                    <span className="text-2xl font-semibold text-gray-900">{stats.total}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Premium Toast Alert for real-time new reports */}
      {toastAlert && toastAlert.show && (
        <div className="fixed bottom-24 right-6 w-96 bg-white/95 backdrop-blur-md rounded-2xl shadow-2xl border border-red-500/30 z-[9999] overflow-hidden animate-bounce-short">
          <div className="bg-gradient-to-r from-red-600 to-orange-600 px-4 py-3 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="animate-ping absolute w-2.5 h-2.5 rounded-full bg-white opacity-75"></span>
              <span className="relative w-2.5 h-2.5 rounded-full bg-white"></span>
              <span className="font-extrabold text-xs tracking-wider uppercase ml-1.5">New Safety Issue Reported!</span>
            </div>
            <button 
              onClick={() => setToastAlert(null)}
              className="text-white hover:text-red-100 font-bold text-lg leading-none"
            >
              ×
            </button>
          </div>
          <div className="p-4">
            <h4 className="text-base font-black text-gray-950 font-display flex items-center justify-between">
              <span>{toastAlert.category}</span>
              <span className="px-2.5 py-0.5 bg-red-100 text-red-600 rounded-full text-xs font-black">
                Severity {toastAlert.severity}
              </span>
            </h4>
            <p className="text-xs text-gray-600 font-medium mt-1.5 leading-relaxed break-words">{toastAlert.description}</p>
            <div className="flex items-center gap-2 mt-4">
              <button
                onClick={() => {
                  flyToReportLocation(toastAlert.latitude, toastAlert.longitude);
                  setToastAlert(null);
                }}
                className="flex-1 px-4 py-2.5 bg-gradient-to-r from-red-500 to-orange-500 text-white rounded-xl font-bold text-xs hover:shadow-lg transition-all flex items-center justify-center gap-1.5"
              >
                📍 Locate on Map
              </button>
              <button
                onClick={() => setToastAlert(null)}
                className="px-3.5 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-bold text-xs transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
