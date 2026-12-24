import { useState, useEffect } from 'react';
import axios from 'axios';
import { Send, Search, Play, Pause, Sparkles, Mail, CheckCircle2, Clock } from 'lucide-react';
import './App.css';

const rawBase = import.meta.env.VITE_API_BASE || 'https://yt-outreach-app.onrender.com/api/outreach';
const API_BASE = rawBase.replace(/\/+$/, '');

const NICHE_PRESETS = [
  { label: 'Tech & Gadgets', query: 'tech reviews' },
  { label: 'Personal Finance', query: 'personal finance' },
  { label: 'Gaming', query: 'gaming channel' },
  { label: 'Fitness & Health', query: 'fitness workout vlog' },
  { label: 'Vlogs & Lifestyle', query: 'lifestyle vlog' },
  { label: 'Education & Tutorials', query: 'educational tutorials' },
  { label: 'Business & SaaS', query: 'business startup tips' },
  { label: 'Entertainment', query: 'comedy commentary' },
];

const SUB_PRESETS = [
  { label: '1k – 10k', min: 1000, max: 10000 },
  { label: '5k – 50k', min: 5000, max: 50000 },
  { label: '10k – 100k', min: 10000, max: 100000 },
  { label: '50k – 300k', min: 50000, max: 300000 },
];

export default function App() {
  const [minSubscribers, setMinSubscribers] = useState(5000);
  const [maxSubscribers, setMaxSubscribers] = useState(300000);

  const [workspaceId, setWorkspaceId] = useState(
    new URLSearchParams(window.location.search).get('ws') || 'satveer'
  );
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'sent'
  const [isCustomNiche, setIsCustomNiche] = useState(false);
  const [form, setForm] = useState({
    senderEmail: '',
    gmailAppPassword: '',
    senderPhone: '',
    portfolioUrl: '',
    serviceNeeded: 'video-editing',
    niche: '',
  });

  const [leads, setLeads] = useState([]);
  const [isRunning, setIsRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [selectedLead, setSelectedLead] = useState(null);
  const [editDraft, setEditDraft] = useState({
    emailSubject: '',
    emailBody: '',
    notes: '',
  });
  const [savingDraft, setSavingDraft] = useState(false);

  const apiConfig = {
    headers: { 'x-workspace-id': workspaceId },
  };

  // Switch between Satveer and Brother workspaces
  const handleSwitchWorkspace = (ws) => {
    setWorkspaceId(ws);
    setSelectedLead(null);
    setActiveTab('all');
    setStatusMsg('');
    const url = new URL(window.location.href);
    url.searchParams.set('ws', ws);
    window.history.replaceState({}, '', url);
  };

  // Fetch leads and automation state from backend for the active workspace
  const fetchDashboard = async () => {
    try {
      const res = await axios.get(`${API_BASE}/dashboard`, apiConfig);
      setLeads(res.data.leads || []);
      setIsRunning(res.data.isRunning || false);
    } catch (err) {
      console.error('Failed to load dashboard:', err);
    }
  };

  // Reload whenever workspace changes, and auto-refresh every 15 seconds
  useEffect(() => {
    fetchDashboard();
    const interval = setInterval(fetchDashboard, 15000);
    return () => clearInterval(interval);
  }, [workspaceId]);

  // Sync editable draft fields whenever a different lead is selected
  useEffect(() => {
    if (selectedLead) {
      setEditDraft({
        emailSubject: selectedLead.emailSubject || '',
        emailBody: selectedLead.emailBody || '',
        notes: selectedLead.notes || '',
      });
    }
  }, [selectedLead?._id]);

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  // Discover creators + generate Gemini AI pitches
  const handleDiscover = async (e) => {
    e.preventDefault();

    const parsedMin = minSubscribers === '' ? 0 : Number(minSubscribers);
    const parsedMax = maxSubscribers === '' ? null : Number(maxSubscribers);

    if (parsedMax !== null && parsedMin > parsedMax) {
      setStatusMsg('❌ Min subscribers cannot be greater than max subscribers.');
      return;
    }

    setLoading(true);
    setStatusMsg('🔍 Scanning YouTube channels & drafting personalized pitches with Gemini AI...');

    try {
      const payload = {
        ...form,
        minSubscribers: parsedMin,
        maxSubscribers: parsedMax,
      };
      const res = await axios.post(`${API_BASE}/discover`, payload, apiConfig);
      setStatusMsg(`✅ ${res.data.message}`);
      await fetchDashboard();
    } catch (err) {
      setStatusMsg(`❌ Error: ${err.response?.data?.error || err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Toggle automated 5-minute drip sender for the active workspace
  const handleToggleAutomation = async () => {
    try {
      const res = await axios.post(
        `${API_BASE}/toggle`,
        { isRunning: !isRunning },
        apiConfig
      );
      setIsRunning(res.data.isRunning);
      setStatusMsg(
        res.data.isRunning
          ? '🚀 Automation STARTED! Sending 1 tailored email every 5 minutes.'
          : '⏸️ Automation PAUSED.'
      );
    } catch (err) {
      setStatusMsg(`❌ Error: ${err.response?.data?.error || err.message}`);
    }
  };

  // Manually update lead status (pending, sent, replied, booked, ignored)
  const handleStatusChange = async (e, lead, nextStatus) => {
    e.stopPropagation();
    try {
      const res = await axios.patch(
        `${API_BASE}/leads/${lead._id}/status`,
        { status: nextStatus },
        apiConfig
      );
      const updatedLead = res.data.lead;
      setLeads((prev) => prev.map((item) => (item._id === lead._id ? updatedLead : item)));
      if (selectedLead?._id === lead._id) {
        setSelectedLead(updatedLead);
      }
      setStatusMsg(`✅ Updated ${lead.channelName} to "${nextStatus}".`);
    } catch (err) {
      setStatusMsg(`❌ Error: ${err.response?.data?.error || err.message}`);
    }
  };

  // Save edited subject, email body, and internal notes
  const handleSaveLeadEdits = async () => {
    if (!selectedLead) return;
    setSavingDraft(true);
    try {
      const res = await axios.patch(
        `${API_BASE}/leads/${selectedLead._id}`,
        editDraft,
        apiConfig
      );
      const updatedLead = res.data.lead;
      setLeads((prev) => prev.map((item) => (item._id === updatedLead._id ? updatedLead : item)));
      setSelectedLead(updatedLead);
      setStatusMsg(`💾 Saved changes for ${updatedLead.channelName}.`);
    } catch (err) {
      setStatusMsg(`❌ Error: ${err.response?.data?.error || err.message}`);
    } finally {
      setSavingDraft(false);
    }
  };

  // Delete a lead from the active workspace
  const handleDeleteLead = async (e, lead) => {
    e.stopPropagation();
    try {
      await axios.delete(`${API_BASE}/leads/${lead._id}`, apiConfig);
      setLeads((prev) => prev.filter((item) => item._id !== lead._id));
      if (selectedLead?._id === lead._id) {
        setSelectedLead(null);
      }
      setStatusMsg(`🗑️ Removed ${lead.channelName} from ${workspaceId} workspace.`);
    } catch (err) {
      setStatusMsg(`❌ Error: ${err.response?.data?.error || err.message}`);
    }
  };

  const pendingLeads = leads.filter((l) => l.status === 'pending');
  const sentLeads = leads.filter((l) =>
    ['sent', 'replied', 'booked'].includes(l.status)
  );
  const pendingCount = pendingLeads.length;
  const sentCount = sentLeads.length;
  const visibleLeads = activeTab === 'sent' ? sentLeads : leads;

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1>YouTube AI Cold Outreach</h1>
          <p className="subtitle">Find creators who need your skills, analyze their style, and pitch automatically</p>

          <div className="niche-badges" style={{ marginTop: '10px', marginBottom: 0 }}>
            {['satveer', 'brother'].map((ws) => (
              <button
                key={ws}
                type="button"
                className={`niche-badge ${workspaceId === ws ? 'active' : ''}`}
                onClick={() => handleSwitchWorkspace(ws)}
              >
                {ws === 'satveer' ? 'Satveer Workspace' : 'Brother Workspace'}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={handleToggleAutomation}
          className={`toggle-btn ${isRunning ? 'running' : 'paused'}`}
        >
          {isRunning ? <><Pause size={18} /> Pause Auto-Sender</> : <><Play size={18} /> Start Auto-Sender</>}
        </button>
      </header>

      {/* Stats Bar */}
      <div className="stats-grid">
        <div className="stat-card">
          <span>Total Leads Found</span>
          <strong>{leads.length}</strong>
        </div>
        <div className="stat-card">
          <span>Queued (Pending)</span>
          <strong>{pendingCount}</strong>
        </div>
        <div className="stat-card">
          <span>Emails Sent</span>
          <strong>{sentCount}</strong>
        </div>
        <div className="stat-card">
          <span>Sender Status</span>
          <strong className={isRunning ? 'text-green' : 'text-amber'}>
            {isRunning ? 'Active (Every 5m)' : 'Paused'}
          </strong>
        </div>
      </div>

      <div className="main-grid">
        {/* Left: Configuration & Lead Discovery Form */}
        <form className="card form-card" onSubmit={handleDiscover}>
          <h2><Sparkles size={20} /> Campaign Setup & Lead Finder</h2>

          <label>Your Gmail Address</label>
          <input
            type="email"
            name="senderEmail"
            placeholder="you@gmail.com"
            value={form.senderEmail}
            onChange={handleChange}
            required
          />

          <label>Gmail 16-Character App Password</label>
          <input
            type="password"
            name="gmailAppPassword"
            placeholder="abcd efgh ijkl mnop"
            value={form.gmailAppPassword}
            onChange={handleChange}
            required
          />

          <label>Your Phone / WhatsApp Number</label>
          <input
            type="text"
            name="senderPhone"
            placeholder="+91 98765 43210"
            value={form.senderPhone}
            onChange={handleChange}
            required
          />

          <label>Portfolio Link (Optional)</label>
          <input
            type="url"
            name="portfolioUrl"
            placeholder="https://yourportfolio.com"
            value={form.portfolioUrl}
            onChange={handleChange}
          />

          <label>Service You Are Pitching</label>
          <select name="serviceNeeded" value={form.serviceNeeded} onChange={handleChange}>
            <option value="video-editing">Video Editing</option>
            <option value="thumbnail">Thumbnail Design</option>
          </select>

          <label>Subscriber Range Filter</label>
          <div className="niche-badges" style={{ marginBottom: '8px' }}>
            {SUB_PRESETS.map((preset) => {
              const isActive =
                Number(minSubscribers) === preset.min &&
                Number(maxSubscribers) === preset.max;
              return (
                <button
                  type="button"
                  key={preset.label}
                  className={`niche-badge ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    setMinSubscribers(preset.min);
                    setMaxSubscribers(preset.max);
                  }}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={{ fontSize: '0.8rem' }}>Min Subscribers</label>
              <input
                type="number"
                min="0"
                step="100"
                placeholder="e.g., 1000"
                value={minSubscribers}
                onChange={(e) => setMinSubscribers(e.target.value)}
              />
            </div>
            <div>
              <label style={{ fontSize: '0.8rem' }}>Max Subscribers</label>
              <input
                type="number"
                min="0"
                step="100"
                placeholder="e.g., 50000"
                value={maxSubscribers}
                onChange={(e) => setMaxSubscribers(e.target.value)}
              />
            </div>
          </div>

          <label>Target YouTube Niche</label>
          <div className="niche-badges">
            {NICHE_PRESETS.map((preset) => {
              const isActive = !isCustomNiche && form.niche === preset.query;
              return (
                <button
                  type="button"
                  key={preset.label}
                  className={`niche-badge ${isActive ? 'active' : ''}`}
                  onClick={() => {
                    setIsCustomNiche(false);
                    setForm({ ...form, niche: preset.query });
                  }}
                >
                  {preset.label}
                </button>
              );
            })}

            <button
              type="button"
              className={`niche-badge custom-badge ${isCustomNiche ? 'active' : ''}`}
              onClick={() => {
                setIsCustomNiche(true);
                setForm({ ...form, niche: '' });
              }}
            >
              + Custom
            </button>
          </div>

          {isCustomNiche && (
            <input
              type="text"
              name="niche"
              placeholder="Type any custom niche (e.g., woodworking, anime essays)"
              value={form.niche}
              onChange={handleChange}
              required
            />
          )}

          <button type="submit" className="primary-btn" disabled={loading}>
            <Search size={18} />
            {loading ? 'Analyzing YouTubers...' : 'Find Leads & Draft AI Emails'}
          </button>

          {statusMsg && <div className="status-banner">{statusMsg}</div>}
        </form>

        {/* Right: Discovered Leads, Sent History & Pitch/Notes Editor */}
        <div className="card leads-card">
          <div className="leads-header">
            <h2>
              <Mail size={20} /> YouTube Leads ({visibleLeads.length})
            </h2>

            <div className="niche-badges" style={{ marginBottom: 0 }}>
              <button
                type="button"
                className={`niche-badge ${activeTab === 'all' ? 'active' : ''}`}
                onClick={() => setActiveTab('all')}
              >
                All ({leads.length})
              </button>
              <button
                type="button"
                className={`niche-badge ${activeTab === 'sent' ? 'active' : ''}`}
                onClick={() => setActiveTab('sent')}
              >
                Sent ({sentCount})
              </button>
            </div>
          </div>

          {visibleLeads.length === 0 ? (
            <p className="empty-state">
              {activeTab === 'sent'
                ? 'No sent emails recorded yet in this workspace.'
                : 'No leads yet. Enter your niche on the left and click "Find Leads & Draft AI Emails".'}
            </p>
          ) : (
            <div className="leads-list">
              {visibleLeads.map((lead) => (
                <div
                  key={lead._id}
                  className={`lead-item ${selectedLead?._id === lead._id ? 'selected' : ''}`}
                  onClick={() => setSelectedLead(lead)}
                >
                  <div className="lead-top">
                    <div>
                      <strong>{lead.channelName}</strong>
                      <span className="subs">
                        {lead.subscriberCount.toLocaleString()} subs • {lead.email}
                        {lead.sentAt && ` • Sent ${new Date(lead.sentAt).toLocaleString()}`}
                      </span>
                    </div>
                    <div className="badges">
                      <span className="score-badge">Need: {lead.needScore}/100</span>
                      <span className={`status-badge ${lead.status}`}>
                        {lead.status === 'pending' ? (
                          <><Clock size={14} /> Pending</>
                        ) : (
                          <><CheckCircle2 size={14} /> {lead.status}</>
                        )}
                      </span>
                    </div>
                  </div>

                  <p className="taste-preview"><strong>Style:</strong> {lead.youtuberTaste}</p>

                  <div className="lead-actions" onClick={(e) => e.stopPropagation()}>
                    <select
                      value={lead.status}
                      onChange={(e) => handleStatusChange(e, lead, e.target.value)}
                      className="status-select"
                    >
                      <option value="pending">Pending</option>
                      <option value="sent">Sent</option>
                      <option value="replied">Replied</option>
                      <option value="booked">Booked</option>
                      <option value="ignored">Ignored</option>
                    </select>
                    <button
                      type="button"
                      className="niche-badge custom-badge"
                      onClick={(e) => handleDeleteLead(e, lead)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Editable Pitch & Notes Box */}
          {selectedLead && (
            <div className="pitch-preview">
              <h3><Send size={16} /> Edit Pitch & Notes for {selectedLead.channelName}</h3>

              <label>Subject</label>
              <input
                type="text"
                value={editDraft.emailSubject}
                onChange={(e) => setEditDraft({ ...editDraft, emailSubject: e.target.value })}
              />

              <label>Email Body</label>
              <textarea
                rows={7}
                value={editDraft.emailBody}
                onChange={(e) => setEditDraft({ ...editDraft, emailBody: e.target.value })}
              />

              <label>Internal Notes</label>
              <textarea
                rows={2}
                placeholder="e.g., Replied asking for rate card, follow up Friday..."
                value={editDraft.notes}
                onChange={(e) => setEditDraft({ ...editDraft, notes: e.target.value })}
              />

              <button
                type="button"
                className="primary-btn"
                style={{ marginTop: '10px' }}
                onClick={handleSaveLeadEdits}
                disabled={savingDraft}
              >
                {savingDraft ? 'Saving...' : 'Save Pitch & Notes'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}