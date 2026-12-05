import { getSetting, isSafeHttpUrl } from './security.ts';

export type AlertEventType =
  | 'leave_decision'
  | 'trial_decision'
  | 'missed_report'
  | 'certificate_issued'
  | 'test';

export interface ExternalAlertPayload {
  event: AlertEventType;
  title: string;
  message: string;
  recipientEmail?: string;
  metadata?: Record<string, string | number | boolean>;
}

function isEventEnabled(event: AlertEventType): boolean {
  if (event === 'test') return true;
  const map: Record<Exclude<AlertEventType, 'test'>, string> = {
    leave_decision: 'alert_on_leave_decision',
    trial_decision: 'alert_on_trial_decision',
    missed_report: 'alert_on_missed_report',
    certificate_issued: 'alert_on_certificate_issued',
  };
  return getSetting(map[event], 'true') === 'true';
}

export async function dispatchExternalAlert(payload: ExternalAlertPayload): Promise<{
  slackSent: boolean;
  emailSent: boolean;
  errors: string[];
}> {
  const result = { slackSent: false, emailSent: false, errors: [] as string[] };
  if (!isEventEnabled(payload.event)) {
    return result;
  }

  const slackEnabled = getSetting('notify_slack_enabled', 'false') === 'true';
  const slackUrl = getSetting('slack_webhook_url', '').trim();
  if (slackEnabled && slackUrl) {
    if (!isSafeHttpUrl(slackUrl)) {
      result.errors.push('Slack webhook URL failed safety validation.');
    } else {
      try {
        const metaLines = payload.metadata
          ? Object.entries(payload.metadata)
              .map(([k, v]) => `• *${k}*: ${v}`)
              .join('\n')
          : '';
        const text = `*${payload.title}*\n${payload.message}${metaLines ? `\n${metaLines}` : ''}`;
        const res = await fetch(slackUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) {
          result.errors.push(`Slack webhook returned HTTP ${res.status}`);
        } else {
          result.slackSent = true;
        }
      } catch (err: any) {
        result.errors.push(`Slack webhook error: ${err?.message || 'Unknown error'}`);
      }
    }
  }

  const emailEnabled = getSetting('notify_email_enabled', 'false') === 'true';
  const emailWebhookUrl = getSetting('email_webhook_url', '').trim();
  const emailApiKey = getSetting('email_api_key', '').trim();
  const emailFrom = getSetting('email_from', 'noreply@vireleo.com').trim();

  if (emailEnabled && emailWebhookUrl && payload.recipientEmail) {
    if (!isSafeHttpUrl(emailWebhookUrl)) {
      result.errors.push('Email webhook URL failed safety validation.');
    } else {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (emailApiKey) {
          headers.Authorization = `Bearer ${emailApiKey}`;
        }
        const res = await fetch(emailWebhookUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            from: emailFrom,
            to: [payload.recipientEmail],
            subject: `[VIRELEO Portal] ${payload.title}`,
            text: payload.message,
          }),
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) {
          result.errors.push(`Email webhook returned HTTP ${res.status}`);
        } else {
          result.emailSent = true;
        }
      } catch (err: any) {
        result.errors.push(`Email webhook error: ${err?.message || 'Unknown error'}`);
      }
    }
  }

  return result;
}

export function triggerExternalAlertAsync(payload: ExternalAlertPayload): void {
  dispatchExternalAlert(payload).catch(() => {
    // Non-blocking external alert dispatch
  });
}
