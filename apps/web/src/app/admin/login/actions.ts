'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb, getRedis } from '@/lib/server/clients';
import { login } from '@/lib/auth/login';
import { SESSION_COOKIE, REMEMBER_COOKIE, cookieOptions } from '@/lib/auth/cookie';
import { invalidateSession } from '@/lib/auth/session';

/**
 * Caddy sets X-Real-IP to the connecting address (infra/caddy/Caddyfile), overwriting
 * anything the client sent. X-Forwarded-For's first entry is client-controlled, so it is
 * never trusted. Without Caddy (local dev) every request counts as 'local'.
 */
function clientIp(h: Headers): string {
  return h.get('x-real-ip')?.trim() || 'local';
}

export type LoginState = { error?: string } | undefined;

const WRONG = 'اسم المستخدم أو كلمة السر مش مظبوطين';

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const h = await headers();
  const ip = clientIp(h);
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
  const jar = await cookies();
  // "افتكرني": a 30-day cookie that proxy.ts renews on every visit; otherwise it ends with the browser.
  jar.set(SESSION_COOKIE, result.token, cookieOptions(result.remember));
  if (result.remember) jar.set(REMEMBER_COOKIE, '1', cookieOptions(true));
  else jar.delete({ name: REMEMBER_COOKIE, path: '/admin' });
  redirect('/admin');
}

export async function logoutAction(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await invalidateSession(getDb(), token);
  jar.delete({ name: SESSION_COOKIE, path: '/admin' });
  jar.delete({ name: REMEMBER_COOKIE, path: '/admin' });
  redirect('/admin/login');
}
