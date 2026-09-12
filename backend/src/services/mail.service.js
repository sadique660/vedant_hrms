'use strict';

const nodemailer = require('nodemailer');
const env = require('../config/env');
const logger = require('../utils/logger');

let transporter = null;

function getTransporter() {
  if (!env.mail.enabled) return null;
  if (transporter) return transporter;

  transporter = nodemailer.createTransport({
    host: env.mail.host,
    port: env.mail.port,
    secure: env.mail.secure,
    auth: env.mail.user ? { user: env.mail.user, pass: env.mail.password } : undefined,

    /*
     * Fail fast when the SMTP host cannot be reached.
     *
     * Nodemailer waits two minutes to connect and ten on a quiet socket, and
     * creating an employee sends the welcome mail before it answers - so a host
     * that simply never accepts the connection (a blocked egress port, say)
     * left the form spinning on "Creating..." for two minutes. Long enough that
     * people click again and get a duplicate employee, which is a worse outcome
     * than an undelivered email.
     *
     * The account is still created and the temporary password comes back in the
     * response, so failing early costs nothing but the email.
     */
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 20_000,
  });

  return transporter;
}

/** Strips tags for the plain-text part of a message. */
function toPlainText(html) {
  return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Splits "Name <address>" into the parts Brevo's API wants separately. */
function senderParts() {
  const email = env.mail.fromEmail;
  if (email) return { name: env.mail.fromName, email };

  // Fall back to parsing whatever `from` was assembled from.
  const match = /^(.*?)\s*<([^>]+)>$/.exec(env.mail.from || '');
  return match
    ? { name: match[1].replace(/^"|"$/g, '') || env.appName, email: match[2] }
    : { name: env.appName, email: env.mail.from };
}

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

/**
 * Sends through Brevo's HTTP API.
 *
 * Same contract as the SMTP path: never throws, reports why it failed. The
 * timeout matters as much here as it does there — this runs before employee
 * creation answers, and a hung request would freeze the form again.
 */
async function sendViaBrevo({ to, subject, html, text }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: {
        'api-key': env.mail.brevoKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: senderParts(),
        to: [{ email: to }],
        subject,
        htmlContent: html,
        textContent: text || toPlainText(html),
      }),
      signal: controller.signal,
    });

    const body = await response.json().catch(() => ({}));

    if (!response.ok) {
      /*
       * Brevo answers with a machine-readable code and a sentence; both are
       * worth keeping. "sender not valid" here almost always means the address
       * has not been verified in the Brevo dashboard, which is invisible from
       * this side and maddening to diagnose without the message.
       */
      const reason = body.code
        ? `${body.code}: ${body.message ?? response.status}`
        : `HTTP ${response.status}`;
      logger.error(`[mail:brevo] failed to=${to} subject="${subject}" :: ${reason}`);
      return { sent: false, reason };
    }

    logger.info(`[mail:brevo] sent to=${to} subject="${subject}" id=${body.messageId}`);
    return { sent: true, messageId: body.messageId };
  } catch (error) {
    const reason = error.name === 'AbortError' ? 'Brevo request timed out' : error.message;
    logger.error(`[mail:brevo] failed to=${to} subject="${subject}" :: ${reason}`);
    return { sent: false, reason };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends an email, or logs it when MAIL_ENABLED is false. Returns a result
 * rather than throwing, so a mail outage never fails a business operation.
 *
 * Prefers Brevo's HTTP API when a key is configured, because the hosts this
 * runs on may block SMTP outright; falls back to SMTP otherwise.
 */
async function send({ to, subject, html, text }) {
  if (!env.mail.enabled) {
    logger.info(`[mail:disabled] to=${to} subject="${subject}"`);
    return { sent: false, reason: 'MAIL_DISABLED' };
  }

  if (env.mail.brevoKey) {
    return sendViaBrevo({ to, subject, html, text });
  }

  const client = getTransporter();

  if (!client) {
    logger.info(`[mail:disabled] to=${to} subject="${subject}"`);
    return { sent: false, reason: 'MAIL_DISABLED' };
  }

  try {
    const info = await client.sendMail({
      from: env.mail.from,
      to,
      subject,
      html,
      text: text || toPlainText(html),
    });
    logger.info(`[mail] sent to=${to} subject="${subject}" id=${info.messageId}`);
    return { sent: true, messageId: info.messageId };
  } catch (error) {
    logger.error(`[mail] failed to=${to} subject="${subject}" :: ${error.message}`);
    return { sent: false, reason: error.message };
  }
}

const BRAND = env.appName;

function layout(title, bodyHtml) {
  return `
    <div style="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f4f6f8;padding:32px 0;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e6e9ed;">
        <div style="background:#16a34a;padding:20px 28px;">
          <h1 style="margin:0;color:#ffffff;font-size:18px;font-weight:600;">${BRAND}</h1>
        </div>
        <div style="padding:28px;color:#1f2937;font-size:14px;line-height:1.6;">
          <h2 style="margin:0 0 16px;font-size:18px;color:#111827;">${title}</h2>
          ${bodyHtml}
        </div>
        <div style="padding:16px 28px;background:#f9fafb;border-top:1px solid #e6e9ed;color:#6b7280;font-size:12px;">
          This is an automated message from ${BRAND}. Please do not reply.
        </div>
      </div>
    </div>`;
}

function button(href, label) {
  return `<p style="margin:24px 0;">
    <a href="${href}" style="background:#16a34a;color:#ffffff;text-decoration:none;padding:11px 22px;border-radius:8px;display:inline-block;font-weight:600;">${label}</a>
  </p>`;
}

/**
 * The company name recipients actually see.
 *
 * Takes the configured sender name first, so the brand in the message matches
 * the brand in the From line — a welcome from "Vedant Asset Limited" signed
 * "VedantHR" looks like a phishing attempt, which is the last impression a
 * first email should give.
 */
const COMPANY = env.mail.fromName && env.mail.fromName !== 'VedantHR'
  ? env.mail.fromName
  : env.appName;

/** Vedant Asset livery: navy with the amber of the mark. */
const NAVY = '#1B2A5B';
const AMBER = '#F5A623';

/**
 * Credentials for a new joiner.
 *
 * Carries its own layout rather than the generic one, because this is the first
 * thing an employee ever receives from the company and the only place their
 * password appears. It points at the mobile app, not the admin portal: the
 * portal is for HR, and sending staff to a sign-in they have no rights to was
 * a reliable way to generate "my login does not work" tickets.
 */
async function sendWelcome({ to, fullName, employeeCode, temporaryPassword }) {
  const row = (label, value, mono) =>
    `<tr>
       <td style="padding:10px 0;color:#6b7280;font-size:13px;white-space:nowrap;">${label}</td>
       <td style="padding:10px 0 10px 16px;color:#111827;font-size:14px;font-weight:600;${
         mono ? "font-family:'Courier New',monospace;letter-spacing:.5px;" : ''
       }">${value}</td>
     </tr>`;

  return send({
    to,
    subject: `Welcome to ${COMPANY} — your login details`,
    html: `
    <div style="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background:#f4f6f8;padding:32px 16px;">
      <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e6e9ed;">

        <div style="background:${NAVY};padding:22px 28px;">
          <h1 style="margin:0;color:#ffffff;font-size:19px;font-weight:600;letter-spacing:.2px;">
            ${COMPANY}
          </h1>
          <p style="margin:4px 0 0;color:${AMBER};font-size:12px;font-weight:600;letter-spacing:1.4px;text-transform:uppercase;">
            Process Delivers
          </p>
        </div>

        <div style="padding:28px;color:#1f2937;font-size:14px;line-height:1.65;">
          <h2 style="margin:0 0 14px;font-size:19px;color:#111827;">Welcome aboard, ${fullName}</h2>

          <p style="margin:0 0 18px;">
            Your employee account has been created. Use the details below to sign in
            to the ${COMPANY} staff app, where you can mark attendance, apply for
            leave and view your payslips.
          </p>

          <div style="border:1px solid #e6e9ed;border-radius:10px;padding:4px 18px;background:#fbfcfd;">
            <table style="width:100%;border-collapse:collapse;">
              ${row('Employee ID', employeeCode)}
              ${row('User ID', to)}
              ${row('Temporary password', temporaryPassword, true)}
            </table>
          </div>

          <p style="margin:20px 0 0;padding:12px 16px;background:#fff8ec;border-left:3px solid ${AMBER};border-radius:4px;font-size:13px;">
            <strong>Change this password when you first sign in.</strong>
            The app will ask you to choose your own — the temporary one above stops
            working the moment you do.
          </p>

          <p style="margin:20px 0 0;color:#6b7280;font-size:13px;">
            Keep these details to yourself. Nobody from ${COMPANY} will ever ask you
            for your password.
          </p>
        </div>

        <div style="padding:16px 28px;background:#f9fafb;border-top:1px solid #e6e9ed;color:#6b7280;font-size:12px;">
          This is an automated message from ${COMPANY}. Please do not reply to it.
        </div>
      </div>
    </div>`,
    text:
      `Welcome aboard, ${fullName}

` +
      `Your ${COMPANY} employee account is ready.

` +
      `Employee ID: ${employeeCode}
` +
      `User ID: ${to}
` +
      `Temporary password: ${temporaryPassword}

` +
      `Sign in to the ${COMPANY} staff app and change this password when prompted. ` +
      `The temporary password stops working once you do.

` +
      `Keep these details private. Nobody from ${COMPANY} will ever ask for your password.`,
  });
}

async function sendPasswordReset(to, resetToken) {
  const resetUrl = `${env.clientUrl}/reset-password?token=${resetToken}`;
  return send({
    to,
    subject: `Reset your ${BRAND} password`,
    html: layout(
      'Password reset requested',
      `<p>We received a request to reset your password. This link expires in <strong>1 hour</strong>.</p>
       ${button(resetUrl, 'Reset password')}
       <p style="color:#6b7280;font-size:13px;">If you did not request this, you can safely ignore this email — your password will not change.</p>`
    ),
  });
}

async function sendLeaveStatus({ to, fullName, leaveType, startDate, endDate, status, reviewNote }) {
  const approved = status === 'APPROVED';
  return send({
    to,
    subject: `Your leave request was ${approved ? 'approved' : 'rejected'}`,
    html: layout(
      `Leave ${approved ? 'approved' : 'rejected'}`,
      `<p>Hi ${fullName},</p>
       <p>Your <strong>${leaveType}</strong> request from <strong>${startDate}</strong> to <strong>${endDate}</strong> has been
       <strong style="color:${approved ? '#16a34a' : '#dc2626'};">${status.toLowerCase()}</strong>.</p>
       ${reviewNote ? `<p style="background:#f9fafb;padding:12px;border-radius:8px;"><em>${reviewNote}</em></p>` : ''}
       ${button(`${env.clientUrl}/leave`, 'View leave history')}`
    ),
  });
}

async function sendLeaveRequestToApprover({ to, approverName, employeeName, leaveType, startDate, endDate, totalDays, reason }) {
  return send({
    to,
    subject: `Leave request from ${employeeName}`,
    html: layout(
      'New leave request awaiting your review',
      `<p>Hi ${approverName},</p>
       <p><strong>${employeeName}</strong> has requested <strong>${totalDays}</strong> day(s) of <strong>${leaveType}</strong>
       from <strong>${startDate}</strong> to <strong>${endDate}</strong>.</p>
       <p style="background:#f9fafb;padding:12px;border-radius:8px;"><em>${reason}</em></p>
       ${button(`${env.clientUrl}/leave/requests`, 'Review request')}`
    ),
  });
}

async function sendBirthdayWish({ to, fullName }) {
  return send({
    to,
    subject: `Happy Birthday, ${fullName}! 🎉`,
    html: layout(
      `Happy Birthday, ${fullName}!`,
      `<p>Everyone at ${BRAND} wishes you a wonderful year ahead. Thank you for everything you bring to the team.</p>
       <p style="font-size:28px;margin:16px 0;">🎂 🎈 🎉</p>`
    ),
  });
}

async function sendWorkAnniversary({ to, fullName, years }) {
  return send({
    to,
    subject: `Congratulations on ${years} year(s) with ${BRAND}!`,
    html: layout(
      `${years} year${years === 1 ? '' : 's'} strong!`,
      `<p>Hi ${fullName},</p>
       <p>Today marks <strong>${years} year${years === 1 ? '' : 's'}</strong> since you joined ${BRAND}. Thank you for your continued contribution.</p>
       <p style="font-size:28px;margin:16px 0;">🏆</p>`
    ),
  });
}

async function sendPayslipReady({ to, fullName, month, year, netPay }) {
  return send({
    to,
    subject: `Your payslip for ${month} ${year} is ready`,
    html: layout(
      `Payslip — ${month} ${year}`,
      `<p>Hi ${fullName},</p>
       <p>Your payslip for <strong>${month} ${year}</strong> has been generated. Net pay: <strong>₹${netPay}</strong>.</p>
       ${button(`${env.clientUrl}/payroll/payslips`, 'Download payslip')}`
    ),
  });
}

async function sendNoticePublished({ to, title, summary }) {
  return send({
    to,
    subject: `New notice: ${title}`,
    html: layout(
      title,
      `<p>${summary || 'A new notice has been published on the notice board.'}</p>
       ${button(`${env.clientUrl}/notices`, 'Read notice')}`
    ),
  });
}

/* --- Recruitment ---------------------------------------------------------- */

async function sendApplicationReceived({ to, fullName, jobTitle, applicationCode }) {
  return send({
    to,
    subject: `We received your application — ${jobTitle}`,
    html: layout(
      'Application received',
      `<p>Hi ${fullName},</p>
       <p>Thank you for applying for <strong>${jobTitle}</strong> at ${BRAND}. Your application is
       with our hiring team.</p>
       <table style="width:100%;border-collapse:collapse;margin:16px 0;">
         <tr><td style="padding:8px 0;color:#6b7280;">Reference</td><td style="padding:8px 0;font-weight:600;">${applicationCode}</td></tr>
         <tr><td style="padding:8px 0;color:#6b7280;">Role</td><td style="padding:8px 0;font-weight:600;">${jobTitle}</td></tr>
       </table>
       <p style="color:#6b7280;font-size:13px;">Please quote your reference in any correspondence.
       We will be in touch if your profile matches what we are looking for.</p>`
    ),
  });
}

/** The interview invitation — the "call for interview" step. */
async function sendInterviewInvitation({
  to,
  fullName,
  jobTitle,
  round,
  scheduledAt,
  durationMinutes,
  mode,
  location,
  meetingLink,
  interviewers,
}) {
  const when = new Date(scheduledAt).toLocaleString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const modeLabel = { IN_PERSON: 'In person', PHONE: 'Telephone', VIDEO: 'Video call' }[mode] || mode;
  const wherePlain = mode === 'VIDEO' ? meetingLink : location;

  return send({
    to,
    subject: `Interview invitation — ${jobTitle} (Round ${round})`,
    html: layout(
      `You're invited to interview`,
      `<p>Hi ${fullName},</p>
       <p>We would like to invite you to a <strong>round ${round}</strong> interview for the
       <strong>${jobTitle}</strong> role at ${BRAND}.</p>
       <table style="width:100%;border-collapse:collapse;margin:16px 0;">
         <tr><td style="padding:8px 0;color:#6b7280;">When</td><td style="padding:8px 0;font-weight:600;">${when}</td></tr>
         <tr><td style="padding:8px 0;color:#6b7280;">Duration</td><td style="padding:8px 0;font-weight:600;">${durationMinutes} minutes</td></tr>
         <tr><td style="padding:8px 0;color:#6b7280;">Format</td><td style="padding:8px 0;font-weight:600;">${modeLabel}</td></tr>
         ${wherePlain ? `<tr><td style="padding:8px 0;color:#6b7280;">${mode === 'VIDEO' ? 'Join link' : 'Where'}</td><td style="padding:8px 0;font-weight:600;">${wherePlain}</td></tr>` : ''}
         ${interviewers ? `<tr><td style="padding:8px 0;color:#6b7280;">You'll meet</td><td style="padding:8px 0;font-weight:600;">${interviewers}</td></tr>` : ''}
       </table>
       ${mode === 'VIDEO' && meetingLink ? button(meetingLink, 'Join the interview') : ''}
       <p style="color:#6b7280;font-size:13px;">If this time does not work, reply to this email and
       we will find another slot.</p>`
    ),
  });
}

async function sendApplicationRejected({ to, fullName, jobTitle, reason }) {
  return send({
    to,
    subject: `Update on your application — ${jobTitle}`,
    html: layout(
      'Application update',
      `<p>Hi ${fullName},</p>
       <p>Thank you for your interest in the <strong>${jobTitle}</strong> role at ${BRAND}, and for
       the time you gave to the process.</p>
       <p>On this occasion we will not be taking your application further.</p>
       ${reason ? `<p style="background:#f9fafb;padding:12px;border-radius:8px;color:#52525b;"><em>${reason}</em></p>` : ''}
       <p style="color:#6b7280;font-size:13px;">We keep applications on file and will get in touch
       if a more suitable role opens up. We wish you the very best.</p>`
    ),
  });
}

async function sendOffer({ to, fullName, jobTitle, dateOfJoining }) {
  return send({
    to,
    subject: `Offer — ${jobTitle} at ${BRAND}`,
    html: layout(
      'We would like to offer you the role',
      `<p>Hi ${fullName},</p>
       <p>We are delighted to offer you the <strong>${jobTitle}</strong> role at ${BRAND}.</p>
       ${dateOfJoining ? `<p>Your proposed start date is <strong>${new Date(dateOfJoining).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}</strong>.</p>` : ''}
       <p>Our HR team will follow up with your formal offer letter and onboarding details shortly.</p>
       <p style="font-size:22px;margin:16px 0;">🎉</p>`
    ),
  });
}

/**
 * What this server is actually configured to send mail with, and whether the
 * connection works from where it runs.
 *
 * Mail settings live in the host's environment, so "it works on my machine"
 * and "it works in our other app" prove nothing about the deployed server —
 * the env vars there may differ, and the network almost certainly does. This
 * reports both without exposing the password, so the difference can be seen
 * rather than guessed at.
 */
async function diagnose() {
  const usingBrevo = Boolean(env.mail.brevoKey);

  /*
   * Reported alongside the transport because password-reset emails link to
   * `${clientUrl}/reset-password`. If that variable still points at a laptop,
   * every reset link is dead and nothing else about the mail setup looks wrong.
   */
  const summary = usingBrevo
    ? {
        enabled: env.mail.enabled,
        transport: 'brevo (HTTPS)',
        resetLinksPointAt: `${env.clientUrl}/reset-password`,
        sender: `${senderParts().name} <${senderParts().email}>`,
        hasApiKey: true,
      }
    : {
        enabled: env.mail.enabled,
        transport: 'smtp',
        resetLinksPointAt: `${env.clientUrl}/reset-password`,
        host: env.mail.host || '(not set)',
        port: env.mail.port,
        secure: env.mail.secure,
        user: env.mail.user ? maskAddress(env.mail.user) : '(not set)',
        hasPassword: Boolean(env.mail.password),
        from: env.mail.from || '(not set)',
      };

  if (!env.mail.enabled) {
    return { ...summary, reachable: false, result: 'MAIL_DISABLED' };
  }

  /*
   * Brevo's account endpoint is the cheapest proof that the key is real and
   * this host can reach the API - the two things that actually differ between
   * a working deployment and a silent one.
   */
  if (usingBrevo) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const started = Date.now();

    try {
      const response = await fetch('https://api.brevo.com/v3/account', {
        headers: { 'api-key': env.mail.brevoKey, accept: 'application/json' },
        signal: controller.signal,
      });
      const body = await response.json().catch(() => ({}));

      if (!response.ok) {
        return {
          ...summary,
          reachable: false,
          result: body.code || `HTTP ${response.status}`,
          message: String(body.message || '').slice(0, 160),
          ms: Date.now() - started,
        };
      }

      return {
        ...summary,
        reachable: true,
        result: 'API_OK',
        account: body.email,
        plan: Array.isArray(body.plan) && body.plan[0] ? body.plan[0].type : undefined,
        ms: Date.now() - started,
      };
    } catch (error) {
      return {
        ...summary,
        reachable: false,
        result: error.name === 'AbortError' ? 'TIMEOUT' : 'FAILED',
        message: String(error.message).slice(0, 160),
        ms: Date.now() - started,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const client = getTransporter();
  const started = Date.now();

  try {
    await client.verify();
    return { ...summary, reachable: true, result: 'AUTH_OK', ms: Date.now() - started };
  } catch (error) {
    return {
      ...summary,
      reachable: false,
      result: error.code || 'FAILED',
      message: String(error.message).slice(0, 160),
      ms: Date.now() - started,
    };
  }
}

/** first two characters, then the domain — enough to identify, not to reuse. */
function maskAddress(address) {
  const [name, domain] = String(address).split('@');
  if (!domain) return `${name.slice(0, 2)}***`;
  return `${name.slice(0, 2)}***@${domain}`;
}

module.exports = {
  send,
  diagnose,
  sendWelcome,
  sendApplicationReceived,
  sendInterviewInvitation,
  sendApplicationRejected,
  sendOffer,
  sendPasswordReset,
  sendLeaveStatus,
  sendLeaveRequestToApprover,
  sendBirthdayWish,
  sendWorkAnniversary,
  sendPayslipReady,
  sendNoticePublished,
};
