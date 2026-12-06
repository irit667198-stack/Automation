import { renderSmsTemplate } from '../shared/workflow.ts';
import type { DatabaseStore } from './db.ts';

export interface SendWorkflowSmsParams {
  store: DatabaseStore;
  orderId: number | null;
  stageKey: string;
  recipients: { mobile: string; name: string }[];
  variables: Record<string, string | number | null | undefined>;
  fallbackMessage?: string;
}

export function triggerWorkflowSmsAsync(params: SendWorkflowSmsParams): void {
  // Execute strictly non-blocking so workflow HTTP responses return immediately
  queueMicrotask(() => {
    void dispatchSmsBatch(params).catch((err) => {
      console.error('[SMS] Unexpected dispatch failure:', err);
    });
  });
}

async function dispatchSmsBatch(params: SendWorkflowSmsParams): Promise<void> {
  const { store, orderId, stageKey, recipients, variables, fallbackMessage } = params;
  const settings = store.getSmsSettings();
  const stage = store.getWorkflowStage(stageKey);

  if (!settings.isActive) {
    return;
  }
  if (stage && !stage.smsEnabled) {
    return;
  }

  const template = stage?.smsTemplate || fallbackMessage || '';
  if (!template) return;

  const message = renderSmsTemplate(template, variables);
  const seenMobiles = new Set<string>();

  for (const recipient of recipients) {
    const mobile = recipient.mobile?.trim();
    if (!mobile || seenMobiles.has(mobile)) continue;
    seenMobiles.add(mobile);

    if (settings.provider === 'TEST') {
      console.log(`[SMS-TEST] To: ${recipient.name} (${mobile}) | Stage: ${stageKey} | Text: ${message}`);
      store.createSmsLog({
        orderId,
        stageKey,
        recipientMobile: mobile,
        recipientName: recipient.name,
        message,
        provider: 'TEST',
        status: 'SENT_TEST',
        providerResponse: 'ثبت شده در حالت آزمایشی (Console Mode)',
      });
      continue;
    }

    if (settings.provider === 'KAVENEGAR') {
      try {
        if (!settings.apiKey) {
          throw new Error('کلید API کاوه‌نگار تنظیم نشده است.');
        }
        const body = new URLSearchParams({
          receptor: mobile,
          message,
          ...(settings.senderLine ? { sender: settings.senderLine } : {}),
        });
        const resp = await fetch(
          `https://api.kavenegar.com/v1/${encodeURIComponent(settings.apiKey)}/sms/send.json`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
          },
        );
        const text = await resp.text();
        store.createSmsLog({
          orderId,
          stageKey,
          recipientMobile: mobile,
          recipientName: recipient.name,
          message,
          provider: 'KAVENEGAR',
          status: resp.ok ? 'SENT' : 'FAILED',
          providerResponse: text.slice(0, 300),
        });
      } catch (err) {
        store.createSmsLog({
          orderId,
          stageKey,
          recipientMobile: mobile,
          recipientName: recipient.name,
          message,
          provider: 'KAVENEGAR',
          status: 'FAILED',
          providerResponse: (err as Error).message,
        });
      }
      continue;
    }

    if (settings.provider === 'MELIPAYAMAK') {
      try {
        if (!settings.username || !settings.apiKey) {
          throw new Error('نام کاربری یا رمز/کلید وب‌سرویس ملی‌پیامک تنظیم نشده است.');
        }
        const resp = await fetch('https://rest.payamak-panel.com/api/SendSMS/SendSMS', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: settings.username,
            password: settings.apiKey,
            to: mobile,
            from: settings.senderLine,
            text: message,
            isFlash: false,
          }),
        });
        const text = await resp.text();
        store.createSmsLog({
          orderId,
          stageKey,
          recipientMobile: mobile,
          recipientName: recipient.name,
          message,
          provider: 'MELIPAYAMAK',
          status: resp.ok ? 'SENT' : 'FAILED',
          providerResponse: text.slice(0, 300),
        });
      } catch (err) {
        store.createSmsLog({
          orderId,
          stageKey,
          recipientMobile: mobile,
          recipientName: recipient.name,
          message,
          provider: 'MELIPAYAMAK',
          status: 'FAILED',
          providerResponse: (err as Error).message,
        });
      }
    }
  }
}
