'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { CLOCK_STEPS, type ShopSettingsField, type ShopSettingsInput } from '@newlook/core/admin';
import { formatClock } from '@newlook/core/shop';
import { copy } from '@/lib/admin/copy';
import { useToast } from '@/components/admin/Toast';
import adminStyles from '@/components/admin/admin.module.css';
import addStyles from '@/components/admin/add.module.css';
import styles from './settings.module.css';
import { updateSettingsAction } from './actions';

const OPENS = CLOCK_STEPS.filter((t) => t !== '24:00');
const CLOSES = CLOCK_STEPS.filter((t) => t !== '00:00');

const ERROR_TEXT: Record<ShopSettingsField, string> = {
  whatsapp: copy.settings.whatsappInvalid,
  addressAr: copy.settings.addressMissing,
  addressEn: copy.settings.addressEnMissing,
  mapsUrl: copy.settings.mapInvalid,
  hours: copy.settings.hoursInvalid,
};

/** "بيانات المحل" (AdminSettings), plus "العنوان بالإنجليزي" (Choice 10) and "احفظ". */
export function ShopForm({ initial, owner }: { initial: ShopSettingsInput; owner: boolean }) {
  const [value, setValue] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<ShopSettingsField, true>>>({});
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const set = (patch: Partial<ShopSettingsInput>) => setValue((v) => ({ ...v, ...patch }));

  const save = () =>
    start(async () => {
      let res: Awaited<ReturnType<typeof updateSettingsAction>>;
      try {
        res = await updateSettingsAction(value);
      } catch {
        toast(copy.toast.offline);
        return;
      }
      if (res.ok) {
        setErrors({});
        toast(copy.toast.saved);
        router.refresh();
      } else if ('errors' in res) {
        setErrors(res.errors);
        const first = (Object.keys(res.errors) as ShopSettingsField[])[0];
        document.getElementById(`s-${first}`)?.focus();
      } else if (res.reason === 'login') router.push('/admin/login');
      else toast(copy.toast.offline);
    });

  const error = (field: ShopSettingsField) =>
    errors[field] ? (
      <p id={`e-${field}`} className={addStyles.fieldError}>
        {ERROR_TEXT[field]}
      </p>
    ) : null;
  const invalid = (field: ShopSettingsField) =>
    errors[field] ? { 'aria-invalid': true, 'aria-describedby': `e-${field}` } : {};

  return (
    <form
      className={styles.shop}
      aria-labelledby="shop-title"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h2 id="shop-title" className={styles.sectionTitle}>
        {copy.settings.shopDetails}
      </h2>
      <label className={addStyles.field}>
        {copy.settings.whatsapp}
        <input
          id="s-whatsapp"
          type="tel"
          dir="ltr"
          inputMode="tel"
          autoComplete="off"
          value={value.whatsapp}
          disabled={!owner}
          aria-describedby={owner ? undefined : 'owner-only'}
          onChange={(e) => set({ whatsapp: e.target.value })}
          {...invalid('whatsapp')}
        />
      </label>
      {owner ? (
        error('whatsapp')
      ) : (
        <p id="owner-only" className={styles.ownerOnly}>
          {copy.settings.ownerOnly}
        </p>
      )}
      <label className={addStyles.field}>
        {copy.settings.address}
        <input
          id="s-addressAr"
          type="text"
          value={value.addressAr}
          onChange={(e) => set({ addressAr: e.target.value })}
          {...invalid('addressAr')}
        />
      </label>
      {error('addressAr')}
      <label className={addStyles.field}>
        {copy.settings.addressEn}
        <input
          id="s-addressEn"
          type="text"
          dir="ltr"
          lang="en"
          value={value.addressEn}
          onChange={(e) => set({ addressEn: e.target.value })}
          {...invalid('addressEn')}
        />
      </label>
      {error('addressEn')}
      <label className={addStyles.field}>
        {copy.settings.mapLink}
        <input
          id="s-mapsUrl"
          type="url"
          dir="ltr"
          inputMode="url"
          placeholder={copy.settings.mapPlaceholder}
          value={value.mapsUrl}
          onChange={(e) => set({ mapsUrl: e.target.value })}
          {...invalid('mapsUrl')}
        />
      </label>
      {error('mapsUrl')}
      <fieldset className={styles.hours}>
        <legend className={styles.legend}>{copy.settings.hours}</legend>
        <div className={addStyles.pair}>
          <label className={addStyles.field}>
            {copy.settings.opens}
            <select
              id="s-hours"
              value={value.open}
              onChange={(e) => set({ open: e.target.value })}
              {...invalid('hours')}
            >
              {OPENS.map((t) => (
                <option key={t} value={t}>
                  {formatClock(t, 'ar')}
                </option>
              ))}
            </select>
          </label>
          <label className={addStyles.field}>
            {copy.settings.closes}
            <select value={value.close} onChange={(e) => set({ close: e.target.value })} {...invalid('hours')}>
              {CLOSES.map((t) => (
                <option key={t} value={t}>
                  {formatClock(t, 'ar')}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error('hours')}
        {/* One daily open/close for now; special days are NLK-51 (Choice 10). */}
        <label className={addStyles.check}>
          {copy.settings.sameHours}
          <input type="checkbox" checked disabled readOnly />
        </label>
      </fieldset>
      <button type="submit" className={`${adminStyles.button} ${adminStyles.buttonDark}`} disabled={pending}>
        {copy.settings.save}
      </button>
    </form>
  );
}
