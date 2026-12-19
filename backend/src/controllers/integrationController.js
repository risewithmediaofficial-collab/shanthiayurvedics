import crypto from 'node:crypto';
import { ShippingPartner } from '../models/ShippingPartner.js';
import { Lead } from '../models/Lead.js';
import { Branch } from '../models/Branch.js';
import { ApiResponse } from '../utils/apiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';
import { LEAD_SOURCES, LEAD_STATUS } from '../constants/leadStates.js';
import { emitToBranch } from '../sockets/index.js';

export const getIntegrations = asyncHandler(async (req, res) => {
  const partners = await ShippingPartner.find().select('-apiKeyEncrypted').lean();
  return ApiResponse.success(
    res,
    {
      metaLeads: { enabled: true, webhookUrl: '/api/integrations/webhooks/meta' },
      whatsapp: { enabled: true, provider: 'Meta Cloud API' },
      email: { enabled: true, provider: 'SMTP' },
      couriers: partners
    },
    'Integrations status retrieved'
  );
});

export const handleMetaWebhook = asyncHandler(async (req, res) => {
  // Verification challenge from Meta
  if (req.query['hub.mode'] === 'subscribe' && req.query['hub.challenge']) {
    const verifyToken = process.env.META_WEBHOOK_VERIFY_TOKEN;
    if (!verifyToken || req.query['hub.verify_token'] !== verifyToken) {
      return res.status(403).type('text/plain').send('Forbidden');
    }
    return res.type('text/plain').send(String(req.query['hub.challenge']));
  }

  const appSecret = process.env.META_APP_SECRET;
  if (env.NODE_ENV === 'production' || appSecret) {
    const signature = req.headers['x-hub-signature-256'];
    if (!appSecret || typeof signature !== 'string' || !signature.startsWith('sha256=')) {
      return res.status(401).json({ success: false, message: 'Missing or invalid webhook signature' });
    }
    const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(JSON.stringify(req.body || {})).digest('hex');
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
    }
  }

  const payload = req.body;
  logger.info({ payload }, 'Meta Webhook Received');

  // Ingest lead from webhook payload
  try {
    const defaultBranch = await Branch.findOne({ isActive: true });
    const leadData = payload?.entry?.[0]?.changes?.[0]?.value?.leadgen_export || payload;

    if (leadData?.name && leadData?.phone_number) {
      const mobile = leadData.phone_number.replace(/\D/g, '').slice(-10);
      const lead = await Lead.create({
        name: leadData.name,
        mobile,
        email: leadData.email,
        source: LEAD_SOURCES.META,
        status: LEAD_STATUS.NEW,
        branchId: defaultBranch._id,
        notes: `Meta Ad Lead: ${leadData.ad_name || 'Campaign'}`
      });

      emitToBranch(defaultBranch._id.toString(), 'lead:created', {
        leadId: lead._id,
        name: lead.name,
        branchId: defaultBranch._id,
        status: lead.status,
        source: 'META'
      });
    }
  } catch (err) {
    logger.error(`Error processing Meta lead: ${err.message}`);
  }

  return res.status(200).json({ success: true, message: 'EVENT_RECEIVED' });
});

export const updateCourierCredentials = asyncHandler(async (req, res) => {
  const { code, name, apiKey, apiEndpoint, accountNumber } = req.body;

  const partner = await ShippingPartner.findOneAndUpdate(
    { code },
    {
      name,
      code,
      apiKeyEncrypted: apiKey ? Buffer.from(apiKey).toString('base64') : undefined,
      apiEndpoint,
      accountNumber,
      isActive: true
    },
    { upsert: true, new: true }
  );

  return ApiResponse.success(res, partner, 'Courier partner configuration saved');
});
