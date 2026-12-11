// Offline report queue stored in localStorage for PWA / low-connectivity resilience

export const OFFLINE_QUEUE_KEY = 'winguard_offline_reports';

export interface QueuedOfflineReport {
  id: string;
  category: string;
  severity: number;
  description: string;
  userExperience?: string;
  latitude: number;
  longitude: number;
  gpsExtracted: boolean;
  photoDataUrl?: string;
  photoName?: string;
  createdAt: string;
}

export function getOfflineReports(): QueuedOfflineReport[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineReport(report: Omit<QueuedOfflineReport, 'id' | 'createdAt'>): QueuedOfflineReport {
  const queue = getOfflineReports();
  const entry: QueuedOfflineReport = {
    ...report,
    id: `offline-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  queue.push(entry);
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  return entry;
}

export function clearSyncedOfflineReport(id: string): void {
  const queue = getOfflineReports().filter((item) => item.id !== id);
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

export async function fileToCompressedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 800;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => resolve(reader.result as string);
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function syncOfflineReports(token: string | null): Promise<{ syncedCount: number; failedCount: number }> {
  if (!token || !navigator.onLine) {
    return { syncedCount: 0, failedCount: getOfflineReports().length };
  }

  const queue = getOfflineReports();
  if (queue.length === 0) return { syncedCount: 0, failedCount: 0 };

  let syncedCount = 0;
  let failedCount = 0;

  for (const item of queue) {
    try {
      const formData = new FormData();
      formData.append('category', item.category);
      formData.append('severity', String(item.severity));
      formData.append('description', item.description);
      formData.append('userExperience', item.userExperience || '');
      formData.append('latitude', String(item.latitude));
      formData.append('longitude', String(item.longitude));
      formData.append('gpsExtracted', String(item.gpsExtracted));

      if (item.photoDataUrl) {
        const blob = dataUrlToBlob(item.photoDataUrl);
        formData.append('photo', blob, item.photoName || 'offline-report.jpg');
      }

      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });

      if (res.ok) {
        clearSyncedOfflineReport(item.id);
        syncedCount++;
      } else {
        failedCount++;
      }
    } catch {
      failedCount++;
    }
  }

  return { syncedCount, failedCount };
}
