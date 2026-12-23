const mongoose = require('mongoose');

const campaignConfigSchema = new mongoose.Schema({
  workspaceId: { type: String, required: true, unique: true },
  senderEmail: { type: String, required: true },
  gmailAppPassword: { type: String, required: true },
  senderPhone: { type: String, required: true },
  portfolioUrl: { type: String, default: '' },
  serviceNeeded: { type: String, enum: ['video-editing', 'thumbnail'], required: true },
  niche: { type: String, required: true },
  isRunning: { type: Boolean, default: false },
});

module.exports = mongoose.model('CampaignConfig', campaignConfigSchema);