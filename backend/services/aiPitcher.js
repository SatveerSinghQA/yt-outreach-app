const { GoogleGenAI } = require('@google/genai');
const { YoutubeTranscript } = require('youtube-transcript');

// Initialize Gemini client using GEMINI_API_KEY from .env
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Ordered fallback models (override primary via GEMINI_MODEL env var if needed)
const MODEL_CANDIDATES = [
  ...new Set(
    [
      process.env.GEMINI_MODEL,
      'gemini-3.5-flash-lite',
      'gemini-2.5-flash',
    ].filter(Boolean)
  ),
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err) {
  const status = err?.status || err?.statusCode || err?.code;
  const serialized = JSON.stringify({
    message: err?.message || '',
    status: err?.status || '',
    details: err?.details || '',
  });

  return (
    status === 503 ||
    status === 429 ||
    status === 500 ||
    serialized.includes('503') ||
    serialized.includes('429') ||
    serialized.includes('UNAVAILABLE') ||
    serialized.includes('overloaded') ||
    serialized.includes('high demand') ||
    serialized.includes('RESOURCE_EXHAUSTED')
  );
}

function extractJsonObject(rawText = '') {
  const cleaned = String(rawText)
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Invalid JSON returned by Gemini');
  }
}

function buildFallbackPitch({ lead, senderEmail, senderPhone, portfolioUrl }) {
  const latestTitle = lead.recentVideos?.[0]?.title || 'your recent uploads';
  const serviceLabel =
    lead.serviceNeeded === 'video-editing'
      ? 'video editing'
      : 'thumbnail design';

  const contactLines = [
    senderEmail ? `Email: ${senderEmail}` : null,
    senderPhone ? `Phone/WhatsApp: ${senderPhone}` : null,
    portfolioUrl ? `Portfolio: ${portfolioUrl}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    youtuberTaste:
      'Drafted with fallback template due to temporary AI high demand; review and personalize before sending.',
    emailSubject: `Quick ${serviceLabel} idea for ${lead.channelName}`,
    emailBody: [
      `Hi ${lead.channelName} team,`,
      '',
      `I caught "${latestTitle}" and really liked the direction of your channel. I help creators with ${serviceLabel} to save production time and keep retention/CTR steady.`,
      '',
      'Would you be open to seeing a quick sample tailored to your next upload? Let me know if you are not looking for help right now.',
      '',
      contactLines,
    ]
      .filter((line) => line !== null)
      .join('\n'),
  };
}

async function generateWithRetryAndFallback(prompt, fallbackContext) {
  let lastError = null;

  for (const model of MODEL_CANDIDATES) {
    const maxAttempts = 3;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
        });

        const text = response?.text;
        if (!text) {
          throw new Error(`Empty response from model ${model}`);
        }

        const parsed = extractJsonObject(text);
        if (!parsed.emailSubject || !parsed.emailBody) {
          throw new Error(`Incomplete pitch JSON from model ${model}`);
        }

        return {
          youtuberTaste: parsed.youtuberTaste || 'Creator style analyzed.',
          emailSubject: String(parsed.emailSubject).trim(),
          emailBody: String(parsed.emailBody).trim(),
        };
      } catch (err) {
        lastError = err;

        if (!isTransientError(err)) {
          break;
        }

        if (attempt < maxAttempts - 1) {
          const backoffMs =
            1200 * 2 ** attempt + Math.floor(Math.random() * 500);
          console.warn(
            `[aiPitcher] ${model} transient error (attempt ${attempt + 1}/${maxAttempts}), retrying in ${backoffMs}ms...`
          );
          await sleep(backoffMs);
        } else {
          console.warn(
            `[aiPitcher] ${model} exhausted retries, switching model if available.`
          );
        }
      }
    }
  }

  console.error(
    '[aiPitcher] All Gemini attempts failed; using fallback draft:',
    lastError?.message || lastError
  );
  return buildFallbackPitch(fallbackContext);
}

// Helper: Safely fetch a snippet of the creator's latest video transcript
async function getTranscriptSnippet(videoId) {
  try {
    const transcriptItems = await YoutubeTranscript.fetchTranscript(videoId);
    const fullText = transcriptItems.map((t) => t.text).join(' ');
    // Keep first ~1,200 characters so the prompt stays fast and within free limits
    return fullText.slice(0, 1200);
  } catch {
    // Some videos have captions disabled—fallback gracefully to video titles
    return 'Transcript unavailable; rely on recent video titles and channel style.';
  }
}

// Main function: Analyze YouTuber's taste & generate a custom cold pitch
async function analyzeAndDraftPitch({
  lead,
  senderEmail,
  senderPhone,
  portfolioUrl,
}) {
  const latestVideo = lead.recentVideos?.[0];
  const transcriptSnippet = latestVideo?.videoId
    ? await getTranscriptSnippet(latestVideo.videoId)
    : 'Transcript unavailable; rely on recent video titles and channel style.';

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

  return generateWithRetryAndFallback(prompt, {
    lead,
    senderEmail,
    senderPhone,
    portfolioUrl,
  });
}

module.exports = { analyzeAndDraftPitch };