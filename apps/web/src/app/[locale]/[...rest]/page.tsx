import { notFound } from 'next/navigation';

// Any unknown path (including /fr) renders the localized 404.
export default function CatchAll() {
  notFound();
}
