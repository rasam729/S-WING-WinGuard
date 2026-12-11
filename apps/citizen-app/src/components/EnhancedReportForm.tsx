import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import ExifReader from 'exifreader';
import {
  enqueueOfflineReport,
  fileToCompressedDataUrl,
  getOfflineReports,
  syncOfflineReports,
} from '../utils/offlineQueue';

interface EnhancedReportFormProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  defaultLocation?: { latitude: number; longitude: number };
}

const EnhancedReportForm: React.FC<EnhancedReportFormProps> = ({
  isOpen,
  onClose,
  onSuccess,
  defaultLocation
}) => {
  const { token } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    category: 'Pothole',
    severity: 5,
    criticalScore: 5,
    description: '',
    userExperience: '',
    latitude: defaultLocation?.latitude || 12.9716,
    longitude: defaultLocation?.longitude || 77.5946
  });

  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [gpsExtracted, setGpsExtracted] = useState(false);
  const [gpsCoordinates, setGpsCoordinates] = useState<{ lat: number; lng: number } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [aiAnalysis, setAiAnalysis] = useState<string>('');
  const [womenSafetyFlag, setWomenSafetyFlag] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [queuedCount, setQueuedCount] = useState<number>(() => getOfflineReports().length);

  useEffect(() => {
    const handleOnline = async () => {
      setIsOnline(true);
      if (token && getOfflineReports().length > 0) {
        const res = await syncOfflineReports(token);
        setQueuedCount(getOfflineReports().length);
        if (res.syncedCount > 0) {
          setAiAnalysis(`🔄 Synced ${res.syncedCount} offline report(s) to WinGuard server!`);
        }
      }
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [token]);

  // ===== KEYWORD TRIAGE MAPPING =====
  const KEYWORD_TO_CATEGORY: Record<string, string> = {
    'pothole': 'Pothole',
    'potholes': 'Pothole',
    'hole': 'Pothole',
    'crater': 'Pothole',
    'waterlogging': 'Road Damage',
    'waterlogged': 'Road Damage',
    'flood': 'Road Damage',
    'flooded': 'Road Damage',
    'drainage': 'Road Damage',
    'streetlight': 'Streetlight',
    'street light': 'Streetlight',
    'light': 'Streetlight',
    'lamp': 'Streetlight',
    'lighting': 'Streetlight',
    'flickering': 'Streetlight',
    'broken light': 'Streetlight',
    'no light': 'Streetlight',
    'crack': 'Road Damage',
    'cracks': 'Road Damage',
    'damage': 'Road Damage',
    'damaged': 'Road Damage',
    'footpath': 'Road Damage',
    'dumping': 'Road Damage',
    'crime': 'Crime',
    'theft': 'Crime',
    'assault': 'Crime',
    'harassment': 'Crime',
    'stalking': 'Crime',
    'unsafe': 'Crime',
    'dark': 'Dark Alley',
    'darkness': 'Dark Alley',
    'alley': 'Dark Alley',
    'isolated': 'Dark Alley',
    'deserted': 'Dark Alley'
  };

  // ===== KEYWORD TRIAGE FUNCTION =====
  const triageByKeywords = (text: string): { category: string | null; isAfterDark: boolean; suggestedScore?: number } => {
    const lower = text.toLowerCase();
    const isAfterDark = /dark|streetlight|street light|no light|isolated|deserted|night|women|harassment|stalking|alley|unsafe/.test(lower);
    const isUrgent = /urgent|severe|deep|accident|crime|assault|harassment|flood|critical/.test(lower);
    let matchedCategory: string | null = null;

    const words = lower.split(/\s+/);
    for (const word of words) {
      if (KEYWORD_TO_CATEGORY[word]) {
        matchedCategory = KEYWORD_TO_CATEGORY[word];
        break;
      }
    }

    if (!matchedCategory) {
      for (const [keyword, category] of Object.entries(KEYWORD_TO_CATEGORY)) {
        if (lower.includes(keyword)) {
          matchedCategory = category;
          break;
        }
      }
    }

    return {
      category: matchedCategory,
      isAfterDark,
      suggestedScore: isUrgent ? 9 : isAfterDark ? 8 : undefined,
    };
  };

  // ===== AUTO-DETECT CATEGORY & TRIAGE FROM DESCRIPTION =====
  useEffect(() => {
    if (formData.description) {
      const triage = triageByKeywords(formData.description);
      setWomenSafetyFlag(triage.isAfterDark);
      if (triage.category) {
        setFormData(prev => ({
          ...prev,
          category: triage.category!,
          criticalScore: triage.suggestedScore && prev.criticalScore === 5 ? triage.suggestedScore : prev.criticalScore,
        }));
        setAiAnalysis(
          `✨ AI Keyword Triage: ${triage.category}${triage.isAfterDark ? ' · 🌙 Flagged for Women Safety Mode' : ''}`
        );
      } else if (triage.isAfterDark) {
        setAiAnalysis('🌙 After-dark safety keywords detected — prioritized for Women Safety Mode');
      }
    } else {
      setWomenSafetyFlag(false);
    }
  }, [formData.description]);

  // ===== CLIENT-SIDE PHOTO LIGHTING / HAZARD TRIAGE =====
  const analyzePhotoLighting = (dataUrl: string, filename: string): Promise<{ isLowLight: boolean; avgBrightness: number }> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 48;
          canvas.height = 48;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve({ isLowLight: false, avgBrightness: 128 });
          ctx.drawImage(img, 0, 0, 48, 48);
          const pixels = ctx.getImageData(0, 0, 48, 48).data;
          let sum = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            sum += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
          }
          const avg = Math.round(sum / (48 * 48));
          resolve({ isLowLight: avg < 80, avgBrightness: avg });
        } catch {
          resolve({ isLowLight: /night|dark|light/i.test(filename), avgBrightness: 128 });
        }
      };
      img.onerror = () => resolve({ isLowLight: false, avgBrightness: 128 });
      img.src = dataUrl;
    });
  };

  // ===== EXIF EXTRACTION FUNCTION =====
  const extractGPSFromPhoto = async (file: File) => {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const tags = ExifReader.load(arrayBuffer);
      
      // Check for GPS data
      if (tags.GPSLatitude && tags.GPSLongitude) {
        const lat = tags.GPSLatitude.description;
        const lng = tags.GPSLongitude.description;
        
        // Convert to decimal if needed
        const latNum = typeof lat === 'string' ? parseFloat(lat) : lat;
        const lngNum = typeof lng === 'string' ? parseFloat(lng) : lng;
        
        if (!isNaN(latNum) && !isNaN(lngNum)) {
          setGpsCoordinates({ lat: latNum, lng: lngNum });
          setFormData(prev => ({
            ...prev,
            latitude: latNum,
            longitude: lngNum
          }));
          setGpsExtracted(true);
          return true;
        }
      }
      
      setGpsExtracted(false);
      return false;
    } catch (error) {
      console.error('Error extracting GPS:', error);
      setGpsExtracted(false);
      return false;
    }
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setPhoto(file);
      const reader = new FileReader();
      reader.onloadend = async () => {
        const preview = reader.result as string;
        setPhotoPreview(preview);
        const lightInfo = await analyzePhotoLighting(preview, file.name);
        const hasGPS = await extractGPSFromPhoto(file);
        if (lightInfo.isLowLight) {
          setWomenSafetyFlag(true);
          setFormData(prev => ({
            ...prev,
            category: prev.category === 'Pothole' && !prev.description ? 'Streetlight' : prev.category,
          }));
        }
        if (hasGPS && lightInfo.isLowLight) {
          setAiAnalysis(`📍 GPS extracted + 🌙 Low-light photo triage (brightness ${lightInfo.avgBrightness}/255)`);
        } else if (hasGPS) {
          setAiAnalysis('📍 GPS coordinates extracted from photo EXIF!');
        } else if (lightInfo.isLowLight) {
          setAiAnalysis(`🌙 Low-light hazard detected in photo (brightness ${lightInfo.avgBrightness}/255) — flagged for Women Safety Mode.`);
        } else {
          setAiAnalysis('📷 Photo attached (no EXIF GPS found — use current location or map coordinates).');
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const useCurrentLocation = () => {
    if (navigator.geolocation) {
      setAiAnalysis('📍 Getting your current location...');
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const lat = position.coords.latitude;
          const lng = position.coords.longitude;
          setFormData(prev => ({
            ...prev,
            latitude: lat,
            longitude: lng
          }));
          setGpsCoordinates({ lat, lng });
          setAiAnalysis('✅ Current location set successfully!');
        },
        (error) => {
          console.error('Geolocation error:', error);
          setAiAnalysis('❌ Could not get location. Please enable location services or enter coordinates manually.');
        }
      );
    } else {
      setAiAnalysis('❌ Geolocation not supported. Please enter coordinates manually.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      // Check if token exists
      if (!token) {
        throw new Error('You must be logged in to submit a report. Please login first.');
      }

      // Offline Queue Fallback if disconnected
      const saveOffline = async () => {
        const photoDataUrl = photo ? await fileToCompressedDataUrl(photo) : undefined;
        enqueueOfflineReport({
          category: formData.category,
          severity: formData.criticalScore,
          description: formData.description,
          userExperience: formData.userExperience,
          latitude: formData.latitude,
          longitude: formData.longitude,
          gpsExtracted,
          photoDataUrl,
          photoName: photo?.name,
        });
        setQueuedCount(getOfflineReports().length);
        alert(
          '📶 Offline Mode: Report Saved Locally!\n\n' +
          `Category: ${formData.category}\n` +
          `Location: ${formData.latitude.toFixed(4)}, ${formData.longitude.toFixed(4)}\n\n` +
          '🔄 It is queued in offline storage and will automatically sync to WinGuard & the Official Dashboard when internet connectivity returns.'
        );
        onSuccess();
        onClose();
      };

      if (!navigator.onLine) {
        await saveOffline();
        return;
      }

      // Create FormData for multipart upload
      const submitData = new FormData();
      submitData.append('category', formData.category);
      submitData.append('severity', formData.criticalScore.toString());
      submitData.append('description', formData.description);
      submitData.append('userExperience', formData.userExperience);
      submitData.append('latitude', formData.latitude.toString());
      submitData.append('longitude', formData.longitude.toString());
      
      // Add GPS extraction metadata
      submitData.append('gpsExtracted', gpsExtracted.toString());
      
      // Add photo if available
      if (photo) {
        submitData.append('photo', photo);
      }

      // Submit to backend (use relative URL to leverage proxy)
      let response: Response;
      try {
        response = await fetch('/api/reports', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`
          },
          body: submitData
        });
      } catch {
        await saveOffline();
        return;
      }

      const responseData = await response.json();
      console.log('Server response:', responseData);

      if (!response.ok) {
        throw new Error(responseData.message || 'Failed to submit report');
      }
      
      // Show success message with integrated features
      alert('✅ Report submitted successfully!\n\n' +
            `Category: ${formData.category}\n` +
            `GPS: ${gpsExtracted ? '📍 Extracted from photo EXIF' : '📌 Coordinates set'}\n` +
            `Location: ${formData.latitude.toFixed(4)}, ${formData.longitude.toFixed(4)}\n` +
            `Critical Score: ${formData.criticalScore}/10\n\n` +
            '✨ Your report is now live on the Official Dashboard & Citizen Map!\n' +
            '✓ EXIF GPS & Photo Triage\n' +
            '✓ Keyword Triage Auto-detection\n' +
            '✓ PostgreSQL + PostGIS Sync\n' +
            '✓ Real-Time Socket.IO Broadcast');
      
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Report submission error:', err);
      setError(err.message || 'Failed to submit report. Please check your connection and try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[1002] flex items-center justify-center p-4">
      <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="p-6 bg-gradient-to-r from-red-500 to-red-600 text-white rounded-t-3xl sticky top-0 z-10">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-2xl font-bold">Report an Issue</h2>
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${isOnline ? 'bg-green-400/30 text-white' : 'bg-amber-400 text-gray-900'}`}>
                  {isOnline ? '● Online' : '📶 Offline Queue Ready'}
                </span>
                {queuedCount > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-white/20 text-white">
                    {queuedCount} queued
                  </span>
                )}
              </div>
              <p className="text-sm opacity-90 mt-1">Help make cities safer with photo evidence & AI keyword triage</p>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/20 rounded-xl transition-colors"
            >
              <span className="material-symbols-outlined">close</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* Error Message */}
          {error && (
            <div className="p-4 bg-red-50 border-2 border-red-200 rounded-xl animate-shake">
              <div className="flex items-start gap-3">
                <span className="material-symbols-outlined text-red-600 text-2xl">error</span>
                <div className="flex-1">
                  <p className="text-sm text-red-800 font-bold mb-1">Failed to Submit Report</p>
                  <p className="text-sm text-red-700">{error}</p>
                  {error.includes('login') && (
                    <button
                      onClick={() => window.location.href = '/auth'}
                      className="mt-2 px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-bold hover:bg-red-700 transition-colors"
                    >
                      Go to Login
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* AI Analysis / GPS Status */}
          {aiAnalysis && (
            <div className={`p-4 rounded-xl flex items-center gap-3 animate-fade-in border ${womenSafetyFlag ? 'bg-purple-50 border-purple-300' : 'bg-blue-50 border-blue-200'}`}>
              <span className={`material-symbols-outlined ${womenSafetyFlag ? 'text-purple-600' : 'text-blue-600'}`}>
                {gpsExtracted ? 'location_on' : 'auto_awesome'}
              </span>
              <p className={`text-sm font-medium ${womenSafetyFlag ? 'text-purple-900' : 'text-blue-800'}`}>{aiAnalysis}</p>
            </div>
          )}

          {/* GPS Coordinates Display */}
          {gpsCoordinates && (
            <div className="p-3 bg-green-50 border border-green-200 rounded-xl">
              <div className="flex items-center gap-2 mb-2">
                <span className="material-symbols-outlined text-green-600 text-sm">check_circle</span>
                <span className="text-xs font-bold text-green-800">GPS EXTRACTED</span>
              </div>
              <div className="text-xs text-green-700 font-mono">
                📍 {gpsCoordinates.lat.toFixed(6)}°N, {gpsCoordinates.lng.toFixed(6)}°E
              </div>
            </div>
          )}

          {/* Photo Upload */}
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-3">
              Photo Evidence (Optional)
            </label>
            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-gray-300 rounded-2xl p-8 text-center cursor-pointer hover:border-blue-500 hover:bg-blue-50 transition-all"
            >
              {photoPreview ? (
                <div className="relative">
                  <img
                    src={photoPreview}
                    alt="Preview"
                    className="max-h-64 mx-auto rounded-xl"
                  />
                  {gpsExtracted && (
                    <div className="absolute top-2 right-2 bg-green-500 text-white px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1">
                      <span className="material-symbols-outlined text-sm">location_on</span>
                      GPS Detected
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPhoto(null);
                      setPhotoPreview(null);
                      setGpsExtracted(false);
                    }}
                    className="absolute top-2 left-2 bg-red-500 text-white p-2 rounded-full hover:bg-red-600"
                  >
                    <span className="material-symbols-outlined text-sm">delete</span>
                  </button>
                </div>
              ) : (
                <div>
                  <span className="material-symbols-outlined text-gray-400 text-6xl mb-4">
                    photo_camera
                  </span>
                  <p className="text-gray-600 font-medium mb-2">
                    Click to upload or drag and drop
                  </p>
                  <p className="text-sm text-gray-500">
                    JPEG, PNG, HEIC up to 10MB
                  </p>
                  <p className="text-xs text-blue-600 mt-2 font-semibold">
                    📍 GPS location will be extracted automatically if available
                  </p>
                </div>
              )}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/heic"
              onChange={handlePhotoChange}
              className="hidden"
            />
          </div>

          {/* Category */}
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">
              Issue Category *
            </label>
            <select
              value={formData.category}
              onChange={(e) => setFormData({ ...formData, category: e.target.value })}
              className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:border-blue-500 focus:ring-2 focus:ring-blue-200 transition-all"
            >
              <option value="Pothole">Pothole</option>
              <option value="Streetlight">Broken Streetlight</option>
              <option value="Crime">Crime/Safety Concern</option>
              <option value="Dark Alley">Dark Alley</option>
              <option value="Road Damage">Road Damage</option>
              <option value="Other">Other</option>
            </select>
          </div>

          {/* Critical Score */}
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">
              Critical Score: {formData.criticalScore}/10
            </label>
            <input
              type="range"
              min="1"
              max="10"
              value={formData.criticalScore}
              onChange={(e) => setFormData({ ...formData, criticalScore: parseInt(e.target.value) })}
              className="w-full h-3 bg-gradient-to-r from-green-500 via-yellow-500 to-red-500 rounded-lg appearance-none cursor-pointer"
              style={{
                background: `linear-gradient(to right, 
                  #10b981 0%, 
                  #10b981 ${(formData.criticalScore - 1) * 11.11}%, 
                  #f59e0b ${(formData.criticalScore - 1) * 11.11}%, 
                  #f59e0b ${(formData.criticalScore - 1) * 11.11 + 33.33}%, 
                  #ef4444 ${(formData.criticalScore - 1) * 11.11 + 33.33}%, 
                  #ef4444 100%)`
              }}
            />
            <div className="flex justify-between text-xs text-gray-600 mt-2">
              <span>Minor</span>
              <span>Moderate</span>
              <span>High</span>
              <span className="text-red-600 font-bold">CRITICAL</span>
            </div>
            <p className="text-xs text-gray-500 mt-2">
              {formData.criticalScore <= 3 && '🟢 Minor issue - cosmetic or low priority'}
              {formData.criticalScore > 3 && formData.criticalScore <= 6 && '🟡 Moderate - causes inconvenience'}
              {formData.criticalScore > 6 && formData.criticalScore <= 8 && '🟠 High - safety concern'}
              {formData.criticalScore > 8 && '🔴 CRITICAL - immediate danger!'}
            </p>
          </div>

          {/* Description with Keyword Detection */}
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">
              Brief Description *
            </label>
            <textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:border-blue-500 focus:ring-2 focus:ring-blue-200 transition-all"
              rows={2}
              placeholder="e.g., Large pothole on main road, broken streetlight..."
              required
            />
            <p className="text-xs text-gray-500 mt-1">
              💡 Tip: Type keywords like "pothole" or "streetlight" for auto-detection
            </p>
          </div>

          {/* User Experience */}
          <div>
            <label className="block text-sm font-bold text-gray-700 mb-2">
              Your Experience (Optional)
            </label>
            <textarea
              value={formData.userExperience}
              onChange={(e) => setFormData({ ...formData, userExperience: e.target.value })}
              className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:border-blue-500 focus:ring-2 focus:ring-blue-200 transition-all"
              rows={3}
              placeholder="Describe what happened, how it affected you, when you encountered it..."
            />
            <p className="text-xs text-gray-500 mt-1">
              {formData.userExperience.length}/500 characters
            </p>
          </div>

          {/* Location */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-sm font-bold text-gray-700">
                Location *
              </label>
              <button
                type="button"
                onClick={useCurrentLocation}
                className="px-4 py-2 bg-green-500 text-white rounded-xl font-bold text-sm hover:bg-green-600 transition-all flex items-center gap-2"
              >
                <span className="material-symbols-outlined text-sm">my_location</span>
                Use Current Location
              </button>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-gray-600 mb-1">
                  Latitude
                </label>
                <input
                  type="number"
                  step="0.000001"
                  value={formData.latitude}
                  onChange={(e) => setFormData({ ...formData, latitude: parseFloat(e.target.value) })}
                  className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                  required
                />
              </div>
              <div>
                <label className="block text-xs text-gray-600 mb-1">
                  Longitude
                </label>
                <input
                  type="number"
                  step="0.000001"
                  value={formData.longitude}
                  onChange={(e) => setFormData({ ...formData, longitude: parseFloat(e.target.value) })}
                  className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                  required
                />
              </div>
            </div>
            <p className="text-xs text-gray-500 mt-2">
              💡 Tip: Upload a geotagged photo, use current location, or enter coordinates manually
            </p>
          </div>

          {/* Buttons */}
          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-4 rounded-xl border-2 border-gray-300 text-gray-700 font-bold hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 py-4 rounded-xl bg-gradient-to-r from-red-500 to-red-600 text-white font-bold hover:shadow-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {isSubmitting ? (
                <>
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Submitting...</span>
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined">send</span>
                  <span>Submit Report</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EnhancedReportForm;
