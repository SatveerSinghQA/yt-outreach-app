const mongoose = require('mongoose');

// A Schema defines what fields each YouTuber document will have
const leadSchema = new mongoose.Schema({
  workspaceId: { type: String, required: true, index: true },
  channelId: { type: String, required: true, unique: true }, // Prevents emailing the same YouTuber twice!
  channelName: { type: String, required: true },
  subscriberCount: Number,
  email: { type: String, required: true },
  
  // Service & AI Analysis
  serviceNeeded: { type: String, enum: ['video-editing', 'thumbnail'], required: true },
  needScore: Number, // 1 to 100 score of how badly they need help
  youtuberTaste: String, // AI summary of their editing/thumbnail style
  
  // The Generated Email
  emailSubject: String,
  emailBody: String,
  
  // Tracking Status (so our background timer knows who to email next)
  // Inside your leadSchema in backend/models/Lead.js:
status: {
  type: String,
  enum: ['pending', 'sent', 'replied', 'booked', 'ignored'],
  default: 'pending',
},
notes: {
  type: String,
  default: '',
},
sentAt: {
  type: Date,
  default: null,
},
  sentAt: Date
}, { timestamps: true }); // Automatically adds 'createdAt' and 'updatedAt' dates!

leadSchema.index({ workspaceId: 1, channelId: 1 }, { unique: true });

// 'Lead' becomes a collection named 'leads' in your MongoDB Atlas dashboard
module.exports = mongoose.model('Lead', leadSchema);