const { GoogleGenAI } = require('@google/genai');
const { YoutubeTranscript } = require('youtube-transcript');

// Initialize Gemini client using GEMINI_API_KEY from .env
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Helper: Safely fetch a snippet of the creator's latest video transcript
async function getTranscriptSnippet(videoId) {
  try {
    const transcriptItems = await YoutubeTranscript.fetchTranscript(videoId);
    const fullText = transcriptItems.map((t) => t.text).join(' ');
    // Keep first ~1,200 characters so the prompt stays fast and within free limits
    return fullText.slice(0, 1200);
  } catch (err) {
    // Some videos have captions disabled—fallback gracefully to video titles
    return 'Transcript unavailable; rely on recent video titles and channel style.';
  }
}

// Main function: Analyze YouTuber's taste & generate a custom cold pitch
async function analyzeAndDraftPitch({ lead, senderEmail, senderPhone, portfolioUrl }) {
  const latestVideo = lead.recentVideos?.[0];
  const transcriptSnippet = latestVideo
    ? await getTranscriptSnippet(latestVideo.videoId)
    : '';

  const recentTitles = (lead.recentVideos || [])
    .map((v, i) => `${i + 1}. "${v.title}" (${v.views} views)`)
    .join('\n');

  const serviceDescription =
    lead.serviceNeeded === 'video-editing'
      ? 'high-retention YouTube video editing (matching their exact pacing, cuts, and storytelling style)'
      : 'high-CTR custom YouTube thumbnail design (matching their visual branding and boosting click-through rate)';

  const prompt = `
You are an expert outreach strategist for creative freelancers.
Analyze this YouTube creator's style ("taste") and write a short, natural, hyper-personalized cold email pitching ${serviceDescription}.

CREATOR DETAILS:
- Channel Name: ${lead.channelName}
- Subscribers: ${lead.subscriberCount}
- Recent Videos:
${recentTitles}
- Latest Video Transcript Excerpt:
"${transcriptSnippet}"

SENDER DETAILS (Include naturally in sign-off):
- Email: ${senderEmail}
- Phone / WhatsApp: ${senderPhone}
- Portfolio Link: ${portfolioUrl || 'Available on request'}

RULES:
1. Reference ONE specific detail from their recent video title or transcript so they know this isn't spam.
2. Match their channel's tone (casual for gaming/vlogs, sharp for tech/finance, energetic for entertainment).
3. Keep the email body under 130 words—punchy, respectful, zero cheesy sales clichés.
4. End with a low-friction question and include a brief opt-out line ("Let me know if you're not looking for help right now.").
5. Return ONLY valid JSON in this exact format (no markdown code fences):
{
  "youtuberTaste": "1-2 sentence summary of their content style, pacing, and audience vibe",
  "emailSubject": "Short, natural subject line",
  "emailBody": "The complete email text ready to send"
}
`;

  const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: prompt,
  });

  // Clean response in case markdown backticks are returned
  const rawText = response.text.replace(/```json|```/g, '').trim();
  const parsed = JSON.parse(rawText);

  return {
    youtuberTaste: parsed.youtuberTaste,
    emailSubject: parsed.emailSubject,
    emailBody: parsed.emailBody,
  };
}

module.exports = { analyzeAndDraftPitch };