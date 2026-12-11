import { Router, Request, Response } from 'express';
import { pool } from '../config/postgres';

const router = Router();

// Fallback mock issues if DB query fails
const mockIssues = [
  { id: 1, type: 'pothole', latitude: 12.9716, longitude: 77.5946, status: 'critical', description: 'Severe pothole on MG Road near Trinity Metro', reportedAt: '2 hours ago', severity: 9 },
  { id: 2, type: 'pothole', latitude: 12.9352, longitude: 77.6245, status: 'in_progress', description: 'Pothole on Hosur Road near Silk Board', reportedAt: '1 day ago', severity: 7 },
  { id: 8, type: 'streetlight', latitude: 12.9716, longitude: 77.6412, status: 'critical', description: 'Broken streetlight on Indiranagar 100 Feet Road', reportedAt: '5 hours ago', severity: 8 },
  { id: 13, type: 'police_booth', latitude: 12.9500, longitude: 77.6000, status: 'resolved', description: 'Police booth in HSR Layout Sector 1', reportedAt: '1 week ago', severity: 0 },
  { id: 16, type: 'hospital', latitude: 12.9585, longitude: 77.6491, status: 'resolved', description: 'Manipal Hospital, Old Airport Road', reportedAt: 'Permanent', severity: 0 }
];

function mapReportToIssue(row: any) {
  const cat = (row.category || '').toLowerCase();
  const type = cat.includes('streetlight') || cat.includes('light') || cat.includes('dark')
    ? 'streetlight'
    : cat.includes('police')
    ? 'police_booth'
    : cat.includes('hospital')
    ? 'hospital'
    : 'pothole';

  const st = (row.status || '').toLowerCase();
  const status = st.includes('resolv')
    ? 'resolved'
    : st.includes('progress')
    ? 'in_progress'
    : 'critical';

  return {
    id: row.report_id,
    type,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    status,
    description: `${row.category}: ${row.description}`,
    reportedAt: row.created_at,
    severity: Number(row.severity || 5)
  };
}

function mapInfraToIssue(row: any) {
  return {
    id: 50000 + Number(row.infrastructure_id),
    type: row.type,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    status: row.status === 'broken' ? 'critical' : 'resolved',
    description: row.notes || `${row.type.replace('_', ' ')} (${row.status})`,
    reportedAt: row.installed_date || row.created_at || 'Permanent',
    severity: row.status === 'broken' ? 7 : 0
  };
}

async function fetchLiveIssuesFromDB() {
  const [reportsRes, infraRes] = await Promise.all([
    pool.query(`
      SELECT report_id, category, severity, description, status, created_at,
             ST_Y(location::geometry) AS latitude,
             ST_X(location::geometry) AS longitude
      FROM reports
      ORDER BY created_at DESC
      LIMIT 300
    `),
    pool.query(`
      SELECT infrastructure_id, type, status, notes, installed_date, created_at,
             ST_Y(location::geometry) AS latitude,
             ST_X(location::geometry) AS longitude
      FROM infrastructure
      ORDER BY infrastructure_id ASC
    `)
  ]);

  return [
    ...reportsRes.rows.map(mapReportToIssue),
    ...infraRes.rows.map(mapInfraToIssue)
  ];
}

// GET /api/issues - Get all live issues + infrastructure for citizen app
router.get('/', async (req: Request, res: Response) => {
  try {
    const { status, type, minSeverity } = req.query;
    const allIssues = await fetchLiveIssuesFromDB();
    let filteredIssues = [...allIssues];

    if (status) filteredIssues = filteredIssues.filter(i => i.status === status);
    if (type) filteredIssues = filteredIssues.filter(i => i.type === type);
    if (minSeverity) {
      const minSev = parseInt(minSeverity as string, 10);
      filteredIssues = filteredIssues.filter(i => i.severity >= minSev);
    }

    res.json({
      success: true,
      data: {
        issues: filteredIssues,
        total: filteredIssues.length,
        stats: {
          total: allIssues.length,
          critical: allIssues.filter(i => i.status === 'critical').length,
          inProgress: allIssues.filter(i => i.status === 'in_progress').length,
          resolved: allIssues.filter(i => i.status === 'resolved').length,
          potholes: allIssues.filter(i => i.type === 'pothole').length,
          streetlights: allIssues.filter(i => i.type === 'streetlight').length,
          policeBooths: allIssues.filter(i => i.type === 'police_booth').length,
          hospitals: allIssues.filter(i => i.type === 'hospital').length,
        }
      }
    });
  } catch (error) {
    console.error('Error fetching issues from DB, falling back to mock:', error);
    res.json({
      success: true,
      data: {
        issues: mockIssues,
        total: mockIssues.length,
        stats: {
          total: mockIssues.length,
          critical: mockIssues.filter(i => i.status === 'critical').length,
          inProgress: mockIssues.filter(i => i.status === 'in_progress').length,
          resolved: mockIssues.filter(i => i.status === 'resolved').length,
          potholes: mockIssues.filter(i => i.type === 'pothole').length,
          streetlights: mockIssues.filter(i => i.type === 'streetlight').length,
          policeBooths: mockIssues.filter(i => i.type === 'police_booth').length,
          hospitals: mockIssues.filter(i => i.type === 'hospital').length,
        }
      }
    });
  }
});

// GET /api/issues/active
router.get('/active', async (_req: Request, res: Response) => {
  try {
    const allIssues = await fetchLiveIssuesFromDB();
    const activeIssues = allIssues.filter(i => i.status !== 'resolved');
    res.json({ success: true, data: { issues: activeIssues, total: activeIssues.length } });
  } catch (error) {
    const activeIssues = mockIssues.filter(i => i.status !== 'resolved');
    res.json({ success: true, data: { issues: activeIssues, total: activeIssues.length } });
  }
});

// GET /api/issues/critical
router.get('/critical', async (_req: Request, res: Response) => {
  try {
    const allIssues = await fetchLiveIssuesFromDB();
    const criticalIssues = allIssues.filter(i => i.status === 'critical');
    res.json({ success: true, data: { issues: criticalIssues, total: criticalIssues.length } });
  } catch (error) {
    const criticalIssues = mockIssues.filter(i => i.status === 'critical');
    res.json({ success: true, data: { issues: criticalIssues, total: criticalIssues.length } });
  }
});

// GET /api/issues/nearby
router.get('/nearby', async (req: Request, res: Response) => {
  try {
    const { lat, lng, radius = 5 } = req.query;
    if (!lat || !lng) {
      return res.status(400).json({ success: false, message: 'Latitude and longitude are required' });
    }

    const latitude = parseFloat(lat as string);
    const longitude = parseFloat(lng as string);
    const radiusKm = parseFloat(radius as string);
    const allIssues = await fetchLiveIssuesFromDB();

    const calcDist = (lat1: number, lon1: number, lat2: number, lon2: number) => {
      const R = 6371;
      const dLat = ((lat2 - lat1) * Math.PI) / 180;
      const dLon = ((lon2 - lon1) * Math.PI) / 180;
      const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    const nearbyIssues = allIssues.filter(i => calcDist(latitude, longitude, i.latitude, i.longitude) <= radiusKm);
    res.json({
      success: true,
      data: { issues: nearbyIssues, total: nearbyIssues.length, location: { latitude, longitude }, radius: radiusKm }
    });
  } catch (error) {
    console.error('Error fetching nearby issues:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch nearby issues' });
  }
});

export default router;
