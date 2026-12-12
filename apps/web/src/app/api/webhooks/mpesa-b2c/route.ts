import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '../../../../lib/supabase-admin';

function isValidWebhookToken(suppliedToken: string | null): boolean {
  const expected = (
    process.env.MPESA_B2C_WEBHOOK_SECRET ||
    process.env.DARAJA_WEBHOOK_SECRET ||
    ''
  ).trim();
  if (!expected) return true;
  if (!suppliedToken) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(suppliedToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

function extractResultParameter(
  params: unknown,
  key: string,
): string | number | undefined {
  if (!Array.isArray(params)) return undefined;
  for (const entry of params) {
    if (
      typeof entry === 'object' &&
      entry !== null &&
      (entry as Record<string, unknown>).Key === key
    ) {
      const value = (entry as Record<string, unknown>).Value;
      if (typeof value === 'string' || typeof value === 'number') {
        return value;
      }
    }
  }
  return undefined;
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (!isValidWebhookToken(url.searchParams.get('token'))) {
    return NextResponse.json({ ResultCode: 1, ResultDesc: 'Unauthorized' }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }

  const supabase = createSupabaseAdminClient();
  const result =
    typeof body.Result === 'object' && body.Result !== null
      ? (body.Result as Record<string, unknown>)
      : body;

  const conversationId =
    typeof result.ConversationID === 'string'
      ? result.ConversationID
      : typeof result.OriginatorConversationID === 'string'
        ? result.OriginatorConversationID
        : null;

  if (!conversationId) {
    return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }

  const resultCode = Number(result.ResultCode ?? -1);
  const resultParams =
    typeof result.ResultParameters === 'object' && result.ResultParameters !== null
      ? (result.ResultParameters as Record<string, unknown>).ResultParameter
      : undefined;

  const receiptFromParams = extractResultParameter(resultParams, 'TransactionReceipt');
  const mpesaReceipt =
    typeof receiptFromParams === 'string' && receiptFromParams.trim()
      ? receiptFromParams.trim()
      : typeof result.TransactionID === 'string' && result.TransactionID.trim()
        ? result.TransactionID.trim()
        : conversationId;

  const { data: matchedItems } = await supabase
    .from('payroll_items')
    .select('id, run_id, school_id')
    .eq('mpesa_receipt', conversationId);

  if (!matchedItems?.length) {
    return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  }

  if (resultCode === 0) {
    const paidAt = new Date().toISOString();
    await supabase
      .from('payroll_items')
      .update({
        payout_status: 'paid',
        mpesa_receipt: mpesaReceipt,
        paid_at: paidAt,
      })
      .eq('mpesa_receipt', conversationId);

    const runIds = [...new Set(matchedItems.map((item) => item.run_id))];
    for (const runId of runIds) {
      const { count: unpaidCount } = await supabase
        .from('payroll_items')
        .select('id', { count: 'exact', head: true })
        .eq('run_id', runId)
        .neq('payout_status', 'paid');

      if ((unpaidCount ?? 0) === 0) {
        await supabase
          .from('payroll_runs')
          .update({ status: 'paid' })
          .eq('id', runId);
      }
    }
  } else {
    await supabase
      .from('payroll_items')
      .update({ payout_status: 'failed' })
      .eq('mpesa_receipt', conversationId);
  }

  return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
}
