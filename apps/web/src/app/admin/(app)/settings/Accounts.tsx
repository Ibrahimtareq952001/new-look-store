'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import { copy } from '@/lib/admin/copy';
import { useConfirm } from '@/components/admin/ConfirmDialog';
import { useToast } from '@/components/admin/Toast';
import adminStyles from '@/components/admin/admin.module.css';
import addStyles from '@/components/admin/add.module.css';
import styles from './settings.module.css';
import { closeUserAction, createUserAction, setPasswordAction, type AccountError } from './actions';

export type Account = { id: string; name: string; role: 'OWNER' | 'EDITOR' };

const ACCOUNT_ERROR: Record<AccountError, string> = {
  name: copy.accounts.nameMissing,
  username: copy.accounts.usernameInvalid,
  usernameTaken: copy.accounts.usernameTaken,
  password: copy.accounts.passwordShort,
};

/**
 * "الحسابات" (AdminSettings): each person with the frozen role line. The owner also gets
 * "+ حساب جديد", "كلمة سر جديدة" on every row and "اقفل الحساب ده" on every editor's row.
 */
export function Accounts({ accounts, owner }: { accounts: Account[]; owner: boolean }) {
  const [adding, setAdding] = useState(false);
  const [passwordFor, setPasswordFor] = useState<Account | null>(null);
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const toast = useToast();
  const router = useRouter();

  /** Run an action; true when it worked. "login" goes to the login screen; "field" is the form's. */
  const answer = async (run: () => Promise<{ ok: boolean; reason?: string }>) => {
    let res: { ok: boolean; reason?: string };
    try {
      res = await run();
    } catch {
      toast(copy.toast.offline);
      return false;
    }
    if (res.ok) return true;
    if (res.reason === 'login') router.push('/admin/login');
    else if (res.reason !== 'field') toast(copy.toast.offline); // a field error shows in its form
    return false;
  };

  const close = async (a: Account) => {
    if (!(await confirm(copy.accounts.closeConfirm(a.name)))) return;
    start(async () => {
      if (await answer(() => closeUserAction(a.id))) {
        toast(copy.toast.saved);
        router.refresh();
      }
    });
  };

  return (
    <>
      <ul className={styles.accounts} aria-labelledby="accounts-title">
        {accounts.map((a) => (
          <li key={a.id} className={styles.account}>
            <div className={styles.accountHead}>
              <span>{a.name}</span>
              <span className={styles.role}>{a.role === 'OWNER' ? copy.settings.owner : copy.settings.editor}</span>
            </div>
            {owner ? (
              <div className={styles.accountTools}>
                <button type="button" className={styles.tool} onClick={() => setPasswordFor(a)}>
                  {copy.accounts.newPassword}
                </button>
                {a.role === 'EDITOR' ? (
                  <button
                    type="button"
                    className={`${styles.tool} ${styles.toolDanger}`}
                    disabled={pending}
                    onClick={() => close(a)}
                  >
                    {copy.accounts.close}
                  </button>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {owner ? (
        <>
          <button type="button" className={styles.addAccount} onClick={() => setAdding(true)}>
            {copy.accounts.add}
          </button>
          <AddAccountDialog
            open={adding}
            onClose={() => setAdding(false)}
            onAdded={() => {
              setAdding(false);
              toast(copy.toast.saved);
              router.refresh();
            }}
            answer={answer}
          />
          <PasswordDialog
            account={passwordFor}
            onClose={() => setPasswordFor(null)}
            onSaved={() => {
              setPasswordFor(null);
              toast(copy.toast.saved);
            }}
            answer={answer}
          />
        </>
      ) : null}
    </>
  );
}

type Answer = (run: () => Promise<{ ok: boolean; reason?: string }>) => Promise<boolean>;

function AddAccountDialog({
  open,
  onClose,
  onAdded,
  answer,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
  answer: Answer;
}) {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<AccountError | null>(null);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      let field: AccountError | null = null;
      const ok = await answer(async () => {
        const res = await createUserAction({ name, username, password });
        if (!res.ok && 'error' in res) {
          field = res.error;
          return { ok: false, reason: 'field' };
        }
        return res;
      });
      if (ok) {
        setName('');
        setUsername('');
        setPassword('');
        setError(null);
        onAdded();
      } else if (field) setError(field);
    });
  const err = (keys: AccountError[]) => (error && keys.includes(error) ? error : null);
  const invalid = (keys: AccountError[]) =>
    err(keys) ? { 'aria-invalid': true, 'aria-describedby': 'e-account' } : {};

  return (
    <FormDialog open={open} onClose={onClose} title={copy.accounts.add.replace(/^\+\s*/, '')} onSubmit={save} pending={pending}>
      <label className={addStyles.field}>
        {copy.accounts.name}
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} {...invalid(['name'])} />
      </label>
      <label className={addStyles.field}>
        {copy.accounts.username}
        <input
          type="text"
          dir="ltr"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          {...invalid(['username', 'usernameTaken'])}
        />
      </label>
      <label className={addStyles.field}>
        {copy.accounts.password}
        <input
          type="password"
          dir="ltr"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          {...invalid(['password'])}
        />
      </label>
      {error ? (
        <p id="e-account" className={styles.dialogError} role="alert">
          {ACCOUNT_ERROR[error]}
        </p>
      ) : null}
    </FormDialog>
  );
}

function PasswordDialog({
  account,
  onClose,
  onSaved,
  answer,
}: {
  account: Account | null;
  onClose: () => void;
  onSaved: () => void;
  answer: Answer;
}) {
  const [password, setPassword] = useState('');
  const [short, setShort] = useState(false);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      if (!account) return;
      let isShort = false;
      const ok = await answer(async () => {
        const res = await setPasswordAction(account.id, password);
        if (!res.ok && 'error' in res) {
          isShort = true;
          return { ok: false, reason: 'field' };
        }
        return res;
      });
      if (ok) {
        setPassword('');
        setShort(false);
        onSaved();
      } else setShort(isShort);
    });

  return (
    <FormDialog
      open={account !== null}
      onClose={() => {
        setPassword('');
        setShort(false);
        onClose();
      }}
      title={account ? `${copy.accounts.newPassword} · ${account.name}` : ''}
      onSubmit={save}
      pending={pending}
    >
      <label className={addStyles.field}>
        {copy.accounts.newPassword}
        <input
          type="password"
          dir="ltr"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={short ? true : undefined}
          aria-describedby={short ? 'e-password' : undefined}
        />
      </label>
      {short ? (
        <p id="e-password" className={styles.dialogError} role="alert">
          {copy.accounts.passwordShort}
        </p>
      ) : null}
    </FormDialog>
  );
}

/** A modal form with "إلغاء" and "احفظ", like the add form's "نظام تاني". */
function FormDialog({
  open,
  onClose,
  title,
  onSubmit,
  pending,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  onSubmit: () => void;
  pending: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={dialog} className={adminStyles.dialog} onClose={onClose} aria-label={title}>
      <form
        className={addStyles.dialogForm}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <h2 className={addStyles.dialogTitle}>{title}</h2>
        {children}
        <div className={adminStyles.dialogButtons}>
          <button type="button" className={adminStyles.button} onClick={onClose}>
            {copy.add.cancel}
          </button>
          <button type="submit" className={`${adminStyles.button} ${adminStyles.buttonDark}`} disabled={pending}>
            {copy.settings.save}
          </button>
        </div>
      </form>
    </dialog>
  );
}
