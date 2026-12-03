import Link from 'next/link';

export default function AdminNotFound() {
  return (
    <main style={{ padding: 'var(--space-6)' }}>
      <h1>الصفحة دي مش موجودة</h1>
      <Link href="/admin">رجوع للمنتجات</Link>
    </main>
  );
}
