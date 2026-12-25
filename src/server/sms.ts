import {
  buildMelipayamakPatternText,
  renderSmsTemplate,
  type SmsLog,
  type SmsSettings,
} from '../shared/workflow.ts';
import type { DatabaseStore } from './db.ts';

export interface SendWorkflowSmsParams {
  store: DatabaseStore;
  orderId: number | null;
  stageKey: string;
  recipients: { mobile: string; name: string }[];
  variables: Record<string, string | number | null | undefined>;
  fallbackMessage?: string;
}

export interface SingleSmsResult {
  status: SmsLog['status'];
  providerResponse: string;
}

function sanitizeKavenegarToken(value: string | number | null | undefined): string {
  const cleaned = String(value ?? '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9\u0600-\u06FF._-]/g, '');
  return cleaned || 'INFO';
}

export async function sendSingleSms(params: {
  settings: SmsSettings;
  mobile: string;
  recipientName: string;
  stageKey: string;
  message: string;
  codeToken?: string;
  variables?: Record<string, string | number | null | undefined>;
  patternCodeOverride?: string;
  patternVarsOverride?: string;
}): Promise<SingleSmsResult> {
  const {
    settings,
    mobile,
    recipientName,
    stageKey,
    message,
    codeToken,
    variables,
    patternCodeOverride,
    patternVarsOverride,
  } = params;
  const trimmedOverride = patternCodeOverride?.trim() || '';
  const patternCode = trimmedOverride || settings.patternCode?.trim() || '';
  const patternVars = trimmedOverride
    ? (patternVarsOverride?.trim() || '')
    : (settings.patternVars?.trim() || '');

  if (settings.provider === 'TEST') {
    const modeNote = patternCode ? ` (الگو: ${patternCode})` : '';
    console.log(
      `[SMS-TEST] To: ${recipientName} (${mobile}) | Stage: ${stageKey}${modeNote} | Text: ${message}`,
    );
    return {
      status: 'SENT_TEST',
      providerResponse: `ثبت شده در حالت آزمایشی (Console Mode)${modeNote}`,
    };
  }

  if (settings.provider === 'KAVENEGAR') {
    try {
      if (!settings.apiKey) {
        return {
          status: 'FAILED',
          providerResponse: 'کلید API کاوه‌نگار تنظیم نشده است.',
        };
      }

      if (patternCode) {
        const body = new URLSearchParams({
          receptor: mobile,
          template: patternCode,
          token: sanitizeKavenegarToken(codeToken || stageKey),
          token20: message.slice(0, 200),
        });
        const resp = await fetch(
          `https://api.kavenegar.com/v1/${encodeURIComponent(settings.apiKey)}/verify/lookup.json`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
          },
        );
        const text = await resp.text();
        let ok = resp.ok;
        try {
          const parsed = JSON.parse(text) as { return?: { status?: number } };
          if (typeof parsed?.return?.status === 'number') {
            ok = parsed.return.status === 200;
          }
        } catch {
          // keep resp.ok
        }
        return {
          status: ok ? 'SENT' : 'FAILED',
          providerResponse: text.slice(0, 300),
        };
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
      let ok = resp.ok;
      try {
        const parsed = JSON.parse(text) as { return?: { status?: number } };
        if (typeof parsed?.return?.status === 'number') {
          ok = parsed.return.status === 200;
        }
      } catch {
        // keep resp.ok
      }
      return {
        status: ok ? 'SENT' : 'FAILED',
        providerResponse: text.slice(0, 300),
      };
    } catch (err) {
      return {
        status: 'FAILED',
        providerResponse: (err as Error).message.slice(0, 200),
      };
    }
  }

  if (settings.provider === 'MELIPAYAMAK') {
    try {
      if (!settings.username || !settings.apiKey) {
        return {
          status: 'FAILED',
          providerResponse: 'نام کاربری یا رمز/کلید وب‌سرویس ملی‌پیامک تنظیم نشده است.',
        };
      }

      if (patternCode) {
        const bodyId = Number(patternCode);
        if (!Number.isInteger(bodyId) || bodyId <= 0) {
          return {
            status: 'FAILED',
            providerResponse: 'کد الگوی ملی‌پیامک (bodyId) باید یک عدد صحیح مثبت باشد.',
          };
        }
        const patternText = buildMelipayamakPatternText(
          patternVars,
          variables || {},
          message,
          codeToken || stageKey,
        );
        const form = new URLSearchParams({
          username: settings.username,
          password: settings.apiKey,
          to: mobile,
          bodyId: String(bodyId),
          text: patternText,
        });
        const resp = await fetch('https://rest.payamak-panel.com/api/SendSMS/BaseServiceNumber', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: form.toString(),
        });
        const text = await resp.text();
        let ok = resp.ok;
        try {
          const parsed = JSON.parse(text) as { RetStatus?: number };
          if (typeof parsed?.RetStatus === 'number') {
            ok = parsed.RetStatus === 1;
          }
        } catch {
          // keep resp.ok
        }
        return {
          status: ok ? 'SENT' : 'FAILED',
          providerResponse: text.slice(0, 300),
        };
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
      let ok = resp.ok;
      try {
        const parsed = JSON.parse(text) as { RetStatus?: number };
        if (typeof parsed?.RetStatus === 'number') {
          ok = parsed.RetStatus === 1;
        }
      } catch {
        // keep resp.ok
      }
      return {
        status: ok ? 'SENT' : 'FAILED',
        providerResponse: text.slice(0, 300),
      };
    } catch (err) {
      return {
        status: 'FAILED',
        providerResponse: (err as Error).message.slice(0, 200),
      };
    }
  }

  return {
    status: 'FAILED',
    providerResponse: 'ارائه‌دهنده پیامک نامعتبر است.',
  };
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
  const codeToken = String(variables.invoice_no || variables.order_id || stageKey);
  const seenMobiles = new Set<string>();

  for (const recipient of recipients) {
    const mobile = recipient.mobile?.trim();
    if (!mobile || seenMobiles.has(mobile)) continue;
    seenMobiles.add(mobile);

    const result = await sendSingleSms({
      settings,
      mobile,
      recipientName: recipient.name,
      stageKey,
      message,
      codeToken,
      variables: {
        ...variables,
        message,
      },
      patternCodeOverride: stage?.smsPatternCode,
      patternVarsOverride: stage?.smsPatternVars,
    });

    store.createSmsLog({
      orderId,
      stageKey,
      recipientMobile: mobile,
      recipientName: recipient.name,
      message,
      provider: settings.provider,
      status: result.status,
      providerResponse: result.providerResponse,
    });
  }
}
