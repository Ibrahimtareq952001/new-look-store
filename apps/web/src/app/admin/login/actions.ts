'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb, getRedis } from '@/lib/server/clients';
import { login } from '@/lib/auth/login';
import { SESSION_COOKIE } from '@/lib/auth/current';
import { invalidateSession } from '@/lib/auth/session';

export type LoginState = { error?: string } | undefined;

const WRONG = 'اسم المستخدم أو كلمة السر مش مظبوطين';

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const h = await headers();
  const ip = h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('x-real-ip') || 'local';
  const result = await login(
    { db: getDb(), redis: getRedis(), ip, userAgent: h.get('user-agent') ?? undefined },
    {
      username: String(form.get('username') ?? ''),
      password: String(form.get('password') ?? ''),
      remember: form.get('remember') === 'on',
    },
  );
  if (!result.ok) {
    if (result.reason === 'locked') {
      const minutes = Math.max(1, Math.ceil(result.retryAfterSec / 60));
      return { error: `محاولات كتير غلط. جرّب تاني بعد ${minutes} دقيقة.` };
    }
    return { error: WRONG };
  }
  (await cookies()).set(SESSION_COOKIE, result.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/admin',
    // "افتكرني": a lasting cookie; otherwise it ends when the browser closes.
    ...(result.remember ? { expires: result.expiresAt } : {}),
  });
  redirect('/admin');
}

export async function logoutAction(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await invalidateSession(getDb(), token);
  jar.delete({ name: SESSION_COOKIE, path: '/admin' });
  redirect('/admin/login');
}
