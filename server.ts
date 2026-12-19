import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_RECIPIENT = '917979871606';
const META_GRAPH_VERSION = 'v21.0';
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 10;

function readFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed.projectId;
      }
    }
  } catch {
    // ignore read error; verifyIdToken will handle uninitialized state
  }
  return process.env.GOOGLE_CLOUD_PROJECT || '';
}

const projectId = readFirebaseProjectId();
const adminApp = getApps().length
  ? getApp()
  : projectId
    ? initializeApp({ projectId })
    : initializeApp();
const adminAuth = getAuth(adminApp);

const rateBuckets = new Map<string, number[]>();

function isRateLimited(uid: string): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(uid) || [];
  const recent = prev.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    rateBuckets.set(uid, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(uid, recent);
  return false;
}

function normalizeRecipient(raw?: string): string {
  const digits = (raw || DEFAULT_RECIPIENT).replace(/\D/g, '');
  if (!digits) return DEFAULT_RECIPIENT;
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function maskPhone(digits: string): string {
  if (digits.length <= 4) return '****';
  return `+${digits.slice(0, 2)} ****${digits.slice(-4)}`;
}

function getWhatsAppConfig() {
  const accessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const recipient = normalizeRecipient(process.env.WHATSAPP_RECIPIENT_NUMBER);
  const configured = Boolean(accessToken && phoneNumberId && /^\d+$/.test(phoneNumberId));
  return { accessToken, phoneNumberId, recipient, configured };
}

interface AuthedRequest extends Request {
  authUid?: string;
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const idToken = header.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.authUid = decoded.uid;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/whatsapp/status', requireFirebaseAuth, (_req, res) => {
    const cfg = getWhatsAppConfig();
    res.json({
      configured: cfg.configured,
      mode: cfg.configured ? 'cloud_api' : 'wa_me_fallback',
      recipientMasked: maskPhone(cfg.recipient),
    });
  });

  app.post('/api/whatsapp/send', requireFirebaseAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.authUid || 'unknown';
    if (isRateLimited(uid)) {
      res.status(429).json({
        sent: false,
        configured: getWhatsAppConfig().configured,
        reason: 'Too many alert requests. Please wait a moment.',
      });
      return;
    }

    const body = (req.body || {}) as { eventType?: unknown; text?: unknown };
    const eventType = body.eventType;
    const rawText = body.text;

    if (eventType !== 'new_customer' && eventType !== 'user_login' && eventType !== 'alert') {
      res.status(400).json({ sent: false, configured: false, reason: 'Invalid alert event type.' });
      return;
    }
    if (typeof rawText !== 'string') {
      res.status(400).json({ sent: false, configured: false, reason: 'Alert message text is required.' });
      return;
    }
    const cleanText = rawText.trim().slice(0, 2000);
    if (!cleanText) {
      res.status(400).json({ sent: false, configured: false, reason: 'Alert message cannot be empty.' });
      return;
    }

    const cfg = getWhatsAppConfig();
    if (!cfg.configured) {
      res.json({
        sent: false,
        configured: false,
        reason: 'WhatsApp Business Cloud API credentials are not configured yet.',
      });
      return;
    }

    try {
      const endpoint = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(cfg.phoneNumberId)}/messages`;
      const metaRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cfg.recipient,
          type: 'text',
          text: { body: cleanText },
        }),
      });

      if (!metaRes.ok) {
        const errPayload = (await metaRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        res.status(502).json({
          sent: false,
          configured: true,
          reason: errPayload.error?.message || 'WhatsApp Cloud API rejected the request.',
        });
        return;
      }

      const payload = (await metaRes.json().catch(() => ({}))) as {
        messages?: { id?: string }[];
      };
      res.json({
        sent: true,
        configured: true,
        messageId: payload.messages?.[0]?.id || '',
      });
    } catch {
      res.status(502).json({
        sent: false,
        configured: true,
        reason: 'Unable to reach Meta WhatsApp Cloud API right now.',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Prince Life server listening on http://localhost:${port}`);
  });
}

void startServer();
