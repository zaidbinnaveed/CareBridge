import { notFound } from 'next/navigation';
import { ComponentGallery } from '@/components/v3/component-gallery';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Component gallery | CareBridge' };

export default function ComponentGalleryPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <ComponentGallery />;
}
