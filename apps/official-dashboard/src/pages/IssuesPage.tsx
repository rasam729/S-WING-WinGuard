import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import io from 'socket.io-client';
import { useAuthStore } from '../store/authStore';
import { useIssuesStore } from '../store/issuesStore';
import { convertCurrency } from '../data/globalData';
import AllocationModal from '../components/AllocationModal';
import ContractorAssignModal from '../components/ContractorAssignModal';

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

export default function IssuesPage() {
  const navigate = useNavigate();
  const { logout } = useAuthStore();
  const { issues, updateIssueStatus } = useIssuesStore();
  
  const [updatingId, setUpdatingId] = useState<string | number | null>(null);
  const [citizenReports, setCitizenReports] = useState<CitizenReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(true);
  const [allocModalOpen, setAllocModalOpen] = useState(false);
  const [allocDefaults, setAllocDefaults] = useState<{ amount: number; currency: string; title?: string; timeline?: string }>({ amount: 0, currency: 'USD', title: '', timeline: '' });
  const [pendingResolve, setPendingResolve] = useState<{ issueId: string | number; action?: 'resolve' | 'allocate' } | null>(null);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assigningIssue, setAssigningIssue] = useState<string | number | null>(null);

  // Fetch citizen reports from API & sync in real time via Socket.IO
  useEffect(() => {
    fetchCitizenReports();
    const socket = io('http://localhost:3000');
    socket.on('new-report', () => fetchCitizenReports());
    socket.on('report-status-changed', () => fetchCitizenReports());
    socket.on('report-resolved', () => fetchCitizenReports());
    return () => { socket.disconnect(); };
  }, []);

  const fetchCitizenReports = async () => {
    try {
      const response = await fetch('/api/reports/all');
      const data = await response.json();
      if (data.success && data.data && data.data.reports) {
        setCitizenReports(data.data.reports);
      }
    } catch (error) {
      console.error('Error fetching citizen reports:', error);
    } finally {
      setLoadingReports(false);
    }
  };

  const handleToggleResolved = async (issueId: string | number, currentStatus: 'critical' | 'in_progress' | 'resolved') => {
    setUpdatingId(issueId);
    try {
      // If already resolved, unresolve locally
      if (currentStatus === 'resolved') {
        updateIssueStatus(issueId, 'critical');
        setUpdatingId(null);
        return;
      }

      // Before resolving, show simulated budget and allow custom allocation
      const issue = issues.find(i => i.id === issueId || i.id === Number(issueId));
      let defaultAmt = 0;
      let defaultCur = 'USD';
      if (issue && issue.estimatedCost) {
        defaultAmt = issue.estimatedCost;
        defaultCur = issue.currency || 'USD';
      }
      const simulatedUSD = Math.round(convertCurrency(defaultAmt || 1000, defaultCur, 'USD'));


      // Open allocation modal instead
      setAllocDefaults({ amount: simulatedUSD, currency: 'USD', title: issue?.description || `Issue ${issueId}`, timeline: '' });
      setPendingResolve({ issueId, action: 'resolve' });
      setAllocModalOpen(true);
      setUpdatingId(null);
      return;
    } catch (error) {
      console.error('Error updating issue:', error);
      alert('❌ Failed to update status. Please try again.');
    } finally {
      // updatingId cleared by modal flow
    }
  };

  const handleAllocateResolve = async (payload: { amount: number; currency: string; note?: string; city?: string; country?: string }) => {
    if (!pendingResolve) return;
    setUpdatingId(pendingResolve.issueId);
    const token = useAuthStore.getState().token;
    try {
      // persist local
      const key = 'wg_budget_allocations';
      const raw = localStorage.getItem(key);
      const arr = raw ? JSON.parse(raw) : [];
      arr.unshift({ allocation_id: `local-${Date.now()}`, issueId: pendingResolve.issueId, issueTitle: allocDefaults.title, city: payload.city || '', country: payload.country || '', amount: payload.amount, currency: payload.currency || 'USD', createdAt: new Date().toISOString() });
      localStorage.setItem(key, JSON.stringify(arr));

      // POST allocation
      try { await fetch('/api/budget/allocate', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ issueId: pendingResolve.issueId, issueTitle: allocDefaults.title, city: payload.city, country: payload.country, amount: payload.amount, currency: payload.currency }) }); } catch (e) { console.warn('Allocation POST failed', e); }

      // If this allocation was triggered as part of a resolve flow, then resolve via backend
      if (pendingResolve.action === 'resolve') {
        const reportId = typeof pendingResolve.issueId === 'number' && pendingResolve.issueId > 10000
          ? pendingResolve.issueId - 10000
          : pendingResolve.issueId;
        const response = await fetch(`/api/reports/${reportId}/resolve`, {
          method: 'PATCH',
          headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) }
        });
        if (response.ok) {
          updateIssueStatus(pendingResolve.issueId, 'resolved');
          await fetchCitizenReports();
          alert('✅ Report marked as resolved!\nCitizen notified.');
        } else {
          // Seeded global issues (string IDs like CN-001) live only in frontend store
          if (typeof pendingResolve.issueId === 'string' && isNaN(Number(pendingResolve.issueId))) {
            updateIssueStatus(pendingResolve.issueId, 'resolved');
            alert('✅ Global issue marked as resolved!');
          } else {
            throw new Error('Failed to resolve report');
          }
        }
      }
    } catch (e) {
      console.error('Error resolving after allocation', e);
      alert('❌ Failed to resolve report after allocation.');
    } finally {
      setUpdatingId(null);
      setPendingResolve(null);
      setAllocModalOpen(false);
    }
  };

  const handleUpdateStatus = async (issueId: string | number, newStatus: 'critical' | 'in_progress' | 'resolved') => {
    setUpdatingId(issueId);
    try {
      updateIssueStatus(issueId, newStatus);
      const token = useAuthStore.getState().token;
      const numericId = Number(issueId);
      if (!isNaN(numericId)) {
        const reportId = numericId > 10000 ? numericId - 10000 : numericId;
        const statusText = newStatus === 'resolved' ? 'Resolved' : newStatus === 'in_progress' ? 'In Progress' : 'Report Received';
        await fetch(`/api/reports/${reportId}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({ status: statusText })
        });
        await fetchCitizenReports();
      } else {
        const issue = issues.find(i => i.id === issueId);
        if (issue) {
          await fetch('/api/notifications', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              user_id: 1,
              message: `Your report about ${issue.type} status updated to: ${newStatus}`,
              type: 'info'
            })
          });
        }
      }
    } catch (error) {
      console.error('Error updating status:', error);
      alert('Failed to update status');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const getSeverityColor = (severity: number) => {
    if (severity >= 8) return 'text-red-600 bg-red-100';
    if (severity >= 5) return 'text-orange-600 bg-orange-100';
    return 'text-yellow-600 bg-yellow-100';
  };

  const getStatusColor = (status: string) => {
    if (status === 'resolved') return 'bg-green-100 text-green-700 border border-green-300';
    if (status === 'in_progress') return 'bg-blue-100 text-blue-700 border border-blue-300';
    return 'bg-red-100 text-red-700 border border-red-300';
  };

  const getStatusLabel = (status: string) => {
    if (status === 'resolved') return 'Resolved';
    if (status === 'in_progress') return 'In Progress';
    return 'Critical';
  };

  return (
    <div className="min-h-screen bg-gray-50 flex">
      {allocModalOpen && (
        <AllocationModal
          open={allocModalOpen}
          defaultAmount={allocDefaults.amount}
          currency={allocDefaults.currency}
          defaultTitle={allocDefaults.title}
          timelineDefault={allocDefaults.timeline}
          showTimeline={Boolean(allocDefaults.timeline)}
          onClose={() => { setAllocModalOpen(false); setPendingResolve(null); }}
          onAllocate={handleAllocateResolve}
        />
      )}
      {assignModalOpen && (
        <ContractorAssignModal
          open={assignModalOpen}
          issueId={assigningIssue}
          onClose={() => { setAssignModalOpen(false); setAssigningIssue(null); }}
          onAssigned={(c) => {
            alert(`Assigned to ${c?.company_name || c?.contractor_name}`);
            // refresh lists
            fetchCitizenReports();
          }}
        />
      )}
      {/* Sidebar */}
      <aside className="hidden md:flex flex-col py-6 h-screen w-64 bg-white border-r border-gray-200 fixed left-0 top-0 z-50">
        <div className="px-6 mb-8">
          <div className="flex items-center gap-2">
            <svg className="w-8 h-8 text-teal-600" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/>
            </svg>
            <span className="text-xl font-bold">
              <span className="text-teal-600">Win</span>
              <span className="text-orange-600">Guard</span>
            </span>
          </div>
        </div>
        
        <nav className="flex-1 px-3 space-y-1">
          <button 
            onClick={() => navigate('/')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z"/>
            </svg>
            <span className="font-medium">Dashboard</span>
          </button>
          <button 
            onClick={() => navigate('/stats')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM9 17H7v-7h2v7zm4 0h-2V7h2v10zm4 0h-2v-4h2v4z"/>
            </svg>
            <span>Statistics</span>
          </button>
          <button 
            onClick={() => navigate('/reports')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M19 3h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm2 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/>
            </svg>
            <span>Reports</span>
          </button>
          <button 
            onClick={() => navigate('/issues')}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-teal-600 font-bold bg-teal-50 border-l-4 border-teal-600 w-full text-left"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>
            </svg>
            <span>Issues</span>
          </button>
          <button 
            onClick={handleLogout}
            className="flex items-center gap-3 px-4 py-3 rounded-lg text-gray-700 hover:bg-gray-50 w-full text-left transition-colors"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z"/>
            </svg>
            <span>Logout</span>
          </button>
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 md:ml-64 min-h-screen pb-8">
        {/* Header */}
        <header className="bg-white border-b border-gray-200 sticky top-0 z-40">
          <div className="px-6 py-4">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-bold text-gray-900">Road Issues Management</h1>
                <p className="text-sm text-gray-600 mt-1">Manage and resolve reported issues</p>
              </div>
              <div className="flex items-center gap-2 bg-orange-50 px-4 py-2 rounded-full border border-orange-200">
                <svg className="w-4 h-4 text-orange-600" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>
                </svg>
                <span className="text-sm font-bold text-orange-700">
                  {issues.filter(i => i.status !== 'resolved').length} Active Issues
                </span>
              </div>
            </div>
          </div>
        </header>

        <div className="px-6 py-8">
          {loadingReports ? (
            <div className="flex items-center justify-center py-20">
              <div className="w-12 h-12 border-4 border-teal-600 border-t-transparent rounded-full animate-spin"></div>
            </div>
          ) : issues.length === 0 && citizenReports.length === 0 ? (
            <div className="bg-white rounded-xl shadow-sm p-12 text-center border border-gray-200">
              <svg className="w-16 h-16 text-gray-400 mx-auto mb-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>
              </svg>
              <h3 className="text-xl font-bold text-gray-900 mb-2">No Issues Found</h3>
              <p className="text-gray-600">All issues have been resolved!</p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Dashboard Issues */}
              {issues.map((issue) => (
                <div
                  key={issue.id}
                  className={`bg-white rounded-xl shadow-sm border-2 p-6 transition-all ${
                    issue.status === 'resolved' 
                      ? 'border-green-200 bg-green-50/30' 
                      : 'border-gray-200 hover:shadow-md'
                  }`}
                >
                  <div className="flex items-start gap-6">
                    {/* Issue Icon & Severity */}
                    <div className="flex flex-col items-center gap-2">
                      <div className={`w-16 h-16 rounded-xl flex items-center justify-center ${getSeverityColor(issue.severity)}`}>
                        <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24">
                          <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>
                        </svg>
                      </div>
                      <span className={`text-xs font-bold px-2 py-1 rounded-full ${getSeverityColor(issue.severity)}`}>
                        {issue.severity}/10
                      </span>
                    </div>

                    {/* Issue Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-4 mb-3">
                        <div>
                          <div className="flex items-center gap-3 mb-2">
                            <h3 className="text-xl font-bold text-gray-900 capitalize">{issue.type.replace('_', ' ')}</h3>
                            <span className={`px-3 py-1 rounded-full text-xs font-bold ${getStatusColor(issue.status)}`}>
                              {getStatusLabel(issue.status)}
                            </span>
                          </div>
                          <p className="text-gray-700 mb-3 leading-relaxed">{issue.description}</p>
                          
                          <div className="flex flex-wrap items-center gap-4 text-sm text-gray-600">
                            <span className="flex items-center gap-1">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                              </svg>
                              <span className="font-medium">{issue.latitude.toFixed(4)}, {issue.longitude.toFixed(4)}</span>
                            </span>
                            {issue.roadType && (
                              <span className="flex items-center gap-1 text-sm text-gray-500">
                                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/></svg>
                                <span className="font-medium">{issue.roadType}</span>
                              </span>
                            )}
                            <span className="flex items-center gap-1 text-sm text-gray-500">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
                              <span className="font-medium">{(issue as any).contractorName || 'Unassigned'}</span>
                            </span>
                            <span className="flex items-center gap-1">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z"/>
                              </svg>
                              <span className="font-medium">Reported {issue.reportedAt}</span>
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex flex-wrap items-center gap-3">
                        {/* Toggle Resolved Button */}
                        <button
                          onClick={() => handleToggleResolved(issue.id, issue.status)}
                          disabled={updatingId === issue.id}
                          className={`px-6 py-3 rounded-xl font-bold text-sm transition-all flex items-center gap-2 ${
                            issue.status === 'resolved'
                              ? 'bg-orange-600 text-white hover:bg-orange-700 shadow-md'
                              : 'bg-green-600 text-white hover:bg-green-700 shadow-md'
                          } disabled:opacity-50 disabled:cursor-not-allowed`}
                        >
                          {updatingId === issue.id ? (
                            <>
                              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                              <span>Updating...</span>
                            </>
                          ) : (
                            <>
                              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                                {issue.status === 'resolved' ? (
                                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/>
                                ) : (
                                  <path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"/>
                                )}
                              </svg>
                              <span>{issue.status === 'resolved' ? 'Mark as Unresolved' : 'Mark as Resolved'}</span>
                            </>
                          )}
                        </button>
                        {/* Assign Contractor Button */}
                        <button
                          onClick={() => { setAssigningIssue(issue.id); setAssignModalOpen(true); }}
                          className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700 transition-all shadow-md flex items-center gap-2"
                        >
                          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg>
                          Assign Contractor
                        </button>
                        
                        {/* Allocate Budget Button */}
                        <button
                          onClick={() => {
                            let defaultAmt = 0;
                            let defaultCur = 'USD';
                            if ((issue as any) && (issue as any).estimatedCost) {
                              defaultAmt = (issue as any).estimatedCost;
                              defaultCur = (issue as any).currency || 'USD';
                            }
                            const simulatedUSD = Math.round(convertCurrency(defaultAmt || 1000, defaultCur, 'USD'));
                            setAllocDefaults({ amount: simulatedUSD, currency: 'USD', title: (issue as any)?.description || `Issue ${issue.id}`, timeline: '' });
                            setPendingResolve({ issueId: issue.id, action: 'allocate' });
                            setAllocModalOpen(true);
                          }}
                          className="px-4 py-3 bg-yellow-500 text-white rounded-xl text-sm font-bold hover:bg-yellow-600 transition-all shadow-md flex items-center gap-2"
                        >
                          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
                          </svg>
                          Allocate Budget
                        </button>

                        {/* Status Update Dropdown */}
                        {issue.status !== 'resolved' && (
                          <select
                            value={issue.status}
                            onChange={(e) => handleUpdateStatus(issue.id, e.target.value as 'critical' | 'in_progress' | 'resolved')}
                            disabled={updatingId === issue.id}
                            className="px-4 py-3 border-2 border-gray-300 rounded-xl font-bold text-sm focus:border-teal-500 focus:ring-2 focus:ring-teal-200 disabled:opacity-50"
                          >
                            <option value="critical">Critical</option>
                            <option value="in_progress">In Progress</option>
                            <option value="resolved">Resolved</option>
                          </select>
                        )}

                        {/* View on Map */}
                        <button 
                          onClick={() => navigate('/')}
                          className="px-4 py-3 bg-gray-100 text-gray-700 rounded-xl text-sm font-bold hover:bg-gray-200 transition-colors flex items-center gap-2"
                        >
                          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                          </svg>
                          View on Map
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              
              {/* Citizen Reports */}
              {citizenReports.map((report) => (
                <div
                  key={`report-${report.report_id}`}
                  className={`bg-white rounded-xl shadow-sm border-2 p-6 transition-all ${
                    report.status === 'Resolved' 
                      ? 'border-green-200 bg-green-50/30' 
                      : 'border-purple-200 hover:shadow-md'
                  }`}
                >
                  <div className="flex items-start gap-6">
                    {/* Report Icon & Severity */}
                    <div className="flex flex-col items-center gap-2">
                      <div className={`w-16 h-16 rounded-xl flex items-center justify-center ${
                        report.severity >= 8 ? 'bg-red-100 text-red-600' : 
                        report.severity >= 5 ? 'bg-orange-100 text-orange-600' : 
                        'bg-yellow-100 text-yellow-600'
                      }`}>
                        <svg className="w-8 h-8" fill="currentColor" viewBox="0 0 24 24">
                          <path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/>
                        </svg>
                      </div>
                      <span className={`text-xs font-bold px-2 py-1 rounded-full ${
                        report.severity >= 8 ? 'bg-red-100 text-red-600' : 
                        report.severity >= 5 ? 'bg-orange-100 text-orange-600' : 
                        'bg-yellow-100 text-yellow-600'
                      }`}>
                        {report.severity}/10
                      </span>
                    </div>

                    {/* Report Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-4 mb-3">
                        <div>
                          <div className="flex items-center gap-3 mb-2">
                            <h3 className="text-xl font-bold text-gray-900">{report.category}</h3>
                            <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                              report.status === 'Resolved' 
                                ? 'bg-green-100 text-green-700 border border-green-300'
                                : 'bg-purple-100 text-purple-700 border border-purple-300'
                            }`}>
                              {report.status === 'Resolved' ? 'Resolved' : 'Citizen Report'}
                            </span>
                          </div>
                          <p className="text-gray-700 mb-3 leading-relaxed">{report.description}</p>
                          
                          <div className="flex flex-wrap items-center gap-4 text-sm text-gray-600">
                            <span className="flex items-center gap-1">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                              </svg>
                              <span className="font-medium">{report.latitude.toFixed(4)}, {report.longitude.toFixed(4)}</span>
                            </span>
                            <span className="flex items-center gap-1">
                              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z"/>
                              </svg>
                              <span className="font-medium">{new Date(report.created_at).toLocaleString()}</span>
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Photo Preview */}
                      {report.photo_url && (
                        <div className="mt-3 mb-3">
                          <img
                            src={`http://localhost:3000${report.photo_url}`}
                            alt="Report"
                            className="w-48 h-48 object-cover rounded-lg border-2 border-gray-200"
                          />
                        </div>
                      )}

                      {/* Action Buttons */}
                      <div className="flex flex-wrap items-center gap-3">
                        {report.status !== 'Resolved' && report.status !== 'In Progress' && (
                          <button
                            onClick={async () => {
                              setUpdatingId(report.report_id);
                              try {
                                const token = useAuthStore.getState().token;
                                const response = await fetch(`/api/reports/${report.report_id}/status`, {
                                  method: 'PATCH',
                                  headers: {
                                    'Content-Type': 'application/json',
                                    ...(token ? { Authorization: `Bearer ${token}` } : {})
                                  },
                                  body: JSON.stringify({ status: 'In Progress' })
                                });
                                if (response.ok) {
                                  updateIssueStatus(report.report_id + 10000, 'in_progress');
                                  fetchCitizenReports();
                                }
                              } finally {
                                setUpdatingId(null);
                              }
                            }}
                            disabled={updatingId === report.report_id}
                            className="px-4 py-3 bg-blue-600 text-white rounded-xl font-bold text-sm hover:bg-blue-700 shadow-md transition-all disabled:opacity-50"
                          >
                            ⚙️ Start Fixing
                          </button>
                        )}
                        {/* Resolve Button for Citizen Reports */}
                        <button
                          onClick={async () => {
                            setUpdatingId(report.report_id);
                            try {
                              const token = useAuthStore.getState().token;
                              const response = await fetch(`/api/reports/${report.report_id}/resolve`, {
                                method: 'PATCH',
                                headers: {
                                  'Authorization': `Bearer ${token}`
                                }
                              });
                              
                              if (response.ok) {
                                updateIssueStatus(report.report_id + 10000, 'resolved');
                                alert('✅ Report marked as resolved!\n\n' +
                                      '📢 Citizen has been notified via:\n' +
                                      '• Browser notification\n' +
                                      '• In-app alert\n' +
                                      '• Stats page update\n\n' +
                                      'The report will disappear from the map.');
                                
                                // Refresh the reports list
                                fetchCitizenReports();
                              } else {
                                throw new Error('Failed to resolve report');
                              }
                            } catch (error) {
                              console.error('Error resolving report:', error);
                              alert('❌ Failed to resolve report. Please try again.');
                            } finally {
                              setUpdatingId(null);
                            }
                          }}
                          disabled={updatingId === report.report_id || report.status === 'Resolved'}
                          className={`px-6 py-3 rounded-xl font-bold text-sm transition-all flex items-center gap-2 ${
                            report.status === 'Resolved'
                              ? 'bg-gray-300 text-gray-600 cursor-not-allowed'
                              : 'bg-green-600 text-white hover:bg-green-700 shadow-md'
                          } disabled:opacity-50`}
                        >
                          {updatingId === report.report_id ? (
                            <>
                              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                              <span>Resolving...</span>
                            </>
                          ) : (
                            <>
                              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                                <path d="M9 16.2L4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z"/>
                              </svg>
                              <span>{report.status === 'Resolved' ? 'Already Resolved' : 'Mark as Resolved'}</span>
                            </>
                          )}
                        </button>
                        
                        <button 
                          onClick={() => navigate('/reports')}
                          className="px-6 py-3 bg-teal-600 text-white rounded-xl text-sm font-bold hover:bg-teal-700 transition-all shadow-md flex items-center gap-2"
                        >
                          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                            <path d="M19 3h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1z"/>
                          </svg>
                          View Full Report
                        </button>
                        
                        <button 
                          onClick={() => navigate('/')}
                          className="px-4 py-3 bg-gray-100 text-gray-700 rounded-xl text-sm font-bold hover:bg-gray-200 transition-colors flex items-center gap-2"
                        >
                          <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
                          </svg>
                          View on Map
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
