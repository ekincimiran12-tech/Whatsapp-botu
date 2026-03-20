'use strict';

const express = require('express');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode');

// ── Express setup ────────────────────────────────────────────────────────────

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// In-memory store for the latest QR code (base64 PNG)
let latestQr = null;
let clientReady = false;

// Health check — Railway uses this to verify the service is alive
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', whatsappReady: clientReady });
});

// Serve the QR code as an HTML page so you can scan it from the browser
app.get('/qr', async (_req, res) => {
  if (clientReady) {
    return res.send('<h2>WhatsApp is already connected ✅</h2>');
  }
  if (!latestQr) {
    return res.send('<h2>QR code not yet available — please refresh in a moment.</h2>');
  }
  try {
    const qrImageUrl = await qrcode.toDataURL(latestQr);
    res.send(`
      <!DOCTYPE html>
      <html>
        <head><title>WhatsApp QR</title></head>
        <body style="display:flex;flex-direction:column;align-items:center;font-family:sans-serif;padding:2rem;">
          <h2>Scan this QR code with WhatsApp</h2>
          <img src="${qrImageUrl}" alt="QR Code" style="width:300px;height:300px;" />
          <p style="color:#888;margin-top:1rem;">Refresh the page if the code expires.</p>
        </body>
      </html>
    `);
  } catch (err) {
    console.error('Failed to generate QR image:', err);
    res.status(500).send('Failed to generate QR code image.');
  }
});

// ── WhatsApp client setup ────────────────────────────────────────────────────

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: './.wwebjs_auth' }),
  puppeteer: {
    // Required for running inside a container (Railway / Docker)
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--no-first-run',
      '--no-zygote',
      '--single-process',
      '--disable-gpu',
    ],
    headless: true,
  },
});

client.on('qr', (qr) => {
  latestQr = qr;
  clientReady = false;
  console.log('QR code received. Visit /qr to scan it.');
});

client.on('authenticated', () => {
  console.log('WhatsApp client authenticated.');
});

client.on('ready', () => {
  clientReady = true;
  latestQr = null;
  console.log('WhatsApp client is ready.');
});

client.on('auth_failure', (msg) => {
  console.error('Authentication failure:', msg);
});

client.on('disconnected', (reason) => {
  clientReady = false;
  console.warn('WhatsApp client disconnected:', reason);
  // Attempt to reinitialise after a short delay
  setTimeout(() => {
    console.log('Reinitialising WhatsApp client…');
    client.initialize().catch((err) => console.error('Reinit error:', err));
  }, 5000);
});

// ── Message handling ─────────────────────────────────────────────────────────

client.on('message', async (msg) => {
  const body = msg.body.trim().toLowerCase();
  console.log(`Message from ${msg.from}: ${msg.body}`);

  if (body === '!ping') {
    await msg.reply('pong 🏓');
    return;
  }

  if (body === '!help') {
    await msg.reply(
      '*Available commands*\n' +
      '!ping  — check if the bot is alive\n' +
      '!help  — show this message'
    );
    return;
  }
});

// ── Bootstrap ────────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`HTTP server listening on port ${PORT}`);
});

client.initialize().catch((err) => {
  console.error('Failed to initialise WhatsApp client:', err);
  process.exit(1);
});

module.exports = app;
