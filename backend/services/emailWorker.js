const cron = require('node-cron');
const nodemailer = require('nodemailer');
const Lead = require('../models/Lead');
const CampaignConfig = require('../models/CampaignConfig');

// Sends a single email using the user's Gmail + 16-char App Password
async function sendEmailWithGmail({ senderEmail, gmailAppPassword, to, subject, text }) {
  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: senderEmail,
      pass: gmailAppPassword.replace(/\s+/g, ''), // Removes spaces if copied with spaces
    },
  });

  await transporter.sendMail({
    from: senderEmail,
    to,
    subject,
    text,
  });
}

// Start the automated background scheduler (runs every 5 minutes)
function startEmailScheduler() {
  cron.schedule(
    '*/5 * * * *',
    async () => {
      try {
        // Find all workspaces that currently have Auto-Sender turned ON
        const activeConfigs = await CampaignConfig.find({ isRunning: true });
        if (!activeConfigs.length) return;

        for (const config of activeConfigs) {
          try {
            // Grab the top-scoring pending lead for THIS workspace only
            const nextLead = await Lead.findOne({
              workspaceId: config.workspaceId,
              status: 'pending',
            }).sort({ needScore: -1 });

            if (!nextLead) {
              console.log(`📭 [${config.workspaceId}] No pending leads left to email.`);
              continue;
            }

            console.log(
              `📤 [${config.workspaceId}] Sending cold email to ${nextLead.channelName} (${nextLead.email})...`
            );

            await sendEmailWithGmail({
              senderEmail: config.senderEmail,
              gmailAppPassword: config.gmailAppPassword,
              to: nextLead.email,
              subject: nextLead.emailSubject,
              text: nextLead.emailBody,
            });

            // Update MongoDB document status to 'sent'
            nextLead.status = 'sent';
            nextLead.sentAt = new Date();
            await nextLead.save();

            console.log(`✅ [${config.workspaceId}] Sent to ${nextLead.channelName}!`);
          } catch (workspaceError) {
            // Isolate errors so one user's issue doesn't block the other
            console.error(
              `❌ [${config.workspaceId}] Automated email error:`,
              workspaceError.message
            );
          }
        }
      } catch (error) {
        console.error('❌ Automated email scheduler error:', error.message);
      }
    },
    { noOverlap: true }
  );

  console.log('⏰ Automated Email Scheduler initialized (checks every 5 mins).');
}

module.exports = { startEmailScheduler, sendEmailWithGmail };