import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth/current';
import { LoginForm } from './LoginForm';
import s from './login.module.css';

export const metadata: Metadata = { title: 'الدخول · لوحة التحكم', robots: { index: false, follow: false } };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect('/admin');
  return (
    <main className={s.page}>
      <div className={s.hero}>
        {/* eslint-disable-next-line @next/next/no-img-element -- static SVG logo */}
        <img src="/brand/newlook-logo-light.svg" alt="New Look" width={200} height={52} className={s.logo} />
        <p className={s.sub}>لوحة التحكم</p>
      </div>
      <LoginForm />
    </main>
  );
}
