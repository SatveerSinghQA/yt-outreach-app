const axios = require('axios');

const YT_BASE = 'https://www.googleapis.com/youtube/v3';

// Helper: Extract an email address from channel description text
function extractEmail(text) {
  if (!text) return null;
  const match = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0].toLowerCase() : null;
}

// Helper: Normalize optional numeric subscriber bounds
function normalizeSubBound(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

// Main function: Find channels in a niche, filter by subscriber range, and score their need
async function findYouTubeLeads({
  niche,
  serviceNeeded,
  maxResults = 15,
  minSubscribers = 5000,
  maxSubscribers = 300000,
}) {
  const apiKey = process.env.YOUTUBE_API_KEY;
  const minSubs = normalizeSubBound(minSubscribers, 0);
  const maxSubs = normalizeSubBound(maxSubscribers, Infinity);

  // 1. Search for recent videos in the chosen niche to discover active creators
  const searchRes = await axios.get(`${YT_BASE}/search`, {
    params: {
      part: 'snippet',
      q: niche,
      type: 'video',
      order: 'date',
      maxResults,
      key: apiKey,
    },
  });

  // Collect unique channel IDs
  const channelIds = [
    ...new Set(
      (searchRes.data.items || [])
        .map((item) => item.snippet?.channelId)
        .filter(Boolean)
    ),
  ];

  if (channelIds.length === 0) return [];

  // 2. Fetch full channel details (description, subscriberCount, uploads playlist)
  const channelsRes = await axios.get(`${YT_BASE}/channels`, {
    params: {
      part: 'snippet,statistics,contentDetails',
      id: channelIds.join(','),
      key: apiKey,
    },
  });

  const qualifiedLeads = [];

  for (const channel of channelsRes.data.items || []) {
    const isHidden = channel.statistics?.hiddenSubscriberCount === true;
    const subs = parseInt(channel.statistics?.subscriberCount || '0', 10);
    const description = channel.snippet?.description || '';
    const email = extractEmail(description);

    // Filter: Must have a public email, visible subscriber count, and match custom range
    if (!email || isHidden) continue;
    if (subs < minSubs || subs > maxSubs) continue;

    // 3. Grab their last 5 uploaded videos to calculate "Need Score"
    const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsPlaylistId) continue;

    const playlistRes = await axios.get(`${YT_BASE}/playlistItems`, {
      params: {
        part: 'snippet,contentDetails',
        playlistId: uploadsPlaylistId,
        maxResults: 5,
        key: apiKey,
      },
    });

    const recentVideos = playlistRes.data.items || [];
    if (recentVideos.length < 2) continue;

    // Fetch stats for those 5 videos
    const videoIds = recentVideos
      .map((v) => v.contentDetails?.videoId)
      .filter(Boolean)
      .join(',');
    if (!videoIds) continue;

    const statsRes = await axios.get(`${YT_BASE}/videos`, {
      params: {
        part: 'statistics,snippet',
        id: videoIds,
        key: apiKey,
      },
    });

    const videosData = statsRes.data.items || [];
    if (videosData.length === 0) continue;

    const avgViews =
      videosData.reduce((sum, v) => sum + parseInt(v.statistics?.viewCount || '0', 10), 0) /
      videosData.length;

    // Calculate average days between uploads
    const dates = videosData.map((v) => new Date(v.snippet.publishedAt).getTime());
    const avgGapDays =
      dates.length > 1
        ? (Math.max(...dates) - Math.min(...dates)) / (1000 * 60 * 60 * 24) / (dates.length - 1)
        : 7;

    // 4. Compute Need Score (1 - 100)
    let needScore = 50;
    if (serviceNeeded === 'video-editing') {
      // Slower/inconsistent upload schedule = high editing bottleneck
      if (avgGapDays > 14) needScore += 35;
      else if (avgGapDays > 7) needScore += 20;
      if (subs > 0 && avgViews > subs * 0.25) needScore += 10;
    } else if (serviceNeeded === 'thumbnail') {
      // Low view-to-sub ratio = strong signal thumbnails need better CTR
      const viewRatio = subs > 0 ? avgViews / subs : 0;
      if (viewRatio < 0.08) needScore += 40;
      else if (viewRatio < 0.18) needScore += 25;
    }

    needScore = Math.min(needScore, 99);

    qualifiedLeads.push({
      channelId: channel.id,
      channelName: channel.snippet.title,
      subscriberCount: subs,
      email,
      serviceNeeded,
      needScore,
      recentVideos: videosData.map((v) => ({
        videoId: v.id,
        title: v.snippet.title,
        views: v.statistics?.viewCount,
        thumbnailUrl: v.snippet.thumbnails?.high?.url,
      })),
    });
  }

  // Sort highest Need Score first
  return qualifiedLeads.sort((a, b) => b.needScore - a.needScore);
}

module.exports = { findYouTubeLeads };