import { PRINCIPAL_ADVISOR } from './constants';

export function normalizeWhatsAppNumber(raw?: string): string {
  const digits = (raw || PRINCIPAL_ADVISOR.whatsappNumber).replace(/\D/g, '');
  if (!digits) return PRINCIPAL_ADVISOR.whatsappNumber;
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function buildWhatsAppUrl(phone: string | undefined, message: string): string {
  const target = normalizeWhatsAppNumber(phone);
  return `https://wa.me/${target}?text=${encodeURIComponent(message)}`;
}

export function buildNewCustomerMessage(data: {
  fullName: string;
  phone: string;
  email: string;
  city?: string;
  address?: string;
  dateOfBirth?: string;
  occupation?: string;
  nomineeName?: string;
  kycStatus?: string;
  joinedDate?: string;
  notes?: string;
}): string {
  const lines = [
    '*PRINCE LIFE — New Customer Added*',
    `Name: ${data.fullName}`,
    `Phone: ${data.phone}`,
    `Email: ${data.email}`,
  ];
  if (data.city) lines.push(`City: ${data.city}`);
  if (data.address) lines.push(`Address: ${data.address}`);
  if (data.dateOfBirth) lines.push(`DOB: ${data.dateOfBirth}`);
  if (data.occupation) lines.push(`Occupation: ${data.occupation}`);
  if (data.nomineeName) lines.push(`Nominee: ${data.nomineeName}`);
  if (data.kycStatus) lines.push(`KYC Status: ${data.kycStatus}`);
  if (data.joinedDate) lines.push(`Joined: ${data.joinedDate}`);
  if (data.notes) lines.push(`Notes: ${data.notes}`);
  return lines.join('\n');
}

export function buildLoginAlertMessage(data: {
  displayName: string;
  contact: string;
  method: 'Phone OTP' | 'Google';
  time?: string;
}): string {
  return [
    '*PRINCE LIFE — New Login Alert*',
    `User: ${data.displayName}`,
    `Contact: ${data.contact}`,
    `Method: ${data.method}`,
    `Time: ${data.time || new Date().toLocaleString('en-IN')}`,
  ].join('\n');
}

export function buildCustomerSupportMessage(): string {
  return 'Hello Prince Kumar, I am signing in to Prince Life Insurance Management System and need assistance.';
}

export interface WhatsAppApiStatus {
  configured: boolean;
  mode: 'cloud_api' | 'wa_me_fallback';
  recipientMasked: string;
}

export interface WhatsAppSendResult {
  sent: boolean;
  configured: boolean;
  reason?: string;
  messageId?: string;
}

export async function getWhatsAppApiStatus(user: { getIdToken: () => Promise<string> } | null): Promise<WhatsAppApiStatus | null> {
  if (!user) return null;
  try {
    const token = await user.getIdToken();
    const res = await fetch('/api/whatsapp/status', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return (await res.json()) as WhatsAppApiStatus;
  } catch {
    return null;
  }
}

export async function sendWhatsAppAutoAlert(
  user: { getIdToken: () => Promise<string> } | null,
  payload: { eventType: 'new_customer' | 'user_login' | 'alert'; text: string },
): Promise<WhatsAppSendResult> {
  if (!user) {
    return { sent: false, configured: false, reason: 'User not signed in.' };
  }
  try {
    const token = await user.getIdToken();
    const res = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { reason?: string; configured?: boolean };
      return {
        sent: false,
        configured: Boolean(err.configured),
        reason: err.reason || 'Failed to send automatic WhatsApp alert.',
      };
    }
    return (await res.json()) as WhatsAppSendResult;
  } catch {
    return {
      sent: false,
      configured: false,
      reason: 'Could not reach alert server.',
    };
  }
}
