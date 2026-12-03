'use client';

import { useActionState } from 'react';
import { loginAction, type LoginState } from './actions';
import s from './login.module.css';

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, undefined);
  return (
    <form action={action} className={s.form}>
      <h1 className={s.title}>أهلًا بيك</h1>
      <label className={s.field}>
        اسم المستخدم
        <input name="username" autoComplete="username" autoCapitalize="none" required className={s.input} />
      </label>
      <label className={s.field}>
        كلمة السر
        <input name="password" type="password" autoComplete="current-password" required className={s.input} />
      </label>
      <label className={s.check}>
        <input type="checkbox" name="remember" defaultChecked />
        افتكرني على الموبايل ده
      </label>
      {state?.error && (
        <p role="alert" className={s.error}>
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className={s.submit}>
        {pending ? 'لحظة…' : 'دخول'}
      </button>
      <p className={s.help}>نسيت كلمة السر؟ كلّم إبراهيم</p>
    </form>
  );
}
