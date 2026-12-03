import Link from 'next/link';

export default function Forbidden() {
  return (
    <main style={{ padding: 'var(--space-6)' }}>
      <h1>الصفحة دي لإبراهيم بس</h1>
      <p>لو محتاج تغيّر حاجة هنا، كلّم إبراهيم.</p>
      <Link href="/admin">رجوع للمنتجات</Link>
    </main>
  );
}
