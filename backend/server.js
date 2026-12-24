require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./db');
const Lead = require('./models/Lead');
const CampaignConfig = require('./models/CampaignConfig');
const { findYouTubeLeads } = require('./services/youtubeFinder');
const { analyzeAndDraftPitch } = require('./services/aiPitcher');
const { startEmailScheduler } = require('./services/emailWorker');

const app = express();

// Allow local Vite dev server and deployed Vercel frontend
const allowedOrigins = [
  'http://localhost:5173',
  'https://yt-outreach-app.vercel.app',
  process.env.FRONTEND_URL?.replace(/\/+$/, ''),
].filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    console.warn(`Blocked by CORS: ${origin}`);
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'x-workspace-id'],
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
// Reuse the exact same corsOptions for preflight OPTIONS requests
// app.options('*', cors(corsOptions));

app.use(express.json());

connectDB();
startEmailScheduler();

// Helper: reads the workspace label sent by the frontend
function getWorkspaceId(req) {
  return req.headers['x-workspace-id'] || req.query.workspaceId || 'satveer';
}

// Health check route (useful for Render uptime checks)
app.get('/health', (req, res) => {
  res.json({ ok: true });
});

// 1. Save settings & Discover + Analyze new YouTube leads
app.post('/api/outreach/discover', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    const {
  senderEmail,
  gmailAppPassword,
  senderPhone,
  portfolioUrl,
  serviceNeeded,
  niche,
  minSubscribers = 5000,
  maxSubscribers = 300000,
} = req.body;



    // Save or update ONLY this workspace's campaign config in MongoDB
    await CampaignConfig.findOneAndUpdate(
      { workspaceId },
      {
        workspaceId,
        senderEmail,
        gmailAppPassword,
        senderPhone,
        portfolioUrl,
        serviceNeeded,
        niche,
      },
      { upsert: true, new: true }
    );

    // Find YouTubers who need this service
      const rawLeads = await findYouTubeLeads({
    niche,
    serviceNeeded,
    maxResults: 15,
    minSubscribers,
    maxSubscribers,
  });
    // const rawLeads = await findYouTubeLeads({ niche, serviceNeeded, maxResults: 15 });
    const savedLeads = [];

    for (const item of rawLeads) {
      // Skip if this channel already exists in THIS workspace
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const exists = await Lead.findOne({ workspaceId, channelId: item.channelId });
      if (exists) continue;

      // Analyze YouTuber taste & write custom email via Gemini
      const pitch = await analyzeAndDraftPitch({
        lead: item,
        senderEmail,
        senderPhone,
        portfolioUrl,
      });

      const newLead = await Lead.create({
        workspaceId,
        channelId: item.channelId,
        channelName: item.channelName,
        subscriberCount: item.subscriberCount,
        email: item.email,
        serviceNeeded: item.serviceNeeded,
        needScore: item.needScore,
        youtuberTaste: pitch.youtuberTaste,
        emailSubject: pitch.emailSubject,
        emailBody: pitch.emailBody,
        status: 'pending',
        sentAt: null,
      });

      savedLeads.push(newLead);
    }

    res.json({
      message: `Found and drafted pitches for ${savedLeads.length} new YouTubers!`,
      leads: savedLeads,
    });
  } catch (error) {
    console.error('Discovery error:', error.message);
    res.status(500).json({ error: error.message });
  }
});

// 2. Start or Pause the automated background emailer for THIS workspace
app.post('/api/outreach/toggle', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    const { isRunning } = req.body;
    const config = await CampaignConfig.findOneAndUpdate(
      { workspaceId },
      { isRunning },
      { new: true }
    );
    res.json({ isRunning: config?.isRunning || false });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 2b. Manually update lead status (scoped to workspace)
app.patch('/api/outreach/leads/:id/status', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    const { status } = req.body;

    const allowedStatuses = ['pending', 'sent', 'replied', 'booked', 'ignored'];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const updateData = { status };
    if (status === 'sent') {
      updateData.sentAt = new Date();
    } else if (status === 'pending') {
      updateData.sentAt = null;
    }

    const updated = await Lead.findOneAndUpdate(
      { _id: req.params.id, workspaceId },
      updateData,
      { new: true }
    );

    if (!updated) {
      return res.status(404).json({ error: 'Lead not found in this workspace' });
    }

    res.json({ lead: updated });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 2c. Delete a lead (scoped to workspace)
app.delete('/api/outreach/leads/:id', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    const deleted = await Lead.findOneAndDelete({ _id: req.params.id, workspaceId });
    if (!deleted) {
      return res.status(404).json({ error: 'Lead not found in this workspace' });
    }
    res.json({ deletedId: req.params.id });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 2d. Save edited pitch (subject/body) and notes for a lead
app.patch('/api/outreach/leads/:id', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    const { emailSubject, emailBody, notes } = req.body;

    const updated = await Lead.findOneAndUpdate(
      { _id: req.params.id, workspaceId },
      { emailSubject, emailBody, notes },
      { new: true }
    );

    if (!updated) {
      return res.status(404).json({ error: 'Lead not found in this workspace' });
    }

    res.json({ lead: updated });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 3. Get all leads & current status for THIS workspace's dashboard
app.get('/api/outreach/dashboard', async (req, res) => {
  try {
    const workspaceId = getWorkspaceId(req);
    const leads = await Lead.find({ workspaceId }).sort({ createdAt: -1 });
    const config = await CampaignConfig.findOne({ workspaceId });
    res.json({
      leads,
      isRunning: config?.isRunning || false,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));