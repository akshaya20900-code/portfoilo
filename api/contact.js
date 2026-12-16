import { Resend } from 'resend';
import { loadSiteConfig } from '../lib/storage.js';

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { name, phone, email, goal, message, website } = req.body || {};

  // Honeypot trap
  if (website && String(website).trim() !== '') {
    return res.status(200).json({ ok: true, ignored: true });
  }

  const cleanName = String(name || '').trim();
  const cleanPhone = String(phone || '').trim();
  const cleanEmail = String(email || '').trim();
  const cleanGoal = String(goal || 'General Enquiry').trim();
  const cleanMsg = String(message || '').trim();

  if (!cleanName) {
    return res.status(400).json({ error: 'Please enter your name.' });
  }
  if (!/^[0-9+\s()-]{8,18}$/.test(cleanPhone)) {
    return res.status(400).json({ error: 'Enter a valid phone or WhatsApp number.' });
  }
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }

  const { config } = await loadSiteConfig();
  const toEmail = config.email || 'fitkamalsenoggu@gmail.com';
  const waNumber = String(config.whatsapp || '916303361596').replace(/[^\d]/g, '');

  const waText =
    `Hi FITKAMALSEN, I want to start my fitness journey.\n\n` +
    `Name: ${cleanName}\n` +
    `Phone: ${cleanPhone}\n` +
    (cleanEmail ? `Email: ${cleanEmail}\n` : '') +
    `Goal: ${cleanGoal}` +
    (cleanMsg ? `\nMessage: ${cleanMsg}` : '');
  const whatsappUrl = `https://wa.me/${waNumber}?text=${encodeURIComponent(waText)}`;

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return res.status(200).json({
      ok: true,
      emailConfigured: false,
      emailSent: false,
      whatsappUrl
    });
  }

  try {
    const resend = new Resend(apiKey);
    const fromAddr = process.env.RESEND_FROM_EMAIL || 'FITKAMALSEN <onboarding@resend.dev>';
    await resend.emails.send({
      from: fromAddr,
      to: [toEmail],
      replyTo: cleanEmail || undefined,
      subject: `New Training Enquiry: ${cleanName} (${cleanGoal})`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#11100e;color:#f6f3ee;border:1px solid #e8b86d;border-radius:12px;">
          <h2 style="margin:0 0 16px;color:#e8b86d;">New FITKAMALSEN Enquiry</h2>
          <p style="margin:6px 0;"><strong>Name:</strong> ${escHtml(cleanName)}</p>
          <p style="margin:6px 0;"><strong>Phone / WhatsApp:</strong> ${escHtml(cleanPhone)}</p>
          <p style="margin:6px 0;"><strong>Email:</strong> ${cleanEmail ? escHtml(cleanEmail) : 'Not provided'}</p>
          <p style="margin:6px 0;"><strong>Goal:</strong> ${escHtml(cleanGoal)}</p>
          <p style="margin:12px 0 4px;"><strong>Message:</strong></p>
          <div style="padding:12px;background:#1a1815;border-radius:8px;color:#f1dcc3;">${escHtml(cleanMsg || 'No message provided').replace(/\n/g, '<br>')}</div>
        </div>
      `
    });
    return res.status(200).json({
      ok: true,
      emailConfigured: true,
      emailSent: true,
      whatsappUrl
    });
  } catch (err) {
    console.error('Resend error:', err);
    return res.status(200).json({
      ok: true,
      emailConfigured: true,
      emailSent: false,
      emailError: 'Email delivery failed; WhatsApp handoff ready.',
      whatsappUrl
    });
  }
}
