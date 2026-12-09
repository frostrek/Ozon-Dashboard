import { NextResponse } from 'next/server';
import {
  getDispatchSettings,
  listDispatchLogs,
  publicDispatchSettings,
  runMorningDispatch,
  saveDispatchSettings,
} from '../../../../lib/orders/morningDispatch';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET() {
  try {
    const [settings, logs] = await Promise.all([
      getDispatchSettings(),
      listDispatchLogs(10),
    ]);
    return NextResponse.json({
      settings: publicDispatchSettings(settings),
      logs,
    });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not load dispatch settings.' }, { status: 500 });
  }
}

export async function PATCH(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const saved = await saveDispatchSettings(body);
    return NextResponse.json({
      settings: publicDispatchSettings(saved),
    });
  } catch (error) {
    const status = error.status || 500;
    return NextResponse.json({ error: error.message || 'Could not save dispatch settings.' }, { status });
  }
}

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const result = await runMorningDispatch({
      force: body.force !== false,
      trigger: body.trigger || 'manual',
    });
    const logs = await listDispatchLogs(10);
    return NextResponse.json({ ok: true, result, logs });
  } catch (error) {
    const logs = await listDispatchLogs(10).catch(() => []);
    return NextResponse.json({ error: error.message || 'Dispatch failed.', logs }, { status: 500 });
  }
}
